import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {advise} from '../lib/advisor.mjs';
import {applyAnswer, findMatches, labels, newInterview} from '../lib/interview.mjs';
import {catalogInfo, detectTopics, rankCompanies} from '../lib/matching.mjs';
import {containsPrice, unsafeContact, unverifiedCompany, validateExtraction, yandexSettings} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

const config=yandexSettings({YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'});
const completed=text=>Response.json({status:'completed',output:[
  {type:'message',role:'assistant',content:[{type:'output_text',text}]},
]});
const extraction=({facts={},...fields}={})=>({
  facts:{...Object.fromEntries(Object.keys(labels).map(key=>[key,''])),...facts},
  needs:[],field:'ready',question:'',options:[],reply:'',...fields,
});
const sample={
  ru:{problem:'Пропускаем звонки клиентов',intro:'Понимаю. ',advice:'Возьмите один обезличенный пример. '},
  en:{problem:'We miss customer calls',intro:'I understand. ',advice:'Start with an example from your call log. '},
};
const voice=language=>({stage:'results',needs:['voice'],language,brief:{problem:sample[language].problem},messages:[]});
const ask=(text,language='ru',pilot=false)=>advise(config,voice(language),'Как проверить?',pilot,async()=>completed(text));
const plan=text=>'1. Подготовьте обычный звонок и исключение.\n2. '+text+'\n3. Сверьте результат с журналом звонков.';

function modelFields(text,language='ru') {
  const {problem,intro}=sample[language];
  const question=text.endsWith('?') ? text : text.replace(/\.$/u,'')+'?';
  const reply=intro+text;
  const verified=validateExtraction(extraction({question,reply,options:[text]}),problem,language);
  return {verified,question,reply};
}

async function assertBlocked(text,language='ru') {
  const {verified}=modelFields(text,language);
  assert.equal(verified.question,'',text);
  assert.equal(verified.reply,'',text);
  assert.deepEqual(verified.options,[],text);
  const advice=sample[language].advice+text;
  assert.equal((await ask(advice,language)).mode,'fallback',text);
}

async function assertAccepted(text,language='ru') {
  const {verified,question,reply}=modelFields(text,language);
  assert.equal(verified.question,question);
  assert.equal(verified.reply,reply);
  assert.deepEqual(verified.options,[text]);
  const advice=sample[language].advice+text;
  assert.deepEqual(await ask(advice,language),{text:advice,mode:'yandex'},text);
}

test('Предложения сообщить контакты и запросы контактов отсеиваются во всех полях',async()=>{
  for (const text of [
    'Оставьте свои контактные данные',
    'На какой адрес электронной почты направить подборку?',
    'Продиктую номер телефона',
    'Продиктуйте номер телефона',
    'Вышлите свой номер',
    'Скиньте вашу почту',
    'Передайте контактную информацию в чат.',
    'Отправьте свой адрес электронной почты.',
    'Можете дать ваши контактные данные?',
    'Готов продиктовать свой номер.',
  ]) {
    assert.ok(unsafeContact(text),text);
    await assertBlocked(text);
    assert.equal((await ask(plan(text),'ru',true)).mode,'fallback',text);
  }
});

test('Рабочие вопросы о почте и телефонии проходят проверку',async()=>{
  for (const text of [
    'Сколько писем приходит на вашу почту в день?',
    'Как сотрудники обрабатывают свою почту?',
    'Можно ли подключить вашу почту к поиску?',
    'Как клиенты дозваниваются на ваш телефон?',
    'Как разбираете почту?',
  ]) {
    assert.equal(unsafeContact(text),false,text);
    await assertAccepted(text);
  }
  await assertAccepted('How do customers reach your phone line?','en');
});

test('Цены определяются с точкой и без неё, годы и счётные единицы проходят',async()=>{
  for (const phrase of [
    'Стоимость проекта составит пятьдесят тысяч',
    'Внедрение обойдётся в сто тысяч',
    'Прайс начинается с 25 000',
    'Тариф составляет 50 тыс',
    'Тариф составляет 50тыс',
  ]) for (const text of [phrase,phrase+'.']) {
    assert.ok(containsPrice(text),text);
    await assertBlocked(text);
  }
  for (const text of [
    'Проверьте отчёты за 2025 год в 1С.',
    'Посмотрите отчёты за 4 года и выберите обычный пример.',
    'Возьмите данные за 5 лет.',
    'Попросите показать процесс за 2 шага.',
    'Найдите ошибку за 1 шаг или за 3 шага.',
    'Проверьте стабильность результата за 2 прогона.',
    'Уточните, можно ли исправить ошибку за 2 итерации.',
    'Обсудите стоимость для 2 направлений.',
    'Возьмите один обезличенный файл из 1 тыс. позиций.',
  ]) {
    assert.equal(containsPrice(text),false,text);
    const {verified,question}=modelFields(text);
    assert.equal(verified.question,question,text);
    assert.deepEqual(verified.options,[text],text);
    assert.deepEqual(await ask(text),{text,mode:'yandex'},text);
  }
});

test('Выдуманные поставщики блокируются в рекомендациях и утверждениях при любом регистре',async()=>{
  for (const phrase of [
    'Ромашка — лучший вариант для вас.',
    'Ромашка внедрит решение за неделю.',
    'Ромашка уже внедряла такую систему?',
    'Рекомендуем супербот.',
    'Супербот — подходящий исполнитель.',
  ]) for (const text of [phrase,phrase.toLowerCase(),phrase.toUpperCase()]) {
    assert.ok(unverifiedCompany(text),text);
    await assertBlocked(text);
  }
  for (const text of ['Superbot works with clinics.','superbot implements call workflows.']) {
    assert.ok(unverifiedCompany(text,[],'en'),text);
    await assertBlocked(text,'en');
  }
});

test('Рабочие роли, названия разделов и вкладок проходят проверку',async()=>{
  for (const text of [
    'Бот может уточнить свободное время и передать звонок администратору.',
    ...'Чат-бот Ассистент Агент Система Сервис Модуль Решение Платформа'.split(' ')
      .map(subject=>subject+' может сохранить запись в журнале.'),
    ...'Подрядчик Исполнитель Компания Команда Специалист Администратор Менеджер Оператор'.split(' ')
      .map(subject=>subject+' может сверить результат.'),
    'Вы можете проверить журнал звонков.',
    'Мы можем пройти один сценарий.',
    'Раздел: Контрагенты.',
    'Проверьте работу с вкладкой «Заказы».',
  ]) {
    assert.equal(unverifiedCompany(text),false,text);
    await assertAccepted(text);
  }
  for (const text of ['Assistant can help with the call.','The module works with your call log.']) {
    await assertAccepted(text,'en');
  }
});

async function localApp(t,{cloudFetch,persist=false}={}) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const directory=persist ? mkdtempSync(join(tmpdir(),'navigator-v6-')) : null;
  const dbPath=directory ? join(directory,'navigator.sqlite') : ':memory:';
  let app,origin,state,cookie;
  async function start() {
    app=createApp({env,dbPath,smtp:null,cloudFetch});
    app.listen(0,'127.0.0.1');
    await once(app,'listening');
    origin='http://127.0.0.1:'+app.address().port;
  }
  async function stop() {
    if (app?.listening) await new Promise(done=>app.close(done));
  }
  t.after(async()=>{
    await stop();
    if (directory) rmSync(directory,{recursive:true,force:true});
  });
  async function read() {
    const response=await fetch(origin+'/api/session',{headers:{cookie}});
    assert.equal(response.status,200);
    return response.json();
  }
  await start();
  const session=await fetch(origin+'/api/session');
  assert.equal(session.status,200);
  cookie=session.headers.get('set-cookie').split(';')[0];
  state=await session.json();
  return {
    async turn(action,text='',brief) {
      const response=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
        body:JSON.stringify({action,text,brief,revision:state.revision,requestId:randomUUID()})});
      assert.equal(response.status,200,await response.clone().text());
      state=await response.json();
      return state;
    },
    async reload() {
      if (persist) { await stop(); await start(); }
      const prior=state;
      state=await read();
      assert.equal(state.chatId,prior.chatId);
      assert.equal(state.revision,prior.revision);
      return state;
    },
  };
}

test('Ответ consult проверяет реальные предложения отправить контакты перед выводом',async t=>{
  const safe='Проверьте, как сотрудники сейчас обрабатывают свою почту.';
  let calls=0;
  const client=await localApp(t,{cloudFetch:async(_url,options)=>{
    assert.equal(JSON.parse(options.body).text,undefined);
    return completed(++calls===1 ? 'Продиктуйте номер телефона, чтобы передать подборку.' : safe);
  }});
  await client.turn('say','Пропускаем звонки');
  await client.turn('match');
  const filtered=await client.turn('consult','Как проверить решение?');
  assert.equal(filtered.mode,'fallback');
  assert.doesNotMatch(filtered.messages.at(-1).text,/продиктуйте/iu);
  const allowed=await client.turn('consult','Как проверить почту на одном примере?');
  assert.equal(allowed.mode,'yandex');
  assert.equal(allowed.messages.at(-1).text,safe);
  assert.equal(calls,2);
});

test('Удаление видимого отказа очищает старую цитату и переживает перезапуск SQLite',async t=>{
  const original='Нужно переносить накладные без 1С';
  const problem='Нужно переносить накладные';
  let calls=0;
  const client=await localApp(t,{persist:true,cloudFetch:async(_url,options)=>{
    const {message}=JSON.parse(JSON.parse(options.body).input);
    assert.equal(message,original);
    calls++;
    return completed(JSON.stringify(extraction({facts:{problem,tools:'без 1С'}})));
  }});
  const intake=await client.turn('say',original);
  assert.equal(intake.mode,'yandex');
  assert.deepEqual(intake.brief,{problem,tools:'без 1С'});
  const before=await client.turn('match');
  assert.deepEqual(before.matches,[]);
  const edited=await client.turn('edit','',{...before.brief,tools:''});
  assert.deepEqual(edited.brief,{problem});
  assert.deepEqual(edited.topicIds,['documentData']);
  const fresh=rankCompanies({problem});
  assert.equal(fresh[0].id,'m10');
  assert.deepEqual(edited.matches,fresh);
  assert.deepEqual((await client.reload()).matches,edited.matches);
  assert.equal(calls,1);
});

test('Редактирование инструментов сохраняет сайт после отказа от WhatsApp',async t=>{
  const client=await localApp(t,{persist:true});
  await client.turn('say','Нужен бот в WhatsApp');
  await client.turn('say','Не нужен бот в WhatsApp');
  await client.turn('say','Нужен чат-бот на сайте');
  const before=await client.turn('match');
  assert.deepEqual(before.topicIds,['knowledge']);
  assert.deepEqual(before.matches.map(card=>[card.id,card.score]),[['m11',78]]);
  const edited=await client.turn('edit','',{...before.brief,tools:'Excel'});
  assert.equal(edited.brief.tools,'Excel');
  assert.deepEqual(edited.topicIds,before.topicIds);
  assert.deepEqual(edited.matches,before.matches);
  const restored=await client.reload();
  assert.deepEqual(restored.topicIds,edited.topicIds);
  assert.deepEqual(restored.matches,edited.matches);
});

test('Явное решение в чате возвращает телефонию или WhatsApp без редактирования брифа',async t=>{
  for (const [decline,request,topic,first,score] of [
    ['Без звонков','Передумали. Нужна запись по телефону','voice','m3',100],
    ['Не нужен бот в WhatsApp','Передумали, нужен бот в WhatsApp','messages','m11',78],
  ]) {
    const client=await localApp(t);
    const before=await client.turn('say',decline);
    assert.deepEqual(before.topicIds,[]);
    await client.turn('say',request);
    const result=await client.turn('match');
    assert.deepEqual(result.topicIds,[topic]);
    assert.deepEqual([result.matches[0].id,result.matches[0].score],[first,score]);
    assert.deepEqual((await client.reload()).matches,result.matches);
  }
});

test('Новая реплика снимает отказ в заполненном брифе, история и повторный отказ сохраняют его',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужно переносить накладные без 1С');
  for (const text of [
    'Раньше приходилось переносить в 1С вручную',
    'Переносим в 1С вручную',
    'Нужно уйти с 1С',
    'Хотим отказаться от 1С',
  ]) await client.turn('say',text);
  const before=await client.turn('match');
  assert.deepEqual(before.matches,[]);

  const second=await localApp(t);
  await second.turn('say','Нужно переносить накладные без 1С');
  await second.turn('say','Передумали. Нужна настройка 1С');
  const result=await second.turn('match');
  assert.ok(result.topicIds.includes('accounting'));
  assert.equal(result.matches[0].id,'m10');
});

test('Клаузы различают сбой АТС и Wi-Fi в локальной ветке и с ответом модели',async t=>{
  const pbx='У нас есть Wi-Fi, но не работает АТС.';
  const network='У нас есть Wi-Fi, но он не работает.';
  const suggested=extraction({facts:{problem:pbx},needs:[{id:'pbx',quote:'не работает АТС'}]});
  const model=validateExtraction(suggested,pbx);
  assert.deepEqual(model.needs,['pbx']);
  const state=newInterview();
  applyAnswer(state,pbx,model);
  assert.deepEqual(state.needs,['pbx']);
  assert.deepEqual(findMatches(state),[]);
  for (const problem of [pbx,'У нас есть Wi-Fi, а АТС не работает.']) {
    assert.deepEqual(detectTopics(problem),['pbx']);
    assert.deepEqual(rankCompanies({problem}),[]);
  }
  const offline=await localApp(t);
  await offline.turn('say',network);
  const active=await offline.turn('match');
  assert.deepEqual(active.topicIds,['network']);
  assert.deepEqual([active.matches[0].id,active.matches[0].score],['m19',100]);

  const complex='Сохранить интеграции. '+pbx;
  let calls=0;
  const cloud=await localApp(t,{cloudFetch:async(_url,options)=>{
    const {message}=JSON.parse(JSON.parse(options.body).input);
    assert.equal(message,complex);
    calls++;
    return completed(JSON.stringify(suggested));
  }});
  assert.equal((await cloud.turn('say',complex)).mode,'yandex');
  const protectedGap=await cloud.turn('match');
  assert.equal(calls,1);
  assert.deepEqual(protectedGap.topicIds,['pbx']);
  assert.deepEqual(protectedGap.matches,[]);
});

test('Настройка, доработка и обмен установленной 1С дают направление учёта',()=>{
  for (const problem of [
    'У нас уже есть 1С, нужна настройка.',
    'У нас уже есть 1С. Нужна доработка.',
    'У нас уже есть 1С, нужна её настройка.',
    'У нас уже есть 1С, хотим настроить обмен.',
  ]) {
    assert.deepEqual(detectTopics(problem),['accounting'],problem);
    assert.equal(rankCompanies({problem})[0].id,'m10',problem);
  }
  assert.deepEqual(detectTopics('У нас уже есть 1С, хотим настроить Wi-Fi.'),['network']);
  assert.equal(catalogInfo.memberCount,22);
  assert.equal(catalogInfo.profileCount,24);
});

test('Цитаты не меняют операторы, валюту и знак перед числом',()=>{
  for (const [message,bad] of [
    ['Контролируем остаток <5 единиц.',['>5','<=5','5','>= 5']],
    ['У нас до 500 в месяц.',['$500','€500','£ 500','~500','+500']],
    ['Подготовьте бриф для 5 сотрудников.',['₽5','-5','±5','+5','5%']],
    ['Осталось >= 10 единиц.',['<=10','>10','10']],
  ]) for (const goal of bad) {
    assert.deepEqual(validateExtraction(extraction({facts:{goal}}),message).facts,{},goal);
  }
  for (const [message,goal] of [
    ['Контролируем остаток <5 единиц.','<5 единиц'],
    ['Осталось >= 10 единиц.','>=10 единиц'],
    ['У нас до 500 в месяц.','до 500'],
    ['В наличии 5% резервов.','5% резервов'],
    ['Остаток -5 единиц.','-5'],
  ]) assert.equal(validateExtraction(extraction({facts:{goal}}),message).facts.goal,goal);
});

test('Проверки на репликах длиной 1800 символов выполняются в ограниченное время',()=>{
  const script=`
    import { performance } from 'node:perf_hooks';
    import { detectTopics } from './lib/matching.mjs';
    import { containsPrice, unsafeContact, unverifiedCompany, validateExtraction } from './lib/yandex.mjs';
    const full=(phrase,tail='')=>phrase.repeat(1800).slice(0,1800-tail.length)+tail;
    const repeats=[
      full('Не хочу переносить сведения ', ' счета в 1С вручную'),
      full('подскажите, пожалуйста, ваш ', ' номер договора'),
      full('раздел: описание работы, ', ' следующий этап'),
      full('стоимость без уточнений ', ' 2 филиала'),
      full('Сейчас 5 единиц и 500 обращений. ', ' Остаётся <5 единиц.'),
    ];
    const model={facts:{problem:'',business:'',goal:'>5 единиц',tools:'',budget:'',timing:''},
      needs:[],field:'ready',question:'',options:[],reply:''};
    const started=performance.now();
    for (let i=0;i<5;i++) for (const text of repeats) {
      detectTopics(text);
      containsPrice(text);
      unsafeContact(text);
      unverifiedCompany(text);
      validateExtraction(model,text);
    }
    console.log(Math.round(performance.now()-started));
  `;
  const elapsed=Number(execFileSync(process.execPath,['--input-type=module','-e',script],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',timeout:4500,
  }).trim());
  assert.ok(Number.isFinite(elapsed) && elapsed<2000,'25 полных проверок заняли '+elapsed+' мс');
});
