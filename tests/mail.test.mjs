import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server.mjs';
import {applyAnswer,cleanMessage,importBrief,labels,newInterview,publicInterview,showMatches} from '../lib/interview.mjs';
import {tryLocalIntake} from '../lib/router.mjs';
import {detectTopics,rankCompanies} from '../lib/matching.mjs';
import {advise} from '../lib/advisor.mjs';

const brief={
  problem:'сотрудники не успевают читать почту',
  business:'Автомойка',
  goal:'меньше тратят ручной работы на поиск писем',
  tools:'Сотрудники отвечают в почте ответным письмом',
  budget:'До 100 000 ₽',
  timing:'В этом квартале',
};
const pasted='Бриф на подбор исполнителя\n\n'+Object.entries(labels).map(([field,label])=>label+' — '+brief[field]).join('\n');

function assertResults(state) {
  assert.equal(state.stage,'results');
  assert.deepEqual(state.brief,brief);
  assert.deepEqual(state.requested,['Поиск и разбор входящих писем']);
  assert.deepEqual(state.matches.map(c=>c.id),['m10','m11']);
  const [direct,related]=state.matches;
  assert.equal(direct.criteria[0].met,true);
  assert.match(direct.criteria[0].source.url,/v8\.1c\.ru/);
  assert.match(direct.criteria[0].source.offerUrl,/portal-yug\.ru/);
  assert.equal(related.criteria[0].met,false);
  assert.equal(related.criteria[0].partial,true);
  assert.equal(related.earned,2);
  assert.equal(related.proof,null);
  assert.equal(direct.proof,null);
  for (const match of state.matches) {
    assert.match(match.note,/пис[ье]/iu);
    assert.doesNotMatch(match.note,/артикул|хакатон|коммерческих предложений/iu);
    assert.match(match.task,/почт/iu);
  }
  assert.match(state.messages.at(-1).text,/перенёс запись/);
  assert.match(state.messages.at(-1).text,/Портал-Юг/);
  assert.doesNotMatch(state.messages.at(-1).text,/укладыва|гаранти|нет подтверждённого|CRM/iu);
}

test('Бриф автомойки проходит опрос при работе без модели и при ответах модели без направлений',()=>{
  for (const model of [false,true]) {
    const state=newInterview();
    for (const [field,text] of Object.entries(brief)) {
      if (!tryLocalIntake(state,text)) applyAnswer(state,text,model?{facts:{[field]:text},needs:[]}:null);
    }
    assertResults(publicInterview(state));
  }
});

test('Скопированный бриф восстанавливает все поля, не принимает подставленные рекомендации',()=>{
  for (const input of [pasted,pasted.replaceAll('\n','\\\r\n'),pasted+'\nНаправления — CRM']) {
    const state=newInterview();
    assert.equal(tryLocalIntake(state,input),true);
    assertResults(publicInterview(state));
  }
  const empty=newInterview();
  assert.equal(importBrief(empty,'Бриф на подбор исполнителя\nЗадача — Поиск писем'),false);
  assert.deepEqual(empty,newInterview());
});

test('Адрес для связи, канал доставки и почтовые отправления не означают запрос на обработку почты',()=>{
  for(const text of ['Пришлите результаты поиска на почту','Пропускаем звонки. Ответ на test@example.org',
    'Почту обрабатывать не нужно','Не нужна сортировка писем','Рассылка писем о скидках',
    'Отслеживаем заказные письма Почты России','Заявки от клиентов теряются в переписке',
    'Ищем письменные договоры','Подключить почтовое отделение','Почти всегда ищем клиента вручную']) {
    assert.ok(!detectTopics(cleanMessage(text)).includes('mail'),text);
  }
  for (const text of ['Долго ищем нужное письмо','Сортируем входящие письма','Поиск писем по вложениям',
    'Хотим автоматизировать разбор электронной почты','Разбираем общий почтовый ящик вручную',
    'Не успеваем отвечать на письма','Сотрудники не успевают читать почту']) {
    assert.deepEqual(detectTopics(text),['mail'],text);
  }
});

test('Не выдаём CRM за поиск и учитываем отказ от 1С и почты',()=>{
  const state=newInterview();
  applyAnswer(state,brief.problem,{facts:{problem:brief.problem},needs:['knowledge','crm']});
  assert.deepEqual(state.needs,['mail']);
  const related=rankCompanies({...brief,goal:'Поиск писем без 1С'},state.needs);
  assert.deepEqual(related.map(c=>c.id),['m11']);
  applyAnswer(state,'Почта не нужна. Только звонки. Покажите варианты.',{facts:{goal:'Только звонки'},needs:['voice']});
  assert.deepEqual(state.needs,['voice']);
});

test('План проверки и вопросы исполнителю касаются писем, а не CRM',async()=>{
  const state={...newInterview(),brief,needs:['mail']};
  showMatches(state);
  for (const [question,pilot] of [['',true],['Что спросить у исполнителя?',false],['Кто подойдёт?',false]]) {
    const answer=await advise({},state,question,pilot);
    assert.match(answer.text,/пис[еь]|почт|переписк/iu);
    assert.doesNotMatch(answer.text,/CRM/iu);
  }
});

test('При повторном открытии пустого подбора восстановлены результаты и доступ к продолжению чата',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'navigator-inbox-')),dbPath=join(tmp,'test.sqlite');
  const legacy=randomUUID(),db=new DatabaseSync(dbPath);
  const old={...newInterview(),stage:'results',field:null,brief,revision:6,choices:[],
    messages:[{role:'user',text:brief.problem},{role:'assistant',text:'В каталоге пока нет подтверждённого решения по этому описанию. Можно уточнить задачу или скопировать бриф для самостоятельного поиска.'}]};
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, revision INTEGER, state TEXT NOT NULL, touched INTEGER NOT NULL)');
  db.prepare('INSERT INTO sessions VALUES(?,6,?,?)').run(legacy,JSON.stringify(old),Date.now());
  db.close();
  let calls=0;
  const server=createApp({env:{YANDEX_API_KEY:'fake',YANDEX_FOLDER_ID:'test'},smtp:null,dbPath,
    cloudFetch:async()=>{ calls++;throw Error('offline'); }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    await new Promise(done=>server.close(done));
    rmSync(tmp,{recursive:true,force:true});
  });
  const origin='http://127.0.0.1:'+server.address().port;
  const res=await fetch(origin+'/api/session',{headers:{cookie:'kv_session='+legacy}});
  const cookie=res.headers.get('set-cookie').split(';')[0];
  const saved=await res.json();
  assert.equal(saved.chatId,legacy);
  assert.equal(saved.revision,6);
  assert.deepEqual(saved.messages[0],old.messages[0]);
  assertResults(saved);
  const r=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
    body:JSON.stringify({chatId:legacy,revision:6,requestId:randomUUID(),action:'consult',text:pasted})});
  assert.equal(r.status,200);
  const repeated=await r.json();
  assertResults(repeated);
  assert.equal(repeated.revision,7);
  assert.deepEqual(repeated.receipts,[]);
  assert.equal(calls,0);
});
