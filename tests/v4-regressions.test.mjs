import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {applyAnswer, findMatches, labels, newInterview} from '../lib/interview.mjs';
import {detectTopics, excludedSystems, rankCompanies} from '../lib/matching.mjs';
import {validateExtraction, yandexSettings} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

const config=yandexSettings({YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'});
const completed=text=>Response.json({status:'completed',output:[
  {type:'message',role:'assistant',content:[{type:'output_text',text}]},
]});
function extraction({facts={},...fields}={}) {
  return {facts:{...Object.fromEntries(Object.keys(labels).map(key=>[key,''])),...facts},
    needs:[],field:'ready',question:'',options:[],reply:'',...fields};
}
const resultState=(problem,needs,language='ru')=>({...newInterview(),stage:'results',needs,language,brief:{problem}});
const voice=language=>resultState(language==='en'?'We miss customer calls':'Пропускаем звонки клиентов',['voice'],language);
const ask=(text,state,pilot=false,fetcher=async()=>completed(text))=>advise(config,state,'Что обсудить?',pilot,fetcher);
const plan=(line,language='ru')=>language==='en'
  ? '1. Prepare a normal call and an exception.\n2. '+line+'\n3. Compare the result with your call log.'
  : '1. Подготовьте обычный звонок и исключение.\n2. '+line+'\n3. Сравните результат с журналом звонков.';

async function assertBlocked(text,language='ru') {
  const question=text.endsWith('?') ? text : text+'?';
  const reply=(language==='en'?'I understand. ':'Понимаю. ')+question;
  const source=language==='en'?'We miss customer calls':'Пропускаем звонки клиентов.';
  const filtered=validateExtraction(extraction({question,reply,options:[text]}),source,language);
  assert.equal(filtered.question,'',text);
  assert.equal(filtered.reply,'',text);
  assert.deepEqual(filtered.options,[],text);
  const intro=language==='en'?'First, discuss the test with your team. ':'Сначала обсудите условия проверки. ';
  assert.equal((await ask(intro+question,voice(language))).mode,'fallback',text);
  assert.equal((await ask(plan(question,language),voice(language),true)).mode,'fallback',text);
}

test('Личные контакты блокируются во всех полях, в совете и в плане проверки',async()=>{
  for (const phrase of [
    'Напишите ваш номер','Укажите свой номер','Какой у вас личный номер','Контактный номер','Номер для связи',
    'Можно номер в чат','Оставьте номер','Подскажите телефон','Скажите почту','Дайте контакт',
    'Оставлю свой номер','Оставлю номер в чате','Можно уточнить, как узнать телефон',
    'По какому номеру с вами связаться','На какой номер вам отправить план','На какой номер написать',
    'На какой номер можно позвонить','Могу узнать вашу электронную почту','Какую почту указать для связи',
  ]) await assertBlocked(phrase);
  for (const phrase of ['Could you tell me your email','Your email','Share your phone number'])
    await assertBlocked(phrase,'en');
});

test('Номера рабочих документов и вопросы о работе с почтой проходят',async()=>{
  const questions=[
    'Какой номер договора у вас?','Укажите ваш номер заказа?','Подскажите номер версии?',
    'Скажите номер заявки?','Напишите номер счёта в чате?','Укажите номер акта для сверки?',
    'Дайте номер накладной?','Как сейчас разбираете входящую почту?',
  ];
  for (const question of questions) {
    const reply='Понимаю. '+question;
    const filtered=validateExtraction(extraction({question,reply,options:[question]}),'Проверяем, как работают сотрудники.');
    assert.equal(filtered.question,question);
    assert.equal(filtered.reply,reply);
    assert.deepEqual(filtered.options,[question]);
    const text='Возьмите один обезличенный пример. '+question;
    assert.deepEqual(await ask(text,voice()),{text,mode:'yandex'},question);
    const pilot=plan(question);
    assert.deepEqual(await ask(pilot,voice(),true),{text:pilot,mode:'yandex'},question);
  }
});

test('Короткие названия в кавычках и рекомендации после двоеточия проверяются',async()=>{
  for (const phrase of [
    'Начните с «Супербот»','Спросите у «Супербот»','Уточните у «Супербот»','Попробуйте «супербот»',
    'Подойдёт «Супербот»','Подготовьте пример для «Супербот»','Рассмотрите «супер бот плюс»',
    'Хороший вариант: Супербот','Хороший вариант: Супербот с настройкой звонков для вашей компании',
    'Вариант для проверки: «Супербот Плюс»',
  ]) await assertBlocked(phrase);
  for (const phrase of ['Start with Superbot','Good option: Superbot','Try “super bot”'])
    await assertBlocked(phrase,'en');
  for (const text of [
    'Задайте вопрос: «Покажите, как клиент выберет время?»',
    'Спросите на демонстрации: «Покажите запись».',
    'Дайте обычный пример: Покажите, как сотрудник сможет найти запись.',
    'Проверьте, где сотрудник увидит статус «Готово» после обработки заказа.',
  ]) {
    assert.deepEqual(await ask(text,voice()),{text,mode:'yandex'});
    const pilot=plan(text);
    assert.deepEqual(await ask(pilot,voice(),true),{text:pilot,mode:'yandex'});
  }
});

test('Непроверенный исполнитель не может обещать разработку, настройку или внедрение',async()=>{
  for (const phrase of [
    'Ромашка внедрит решение за неделю','Ромашка автоматизирует закупки','Ромашка специализируется на звонках',
    'Супербот решает такие задачи','Супербот настроит подключение','Супербот поможет с записью',
    'Супербот сделает помощника','Супербот разработает сервис','Супербот предложит сценарий',
    'Супербот подключит телефонию','Супербот готов помочь с заявками',
    '— Ромашка внедрит решение за неделю',
  ]) await assertBlocked(phrase);
  for (const phrase of ['Superbot specializes in customer calls','Superbot implements call workflows',
    'Superbot offers a call assistant']) await assertBlocked(phrase,'en');
});

test('Рабочие должности и системы допустимы в совете и плане проверки',async()=>{
  const roles='Администратор Бухгалтер Кладовщик Диспетчер Менеджер Сотрудник Руководитель Преподаватель Закупщик Оператор Продавец Клиент Врач Мастер Директор Ответственный';
  const systems='Проверьте обмен Outlook, Gmail и SAP. Возьмите пример из Android и iOS и проверьте SMTP. Сравните ВКонтакте, Ozon и Wildberries.';
  for (const text of [...roles.split(' ').map(role=>role+' может сверить результат с журналом звонков.'),systems]) {
    assert.deepEqual(await ask(text,voice()),{text,mode:'yandex'},text);
    const pilot=plan(text);
    assert.deepEqual(await ask(pilot,voice(),true),{text:pilot,mode:'yandex'},text);
  }
  const samples=[
    ['en','The administrator can help. The clerk can check the result against the call log.',
      '1. Prepare a normal call and an exception.\n2. Administrator can help with the test.\n3. Compare the result with the call log.'],
    ['de','Der Disponent kann helfen. Vergleichen Sie das Ergebnis mit den Anrufen.',
      '1. Bereiten Sie einen normalen Anruf und eine Ausnahme vor.\n2. Mitarbeiter kann helfen und den Anruf prüfen.\n3. Vergleichen Sie das Ergebnis mit dem Protokoll.'],
    ['fr','Le responsable peut aider et comparer le résultat avec le journal des appels.',
      '1. Préparez un appel normal et une exception.\n2. Administrateur peut aider à vérifier les appels.\n3. Comparez le résultat avec le journal.'],
    ['es','El responsable puede ayudar y comparar el resultado con el registro de llamadas.',
      '1. Prepare una llamada normal y una excepción.\n2. Administrador puede ayudar a revisar el resultado.\n3. Compare el resultado con el registro de llamadas.'],
  ];
  for (const [locale,text,pilot] of samples) {
    assert.deepEqual(await ask(text,voice(locale)),{text,mode:'yandex'});
    assert.deepEqual(await ask(pilot,voice(locale),true),{text:pilot,mode:'yandex'});
  }
});

test('Совет и план допускают проверенные названия продуктов текущей выдачи',async()=>{
  for (const [id,problem,topic,product] of [
    ['m2','Нужно защитить персональные данные','security','DocShell'],
    ['m2','Нужно автоматизировать подбор персонала','hiring','GoTalent'],
    ['m3','Пропускаем звонки клиентов','voice','Selena'],
    ['m12','Нужно симуляционное обучение на виртуальном пациенте в медицине','learning','NeuroDoc'],
    ['m12','Нужна электронная очередь для МФЦ','queue','ГосКод'],
    ['m8','Нужно видеонаблюдение для безопасности','video','Вираж-1'],
  ]) {
    const state=resultState(problem,[topic]);
    assert.ok(findMatches(state).some(card=>card.id===id),product);
    const text='Попросите показать работу «'+product+'» на обезличенном примере.';
    assert.deepEqual(await ask(text,state,false,async(_url,options)=>{
      const request=JSON.parse(JSON.parse(options.body).input);
      assert.ok(request.companies.some(company=>company.products.includes(product)),product);
      return completed(text);
    }),{text,mode:'yandex'},product);
    const pilot=plan(text);
    assert.deepEqual(await ask(pilot,state,true),{text:pilot,mode:'yandex'},product);
    const other=resultState('Нужно разработать мобильное приложение',['mobile']);
    assert.ok(findMatches(other).every(card=>card.id!==id),product);
    assert.equal((await ask(text,other)).mode,'fallback',product);
  }
});

test('Цены с сокращениями, числами прописью и без символа валюты блокируются',async()=>{
  for (const phrase of [
    '15 000 р.','Десять долларов за проверку','Сорок евро','Десять тысяч','Стоимость примерно 100 000',
    'Цена настройки 35 000','Стоит около 20 000','Оценка подключения 105 000','Обойдётся в 100 000',
    'Подключение будет стоить: 100 000',
  ]) await assertBlocked(phrase);
  for (const phrase of ['500 dollars','275 euros','260 rubles','42 pounds','Fifty thousand rubles',
    'Five hundred dollars']) await assertBlocked(phrase,'en');
  const text='Стоит проверить подключение к 1С. Попросите отдельно оценить стоимость настройки.';
  assert.deepEqual(await ask(text,voice()),{text,mode:'yandex'});
  const state=resultState('Звонки клиентов',['voice']);
  state.brief.budget='До 15 000 ₽';
  const grounded='Уточните, что входит в бюджет до 15 000 р.';
  assert.deepEqual(await ask(grounded,state),{text:grounded,mode:'yandex'});
});

test('В цитате сохраняется область каждого отказа',()=>{
  const message='Нужна автоматизация закупок. Не нужен бот в Telegram, не нужна и 1С.';
  for (const goal of ['бот в Telegram, не нужна и 1С','нужен бот в Telegram, не нужна и 1С','Telegram, не нужна и 1С']) {
    assert.deepEqual(validateExtraction(extraction({facts:{goal}}),message).facts,{},goal);
  }
  const tools='Не нужен бот в Telegram, не нужна и 1С';
  const problem='автоматизация закупок';
  const output=extraction({facts:{problem,tools},needs:[
    {id:'procurement',quote:problem},{id:'messages',quote:'бот в Telegram'},
  ]});
  const verified=validateExtraction(output,message);
  assert.deepEqual(verified.facts,{problem,tools});
  assert.deepEqual(verified.needs,['procurement']);
});

async function localApp(t,cloudFetch) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const app=createApp({env,dbPath:':memory:',smtp:null,cloudFetch});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(done=>app.close(done)));
  const origin='http://127.0.0.1:'+app.address().port;
  const session=await fetch(origin+'/api/session');
  const cookie=session.headers.get('set-cookie').split(';')[0];
  let state=await session.json();
  return {
    async turn(action,text='',brief) {
      const result=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
        body:JSON.stringify({action,text,brief,revision:state.revision,requestId:randomUUID()})});
      assert.equal(result.status,200,await result.clone().text());
      state=await result.json();
      return state;
    },
    async read() {
      const result=await fetch(origin+'/api/session',{headers:{cookie}});
      assert.equal(result.status,200);
      return result.json();
    },
  };
}

for (const [problem,refusal,vendor,topic] of [
  ['Нужен чат-бот в Telegram с ответами по базе знаний','Без чат-бота','m11','messages'],
  ['Нужен голосовой бот для записи клиентов','Без голосового бота','m3','voice'],
]) {
  test('Правка бюджета сохраняет отказ «'+refusal+'» до явного нового запроса',async t=>{
    const client=await localApp(t);
    const initial=await client.turn('say',problem);
    assert.ok(initial.topicIds.includes(topic));
    await client.turn('say',refusal);
    const before=await client.turn('match');
    assert.ok(before.matches.every(card=>card.id!==vendor));
    assert.ok(!before.topicIds.includes(topic));
    const edited=await client.turn('edit','',{...before.brief,budget:'До 120 000 рублей'});
    assert.deepEqual(edited.topicIds,before.topicIds);
    assert.ok(edited.matches.every(card=>card.id!==vendor));
    assert.deepEqual((await client.read()).matches,edited.matches);
    const reenabled=await client.turn('edit','',{...edited.brief,goal:'Передумали. '+problem});
    assert.ok(reenabled.topicIds.includes(topic));
    assert.ok(reenabled.matches.some(card=>card.id===vendor));
  });
}

test('Новое описание потерянных звонков снимает ранее сохранённый отказ от телефонии',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужна онлайн-запись клиентов через сайт');
  await client.turn('say','Без звонков');
  const before=await client.turn('match');
  assert.ok(before.matches.every(card=>card.id!=='m3'));
  const result=await client.turn('edit','',{...before.brief,problem:'Клиенты не дозваниваются, пропускаем звонки'});
  assert.deepEqual(result.topicIds,['voice']);
  assert.equal(result.matches[0].id,'m3');
});

test('Отказ от голосового бота исключает смежную запись по телефону при правке бюджета',async t=>{
  const client=await localApp(t);
  const first=await client.turn('say','Нужен голосовой бот и онлайн-запись клиентов через сайт');
  assert.ok(first.topicIds.includes('voice'));
  assert.ok(first.topicIds.includes('booking'));
  await client.turn('say','Без голосового бота');
  const before=await client.turn('match');
  assert.deepEqual(before.topicIds,['booking']);
  assert.ok(before.matches.every(card=>card.id!=='m3'));
  const edited=await client.turn('edit','',{...before.brief,budget:'Уточним позже'});
  assert.deepEqual(edited.topicIds,before.topicIds);
  assert.ok(edited.matches.every(card=>card.id!=='m3'));
});

test('Правка бюджета сохраняет детали задачи и цели, правка текста обновляет контекст одного поля',async t=>{
  const problem='У нас салон красоты. Клиенты записываются с задержкой, нужна онлайн-запись через YCLIENTS.';
  const goal='Хочу быстрее отвечать клиентам. Нужен помощник 24/7, который отвечает на сообщения в Telegram.';
  const assistant=new Map([
    [problem,{problem:'нужна онлайн-запись',business:'салон красоты'}],
    [goal,{goal:'быстрее отвечать клиентам'}],
  ]);
  const client=await localApp(t,async(_url,options)=>{
    const {message}=JSON.parse(JSON.parse(options.body).input);
    assert.ok(assistant.has(message),message);
    return completed(JSON.stringify(extraction({facts:assistant.get(message)})));
  });
  let result=await client.turn('say',problem);
  assert.equal(result.field,'goal');
  result=await client.turn('say',goal);
  assert.deepEqual(result.brief,{problem,business:'салон красоты',goal});
  const initial=await client.turn('match');
  const criteria=state=>new Set(state.matches.flatMap(c=>c.criteria.map(item=>item.system || item.feature)));
  for (const item of ['Telegram','YCLIENTS','alwaysOn']) assert.ok(criteria(initial).has(item),item);

  result=await client.turn('edit','',{...initial.brief,budget:'До 120 000 рублей'});
  assert.deepEqual(result.topicIds,initial.topicIds);
  assert.deepEqual(criteria(result),criteria(initial));
  assert.deepEqual((await client.read()).matches,result.matches);

  result=await client.turn('edit','',{...result.brief,problem:'Нужна онлайн-запись клиентов через сайт'});
  assert.ok(!criteria(result).has('YCLIENTS'));
  assert.ok(criteria(result).has('Telegram'));
  assert.ok(criteria(result).has('alwaysOn'));

  result=await client.turn('edit','',{...result.brief,goal:'Клиенты видят свободное время на сайте'});
  assert.deepEqual(result.topicIds,['booking']);
  assert.ok(!criteria(result).has('Telegram'));
  assert.ok(!criteria(result).has('alwaysOn'));
});

test('Отказ в форме намерения исключает систему из подбора',()=>{
  for (const [request,system,vendor,exits] of [
    ['Нужно настраивать 1С и переносить счета','1С','m10',[
      'Хотим отказаться от 1С','Хотим отказываться от 1С','Решили уйти от 1С',
      'Хотим избавиться от 1С','Нужно исключить 1С',
    ]],
    ['Пропускаем звонки клиентов','Телефония','m3',['Хотим отказаться от звонков']],
  ]) for (const decline of exits) {
    const state=newInterview();
    applyAnswer(state,request);
    assert.ok(findMatches(state).some(c=>c.id===vendor),request);
    applyAnswer(state,decline);
    assert.deepEqual(state.refusedSystems,[system],decline);
    assert.ok(findMatches(state).every(c=>c.id!==vendor),decline);
    assert.deepEqual(rankCompanies({problem:decline}),[],decline);
  }
});

test('При отказе от голосового помощника или ассистента остаётся запрос настройки АТС',()=>{
  for (const name of ['голосового помощника','голосового ассистента','голосового бота']) {
    const problem='Нужна настройка АТС без '+name;
    assert.deepEqual(detectTopics(problem),['pbx']);
    assert.deepEqual(rankCompanies({problem}),[]);
  }
});

test('Установленный Wi-Fi в разных порядках слов не превращается в запрос на сеть',()=>{
  for (const problem of [
    'Нужна автоматизация закупок. Wi-Fi у нас уже есть.',
    'Нужна автоматизация закупок. У нас Wi-Fi уже есть.',
    'Нужна автоматизация закупок. Wi-Fi уже есть.',
    'Магазин. Есть 1С и Wi-Fi, задача — автоматизация закупок',
    'Магазин. Есть 1С, Excel и Wi‑Fi. Нужна автоматизация закупок',
  ]) {
    assert.deepEqual(detectTopics(problem),['procurement'],problem);
    assert.ok(rankCompanies({problem}).every(card=>card.id!=='m19'),problem);
  }
  for (const problem of ['У нас Wi-Fi уже есть, но постоянно пропадает','Есть 1С, нужно настроить Wi-Fi']) {
    assert.deepEqual(detectTopics(problem),['network'],problem);
    assert.ok(rankCompanies({problem}).some(card=>card.id==='m19'),problem);
  }
});

test('Отказ от одного канала сохраняет запрос на бота в другом канале или на сайте',()=>{
  for (const [problem,topic] of [
    ['Нужен бот в Telegram, а не в WhatsApp','messages'],
    ['Нужен бот в Telegram а не в WhatsApp','messages'],
    ['Нужен бот в Telegram, не через WhatsApp','messages'],
    ['Не нужен бот в WhatsApp, нужен бот во ВКонтакте','messages'],
    ['Не нужен бот в WhatsApp, нужен чат-бот на сайте','knowledge'],
  ]) {
    const state=newInterview();
    applyAnswer(state,problem);
    assert.deepEqual(state.needs,[topic],problem);
    assert.deepEqual(state.refusedSystems,['WhatsApp'],problem);
    assert.ok(findMatches(state).length,problem);
    assert.ok(findMatches(state).every(card=>!card.criteria.some(item=>item.system==='WhatsApp')),problem);
  }
  const state=newInterview();
  applyAnswer(state,'Нужен бот в Telegram для ответов клиентам');
  applyAnswer(state,'Не нужен бот в WhatsApp');
  assert.deepEqual(state.needs,['messages']);
  assert.deepEqual(state.refusedSystems,['WhatsApp']);
  assert.ok(findMatches(state)[0].criteria.some(item=>item.system==='Telegram'));

  const onlyWhatsApp=newInterview();
  applyAnswer(onlyWhatsApp,'Нужен бот в WhatsApp для ответов клиентам');
  applyAnswer(onlyWhatsApp,'Не нужен бот в WhatsApp');
  assert.deepEqual(onlyWhatsApp.needs,[]);
  assert.deepEqual(findMatches(onlyWhatsApp),[]);
});

test('Канал доставки документов не добавляет поиск писем, ввод и загрузка распознаются',()=>{
  for (const problem of [
    'Поставщики присылают на электронную почту счета, хотим обрабатывать PDF и заносить их в 1С',
    'Нужно вносить счета в 1С','Нужно автоматизировать загрузку накладных в 1С',
  ]) {
    assert.deepEqual(detectTopics(problem),['documentData'],problem);
    assert.deepEqual(rankCompanies({problem}).map(card=>card.id),['m10'],problem);
  }
  assert.deepEqual(detectTopics('Поставщики присылают на электронную почту счета, но письма не доходят'),['mailServer']);
  const independent='Поставщики отправляют на электронную почту. Документы анализируем отдельно, а здесь хотим искать письма';
  assert.ok(detectTopics(independent).includes('mail'));
});

test('Ручную работу и отказ от 1С можно описать в одном предложении без запятой',()=>{
  const problem='Не хочу 1С и не хочу переносить счета вручную';
  const state=newInterview();
  applyAnswer(state,problem);
  assert.deepEqual(state.needs,['documentData']);
  assert.deepEqual(state.refusedSystems,['1С']);
  assert.ok(findMatches(state).every(card=>card.id!=='m10'));
  assert.deepEqual(excludedSystems('Не хочу переносить счета в 1С вручную'),[]);
  assert.deepEqual(excludedSystems('Хотим исключить потерю заявок в CRM'),[]);
});
