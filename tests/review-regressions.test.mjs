import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {advise} from '../lib/advisor.mjs';
import {localizedMatches, say} from '../lib/dialogue.mjs';
import {applyAnswer, beginRevision, findMatches, labels, newInterview, showMatches} from '../lib/interview.mjs';
import {detectTopics, excludedSystems, rankCompanies} from '../lib/matching.mjs';
import {tryLocalIntake} from '../lib/router.mjs';
import {understand, validateExtraction, yandexSettings} from '../lib/yandex.mjs';
import {localizeMatch} from '../public/match-copy.js';
import {createApp} from '../server.mjs';

const response = text => Response.json({status:'completed',output:[
  {type:'message',role:'assistant',content:[{type:'output_text',text}]},
]});
const extraction = (values = {}) => ({facts:Object.fromEntries(Object.keys(labels).map(key=>[key,''])),
  needs:[],field:'ready',question:'',options:[],reply:'',...values});
const settings = yandexSettings({YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'});

test('Свободное уточнение потерянных писем сохраняет выбранную ветку',()=>{
  for (const [answer,id,company] of [
    ['Не доходят','mailServer','m2'],['Не можем найти','mail','m10'],['Забываем отвечать','mailRouting',null],
  ]) {
    const state=newInterview();
    assert.ok(tryLocalIntake(state,'Письма теряются'));
    assert.equal(state.clarify,'Письма теряются');
    assert.ok(tryLocalIntake(state,answer));
    assert.deepEqual(state.needs,[id]);
    assert.equal(state.clarify,undefined);
    assert.deepEqual(state.messages.filter(m=>m.role==='user').map(m=>m.text),['Письма теряются',answer]);
    showMatches(state);
    const matches=findMatches(state);
    if (company) assert.equal(matches[0].id,company);
    else assert.deepEqual(matches,[]);
  }
});

test('Модель не может добавить сеть по цитате про автоматизацию закупок',async t=>{
  const task='Нужна автоматизация закупок и сверка КП';
  let cloudCalls=0;
  const app=createApp({env:{YANDEX_API_KEY:'fake',YANDEX_FOLDER_ID:'test'},dbPath:':memory:',smtp:null,
    cloudFetch:async()=> {
      cloudCalls++;
      const output=extraction({needs:[{id:'network',quote:'автоматизация закупок'}]});
      output.facts.problem=task;
      return response(JSON.stringify(output));
    }});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(done=>app.close(done)));
  const origin='http://127.0.0.1:'+app.address().port;
  const session=await fetch(origin+'/api/session');
  const cookie=session.headers.get('set-cookie').split(';')[0];
  let state=await session.json();
  for (const [action,text] of [['say',task],['match','']]) {
    const result=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
      body:JSON.stringify({action,text,revision:state.revision,requestId:randomUUID()})});
    assert.equal(result.status,200);
    state=await result.json();
    assert.deepEqual(state.topicIds,['documentData','procurement']);
  }
  assert.equal(cloudCalls,1);
  assert.ok(state.matches.some(c=>c.id==='m10'));
  assert.ok(state.matches.every(c=>c.id!=='m19'));
});

test('Бытовые формулировки направляют к файлам, онлайн-записи и первой версии сервиса',()=>{
  for (const [text,ids,first] of [
    ['Заносить накладные в 1С',['documentData'],'m10'],
    ['Занести данные из Excel в 1С',['accounting'],'m10'],
    ['Нужна система для записи на маникюр и стрижку',['booking'],'m3'],
    ['Нужна система для записи клиентов',['booking'],'m3'],
    ['Бот в Telegram для записи клиентов',['messages','booking'],'m11'],
    ['Сделайте первую версию сервиса',['build'],'dk-alpa'],
  ]) {
    assert.deepEqual(detectTopics(text),ids,text);
    assert.equal(rankCompanies({problem:text})[0].id,first,text);
  }
});

test('Слово «бот» не выделяется внутри формы «работать»',()=>{
  for (const [text,ids] of [
    ['Настроить АТС, не работают входящие звонки',['pbx']],
    ['У нас химчистка штор. Работаем в WhatsApp',[]],
  ]) {
    assert.deepEqual(detectTopics(text),ids);
    assert.deepEqual(rankCompanies({problem:text}),[]);
  }
});

test('Онлайн-запись отделена от записи на звонке',()=>{
  const clinic='Нужна онлайн-запись на приём в клинике';
  assert.deepEqual(detectTopics(clinic),['booking']);
  const [related]=rankCompanies({problem:clinic});
  assert.equal(related.criteria[0].partial,true);
  assert.ok(related.score<100);

  const state=newInterview();
  const starter=state.choices.find(c=>c.label==='Пропускаем звонки');
  assert.ok(tryLocalIntake(state,starter.text));
  assert.ok(tryLocalIntake(state,'Записывать клиентов'));
  assert.deepEqual(state.needs,['voice']);
  assert.deepEqual(findMatches(state).map(c=>[c.id,c.score]),[['m3',100]]);
});

test('Очередь писем остаётся почтовой задачей, канал получения файлов не добавляет поиск писем',()=>{
  const queue='Нужна общая очередь для обработки писем с документами';
  assert.deepEqual(detectTopics(queue),['mailRouting']);
  assert.deepEqual(rankCompanies({problem:queue}),[]);
  assert.deepEqual(detectTopics(queue+'. И отдельно переносить счета в 1С'),['mailRouting','documentData']);
  for (const text of [
    'Поставщики присылают счета, накладные и акты в PDF на электронную почту. Хотим разбирать их и переносить в 1С.',
    'Поставщики присылают PDF на email. Хотим разбирать счета и переносить их в 1С.',
    'We receive PDF invoices by email and want to process them into 1C.',
    'Nous recevons des factures PDF par email et voulons les traiter.',
    'Wir erhalten PDF-Rechnungen per Email und wollen sie auslesen.',
    'Recibimos facturas PDF por email y queremos extraer los datos.',
  ]) assert.deepEqual(detectTopics(text),['documentData'],text);
  assert.deepEqual(detectTopics('We do not receive PDF invoices by email'),['mailServer']);
});

test('Описание боли сохраняет задачу и не объявляет отказ от используемой системы',()=>{
  for (const [text,topic,company] of [
    ['Не хочу вручную переносить счета в 1С','documentData','m10'],
    ['Не хотим терять заявки в CRM','crm','m15'],
    ['Не хочу пропускать звонки клиентов','voice','m3'],
    ['We do not want to lose customer calls','voice','m3'],
  ]) {
    const state=newInterview();
    applyAnswer(state,text);
    assert.deepEqual(state.needs,[topic],text);
    assert.deepEqual(excludedSystems(text),[],text);
    assert.equal(state.refusedSystems,undefined,text);
    assert.equal(findMatches(state)[0].id,company,text);
  }
  const text='Переносить счета в 1С без интеграции с CRM';
  assert.deepEqual(excludedSystems(text),['CRM']);
  assert.deepEqual(detectTopics(text),['documentData']);
  assert.deepEqual(rankCompanies({problem:text}).map(c=>c.id),['m10']);
});

test('Отказ от звонков, сайта, 1С или чат-бота снимает рекомендации по ним',()=>{
  const viaSite='Запись клиентов через сайт, без звонков';
  assert.deepEqual(detectTopics(viaSite),['booking']);
  assert.ok(rankCompanies({problem:viaSite}).every(c=>c.id!=='m3'));
  for (const [task,refusal,before,after] of [
    ['Нужна онлайн-запись клиентов','Без звонков',['booking'],['booking']],
    ['Нужно разработать сайт','Без сайта',['web'],[]],
    ['Нужно настроить 1С','Без 1С',['accounting'],[]],
    ['Нужен чат-бот в Telegram с ответами по базе знаний','Без чат-бота',['messages','knowledge'],[]],
  ]) {
    const state=newInterview();
    applyAnswer(state,task);
    assert.deepEqual(state.needs,before);
    assert.ok(findMatches(state).length);
    applyAnswer(state,refusal);
    assert.deepEqual(state.needs,after);
    assert.deepEqual(findMatches(state),[]);
  }
});

test('Новая задача пересматривает прежний отказ от 1С',()=>{
  for (const startRevision of [beginRevision, state=>{state.stage='intake';state.field='refine';}]) {
    const state=newInterview();
    applyAnswer(state,'Надо искать письма без 1С');
    assert.deepEqual(state.refusedSystems,['1С']);
    state.brief.tools='Работаем вручную. Без 1С.';
    showMatches(state);
    startRevision(state);
    if (startRevision===beginRevision) assert.equal(state.refusedSystems,undefined);
    applyAnswer(state,'Передумали, нужна настройка 1С');
    assert.equal(state.refusedSystems,undefined);
    assert.match(state.brief.tools,/работаем вручную/i);
    assert.doesNotMatch(state.brief.tools,/без 1с/i);
    assert.deepEqual(state.needs,['accounting']);
    assert.equal(findMatches(state)[0].id,'m10');
  }
});

test('Личные контакты фильтруются в трёх полях, а вопрос о входящих письмах проходит',()=>{
  const message='Разбираем входящую почту на работе.';
  const work='Как разбираете входящую почту?';
  for (const request of ['Подскажите вашу почту?','Давайте уточним вашу почту для связи.',
    'Оставьте телефон?','Напишите телефон?','Какой у вас телефон?','Поделитесь почтой?']) {
    const output=validateExtraction(extraction({reply:'Понимаю. '+request,
      question:request.replace(/\.$/,'?'),options:[request,work]}),message);
    assert.equal(output.reply,'',request);
    assert.equal(output.question,'',request);
    assert.deepEqual(output.options,[work],request);
  }
  assert.equal(validateExtraction(extraction({question:work}),message).question,work);
  const english='What do you do with incoming email?';
  assert.equal(validateExtraction(extraction({question:english}),message,'en').question,english);
});

test('Цитаты не теряют отрицание всей клаузы и сохраняют точные цифровые токены',()=>{
  for (const [message,word,id] of [
    ['Не нужна почта','почта','mail'],['Работаем без 1С и CRM','CRM','crm'],
    ['Не нужен бот для записи клиентов, только автоматизация закупок','бот для записи клиентов','booking'],
    ['Не нужен бот для записи клиентов, только автоматизация закупок','записи клиентов','booking'],
  ]) {
    const input=extraction({needs:[{id,quote:word}]});
    input.facts.problem=word;
    const result=validateExtraction(input,message);
    assert.deepEqual(result.facts,{},word);
    assert.deepEqual(result.needs,[],word);
  }
  const input=extraction();
  input.facts.problem='счет в pdf переносим в 1с';
  assert.equal(validateExtraction(input,'Счета в PDF переносим в 1С').facts.problem,input.facts.problem);
  input.facts.problem='помощник 24/7';
  assert.equal(validateExtraction(input,'Ищем помощника 24/7').facts.problem,input.facts.problem);
  assert.deepEqual(validateExtraction(input,'Ищем помощника 24/5').facts,{});
  input.facts.tools='без 1С и CRM';
  assert.equal(validateExtraction(input,'Работаем без 1С и CRM').facts.tools,input.facts.tools);
});

test('Подтверждение допускает естественное второе предложение и немецкие существительные',()=>{
  for (const [lang,reply] of [
    ['ru','Понимаю, давайте найдём исполнителя и обсудим детали.'],
    ['ru','Понимаю ваше затруднение. Начнём с одного примера.'],
    ['de','Ich verstehe Ihren Wunsch. Die Kunden sollen schnell eine Antwort auf ihre E-Mail bekommen.'],
    ['de','Ich verstehe. Das Unternehmen möchte seine Prozesse verbessern.'],
  ]) assert.equal(validateExtraction(extraction({reply}),'Тестовый запрос',lang).reply,reply);
  for (const reply of ['Понимаю, айти спектр подходит.','Понимаю, портал-юг может помочь.',
    'Понимаю. ООО Пример предлагает помощь.','Понимаю. Лучше спросить АО Пример.','Понимаю. Это оформит ИП Пример.'])
    assert.equal(validateExtraction(extraction({reply}),'Тестовый запрос','ru').reply,'',reply);
});

test('Совет показывает только компании из подбора и отклоняет цены и запросы контактов',async()=>{
  const state={...newInterview(),stage:'results',needs:['voice'],brief:{problem:'Пропускаем звонки'}};
  const ask = text => advise(settings,state,'Что обсудить?',false,async()=>response(text));
  const grounded='Попросите «айти спектр» показать, как администратор увидит запись.';
  assert.equal((await ask(grounded)).text,grounded);
  for (const text of [
    'Компания Ромашка может подключить запись.','Ромашка предлагает проверку на звонках.',
    'Ромашка может настроить обработку звонков.',
    'Попросите «портал-юг» настроить голосовые сценарии.', 'Обратитесь в ООО Пример для проверки.',
    'Договоритесь с АО Пример о первом звонке.', 'Сначала попросите ИП Пример показать запись.',
    'Стоимость подключения составит RUB 20000.', 'Подключение стоит USD 250.',
    'С вас 600 EUR за первый этап.', 'Подключение будет стоить 5000 руб.', 'Внедрение стоит 30 000 ₽.',
    'Подскажите вашу почту для передачи исполнителю.', 'Оставьте телефон для этой заявки.',
  ]) assert.equal((await ask(text)).mode,'fallback',text);
});

test('Сохранённый промпт отправляется без серверной инструкции и сохраняет схему ответа',async()=>{
  const state=newInterview();
  await understand({...settings,promptId:'prompt-id',extraInstructions:'Локальная инструкция'},state,'Теряем заявки',
    async (_,options)=>{
      const payload=JSON.parse(options.body);
      assert.deepEqual(payload.prompt,{id:'prompt-id'});
      assert.equal(Object.hasOwn(payload,'instructions'),false);
      assert.equal(Object.hasOwn(payload,'model'),false);
      assert.equal(payload.text.format.strict,true);
      return response(JSON.stringify(extraction()));
    });
});

test('Немецкий стартер по остаткам подбирает Портал-Юг',()=>{
  const task=say('de','stock1');
  assert.deepEqual(detectTopics(task),['stock']);
  assert.equal(rankCompanies({problem:task})[0].id,'m10');
});

test('Карточка полностью локализована при выборе языка и восстанавливает русский текст',()=>{
  const brief={business:'Кофейня',problem:'Автоматизировать работу. Интегрировать сайт, почту, телефонию, АТС, Google Таблицы, МойСклад и 1С.'};
  const [raw]=rankCompanies(brief,['automation']);
  assert.ok(raw.criteria.some(c=>c.industryKey==='industryHospitality'));
  assert.ok(raw.criteria.some(c=>c.feature==='publishedProject'));
  for (const key of ['systemWebsite','systemEmail','systemTelephony','systemPbx','systemGoogleSheets','systemMoySklad','system1C'])
    assert.ok(raw.criteria.some(c=>c.systemKey===key),key);

  let card=raw;
  for (const language of ['en','de','fr','es']) {
    const t=key=>say(language,key);
    card=localizeMatch(card,language,t);
    const [api]=localizedMatches({language},[raw]);
    const copy = c => [c.fitLabel,c.plainSummary,...c.verifyPoints,...c.whyList,
      ...c.criteria.flatMap(x=>[x.label,x.system,x.partialLabel,x.detail]).filter(Boolean)];
    assert.deepEqual(copy(card),copy(api));
    assert.doesNotMatch(copy(card).join(' '),/\p{Script=Cyrillic}/u);
    assert.equal(card.criteria.find(c=>c.feature==='publishedProject').label,t('publishedProject'));
    for (const c of card.criteria.filter(c=>c.systemKey)) assert.equal(c.system,t(c.systemKey));
  }
  const restored=localizeMatch(JSON.parse(JSON.stringify(card)),'ru',key=>say('ru',key));
  assert.equal(restored.plainSummary,raw.plainSummary);
  assert.deepEqual(restored.criteria.map(c=>[c.label,c.system]),raw.criteria.map(c=>[c.label,c.system]));
  assert.deepEqual(restored.whyList,raw.whyList);
  assert.deepEqual(restored.verifyPoints,raw.verifyPoints);
});

test('Мобильные стартеры имеют вертикальную компоновку, пустые части домена отклоняются',()=>{
  const style=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
  assert.match(style,/@media\(max-width:500px\)\{\s*\.choices\.initial\{grid-template-columns:repeat\(2,[^}]+\}\s*\.starter\{flex-direction:column;/u);
  const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  const helper=app.slice(app.indexOf('function webUrl('),app.indexOf('function link('));
  const webUrl=runInNewContext(helper+'\nwebUrl',{URL});
  for (const url of ['https://..','https://a..b','https://.example.org','https://invalid host','javascript:void(0)']) {
    assert.equal(webUrl(url),null,url);
  }
  assert.equal(webUrl('https://example.org/a').hostname,'example.org');
});

test('Немедленный подбор отвечает результатами без отдельного локального подтверждения',()=>{
  const state=newInterview();
  const task='Хотим заносить счета в 1С. Покажите варианты.';
  applyAnswer(state,task);
  assert.equal(state.stage,'results');
  assert.deepEqual(state.messages.map(m=>m.role),['user','assistant']);
  assert.equal(findMatches(state)[0].id,'m10');
});
