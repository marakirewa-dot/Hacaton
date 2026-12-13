import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {withLocalAI} from '../lib/windows-ai.mjs';
import {roles} from './role-personas.mjs';
import {visitors,nextGuidedLine} from './role-dialogue.mjs';
import {checkTurn,checkResult} from './role-checks.mjs';

const {values:options}=parseArgs({options:{
  role:{type:'string'},rounds:{type:'string',default:'1'},seed:{type:'string'},
  headed:{type:'boolean'},site:{type:'boolean'},cloud:{type:'boolean'},prompt:{type:'boolean'},
}});
const rounds=Number(options.rounds);
const ids=options.role===undefined?roles.map((_,i)=>i+1):[Number(options.role)];
assert.ok(ids.every(id=>Number.isInteger(id) && roles[id-1]),'--role от 1 до 10');
assert.ok(Number.isSafeInteger(rounds) && rounds>0,'--rounds должно быть целым положительным числом');
assert.ok(!(options.site && options.cloud),'Выберите один режим, --site или --cloud');
const seed=options.seed??randomBytes(8).toString('hex');
const live=Boolean(options.site || options.cloud);
const mode=options.site?'site':options.cloud?'cloud':'offline';
const site='https://rtyujbvb.ru';
const model='deepseek-v4.1-flash';

const people=visitors(ids,seed,rounds);

function showPrompts() {
  console.log('# Задания для проверки «Помощника по подбору»\n');
  if(!live) console.log('Используй локальную копию сайта '+site+' с отключённым облаком (AI_OFFLINE=1).');
  console.log('Открой '+(options.site?site:'http://127.0.0.1:4173')+'/#chat. Для каждого персонажа начни чистый гостевой диалог. Пиши только в поле сообщения и отправляй через Enter. Не нажимай карточки, быстрые ответы и кнопки подбора. Не отправляй заявки и контакты.\n');
  console.log('Держи вводные при себе. Примеры перефразируй, реагируй на последний вопрос своими словами. В конце проверь задачу, ограничения и обоснование подбора. Запиши переписку и ошибки.\n');
  for(const p of people) {
    console.log('## '+p.id+'. '+p.role+' · '+p.name+', '+p.age+' · '+p.city+'\n');
    console.log(p.story,p.mood+'.');
    console.log('Бизнес — '+p.business+'.',p.problem,'Хочешь, чтобы '+p.goal+'.',p.tools);
    console.log(p.budget?'На внедрение до '+p.budget+'.':'Бюджет неизвестен.','Ориентир — '+p.timing+'.',p.loss?'Потери за месяц — '+p.loss+'.':'');
    console.log('\nПример начала — «'+p.first+'»');
    if(p.detail) console.log('После уточнения — «'+p.detail+'»');
    if(p.plan==='early') console.log('Как только объяснишь проблему, попроси показать компании, даже если бриф ещё неполный.');
    console.log('После подбора задай свой вопрос в духе «'+p.follow+'»\n');
  }
  console.log('Набор '+seed);
}

function serverEnv() {
  if(!options.cloud) return {AI_OFFLINE:'1'};
  if(existsSync('.env')) process.loadEnvFile('.env');
  const {AI_OFFLINE,YANDEX_API_KEY,YANDEX_FOLDER_ID}=withLocalAI(process.env);
  assert.ok(AI_OFFLINE!=='1' && YANDEX_API_KEY?.trim() && YANDEX_FOLDER_ID?.trim(),
    'Для --cloud нужно настроить AI Studio и разрешить облачный режим в .env');
  return {YANDEX_API_KEY,YANDEX_FOLDER_ID,YANDEX_MODEL:model};
}

async function chat(browser,origin,person,record) {
  const page=await browser.newPage({locale:'ru-RU',serviceWorkers:'block'});
  const input=page.locator('#message');
  const turns=record.turns;
  let expected=null;
  try {
    // The browser may submit only the one pending message. In particular, never
    // send a lead, even if the UI changes the behaviour of the Enter key.
    await page.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin) return route.abort();
      if(req.method()==='GET') return route.continue();
      if(expected && req.method()==='POST' && url.pathname==='/api/turn') {
        const body=req.postDataJSON();
        if(body.action===expected.action && body.text===expected.text && body.channel==='text') {
          expected=null;
          return route.continue();
        }
      }
      record.blocked=req.method()+' '+url.pathname;
      return route.abort();
    });
    const [session]=await Promise.all([page.waitForResponse(origin+'/api/session'),page.goto(origin+'/#chat')]);
    assert.ok(session.ok(),'Не открылся гостевой чат, HTTP '+session.status());
    let state=await session.json();
    assert.equal(state.messages.length,0,'Чат не пуст');
    assert.equal(state.revision,0);
    if(live) assert.ok(state.cloudReady,'Сервис запущен без облачной модели');
    for(let i=0;i<12;i++) {
      const text=nextGuidedLine(person,state,turns);
      if(!text) break;
      const action=state.stage==='results'?'consult':'say';
      const turn={field:state.field,action,text};
      turns.push(turn);
      expected=turn;
      await input.fill(text);
      const [response]=await Promise.all([page.waitForResponse(origin+'/api/turn'),input.press('Enter')]);
      assert.ok(response.ok(),'Ошибка отправки, HTTP '+response.status());
      const next=await response.json();
      assert.equal(next.chatId,state.chatId,'Чужой чат');
      assert.equal(next.revision,state.revision+1,'Реплика записана неверное число раз');
      const added=next.messages.slice(state.messages.length);
      assert.deepEqual(added[0],{role:'user',text},'В чат попал другой текст');
      assert.ok(added.slice(1).every(m=>m.role==='assistant'));
      turn.reply=added.slice(1).map(m=>m.text);
      turn.mode=next.mode;
      state=next;
      record.brief=state.brief;
      record.topics=state.topicIds;
      record.directions=state.requested;
      record.companies=state.matches.map(m=>m.name);
      checkTurn(person,turns,state,{guided:true});
      const last=page.locator('#messages .bubble').nth(state.messages.length-1);
      await last.waitFor({state:'visible'});
      assert.equal(await last.textContent(),turn.reply.at(-1),'Ответ не отобразился в чате');
      if(state.stage==='results') {
        checkResult(person,state,{guided:true});
        assert.equal(await page.locator('#results article.result').count(),state.matches.length);
      }
    }
    assert.equal(turns.at(-1)?.action,'consult','Не удалось задать вопрос после подбора');
    assert.ok(!record.blocked,'Заблокирован запрос '+record.blocked);
    if(live) {
      assert.ok(turns.some(t=>t.mode==='yandex' && t.action==='say'),'Модель не участвовала в сборе брифа');
      assert.ok(!turns.some(t=>t.mode==='fallback'),'Сработал резервный режим');
    }
  } finally { await page.close(); }
}

function report(data) {
  const modes={script:'сценарий сайта',local:'локальные правила',yandex:'модель',fallback:'резервный режим'};
  const md=['# Проверка «Помощника по подбору»','',
    'Режим '+data.mode+' · '+data.model+' · Набор `'+data.seed+'` · Повторов на роль '+data.rounds,'',
    'Успешно '+data.passed+' из '+data.dialogues.length+' диалогов. Реплик посетителей — '+data.messages+'.','',
    'Все сообщения введены через текстовое поле в Chromium. Карточки не нажимались. Заявки не отправлялись.','',
    '| Посетитель | Бизнес | Направление | Реплик | Результат |','|---|---|---|---|---|'];
  for(const {person:p,turns,error,directions} of data.dialogues) {
    md.push('| '+[p.id+'. '+p.name,p.business,directions?.join(', ')||'—',turns.length,error?'Ошибка':'Пройдено'].join(' | ')+' |');
  }
  for(const {person:p,turns,brief,companies,error} of data.dialogues) {
    md.push('','## '+p.id+'. '+p.role+' · '+p.name+', '+p.age+' · '+p.city,'',p.story+' '+p.mood+'.','',
      'Бизнес — '+p.business+'. '+p.problem,'');
    for(const t of turns) {
      md.push('**'+p.name+'**  '+t.text,'');
      if(t.reply) md.push('**Помощник** · '+modes[t.mode]+'  \n'+t.reply.join('  \n'),'');
    }
    md.push('**Бюджет** '+(brief?.budget||'не указан')+' · **Срок** '+(brief?.timing||'не указан'),'',
      '**Компании** '+(companies?.join(', ')||'нет'),'');
    if(error) md.push('**Ошибка** '+error,'');
  }
  const file='outputs/roles/'+new Date().toISOString().replaceAll(':','-')+'-'+mode;
  mkdirSync('outputs/roles',{recursive:true});
  writeFileSync(file+'.json',JSON.stringify(data,null,2)+'\n');
  writeFileSync(file+'.md',md.join('\n')+'\n');
  console.log('Отчёт и переписка в '+file+'.md и '+file+'.json');
}

async function run() {
  const {chromium}=await import('playwright-core');
  let server,browser,origin=site;
  const data={seed,ids,rounds,mode,model:'локальные правила',messages:0,passed:0,byMode:{},dialogues:[]};
  try {
    if(!options.site) {
      const {createApp}=await import('../server.mjs');
      server=createApp({env:serverEnv(),dbPath:':memory:',smtp:null});
      server.listen(0,'127.0.0.1');
      await once(server,'listening');
      origin='http://127.0.0.1:'+server.address().port;
    }
    if(live) {
      const res=await fetch(origin+'/healthz',{redirect:'error',signal:AbortSignal.timeout(10000)});
      const {yandex}=await res.json();
      assert.ok(yandex?.configured && yandex.model===model,'Ожидалась настроенная модель '+model);
      data.model=model;
    }
    console.log('Набор '+seed+' · '+mode+' · '+data.model);
    browser=await chromium.launch({headless:!options.headed});
    for(const person of people) {
      const record={person,turns:[]};
      data.dialogues.push(record);
      try {
        await chat(browser,origin,person,record);
        data.passed++;
      } catch(error) {
        record.error=record.blocked?'Заблокирован запрос '+record.blocked:error.message;
        process.exitCode=1;
      }
      for(const {mode} of record.turns) if(mode) {
        data.byMode[mode]=(data.byMode[mode]||0)+1;
        data.messages++;
      }
      console.log(person.id+'. '+person.name+' · '+person.business+' · '+person.mood+' · '+(record.error||'OK'));
    }
    console.log('Успешно '+data.passed+' из '+data.dialogues.length+' · '+data.messages+' реплик',data.byMode);
    report(data);
  } finally {
    await browser?.close();
    if(server) await new Promise(done=>server.close(done));
  }
}

if(options.prompt) showPrompts();
else await run();
