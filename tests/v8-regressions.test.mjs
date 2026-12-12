import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {say} from '../lib/dialogue.mjs';
import {applyAnswer, labels, newInterview} from '../lib/interview.mjs';
import {catalogInfo, detectTopics, excludedSystems, rankCompanies} from '../lib/matching.mjs';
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
const dialog={
  ru:['Пропускаем звонки клиентов','Понимаю. ',['Подготовьте пример звонка и исключение.','Сверьте результат с журналом звонков.']],
  en:['We miss customer calls','I understand. ',['Prepare a normal call and an exception.','Compare the result with your call log.']],
  de:['Unsere Kunden verpassen Anrufe','Ich verstehe. ',['Bereiten Sie einen normalen Anruf und eine Ausnahme vor.','Prüfen Sie das Ergebnis im Protokoll.']],
  fr:['Nous manquons des appels de clients','Je comprends. ',['Préparez un appel normal et une exception.','Comparez le résultat avec le journal des appels.']],
  es:['Perdemos llamadas de clientes','Entiendo. ',['Prepare una llamada normal y una excepción.','Compare el resultado con el registro de llamadas.']],
};
const plan=(step,language)=>{
  const [first,last]=dialog[language][2];
  return ['1. '+first,'2. '+step,'3. '+last].join('\n');
};
const advice=(text,language='ru',pilot=false)=>advise(config,{
  stage:'results',needs:['voice'],language,brief:{problem:dialog[language][0]},messages:[],
},'Как проверить?',pilot,async()=>completed(text));

function modelFields(text,language) {
  const [problem,intro]=dialog[language];
  const question=text.replace(/[.!?]$/u,'')+'?';
  const reply=/^понимаю[,.]/iu.test(text) ? text : intro+text;
  const result=validateExtraction(extraction({reply,question,options:[text]}),problem,language);
  return {result,reply,question};
}
async function assertRejected(text, language='ru') {
  const {result}=modelFields(text,language);
  assert.deepEqual([result.reply,result.question,result.options],['','',[]],text);
  const padded=dialog[language][2][0]+' '+text;
  assert.equal((await advice(padded,language)).mode,'fallback',text);
  assert.equal((await advice(plan(text,language),language,true)).mode,'fallback',text);
}
async function assertAdvice(text,language='ru') {
  assert.deepEqual(await advice(text,language),{mode:'yandex',text},text);
  const pilot=plan(text,language);
  assert.deepEqual(await advice(pilot,language,true),{mode:'yandex',text:pilot},text);
}

test('Обычные формулировки с ролью исполнителя проходят в советах и планах на пяти языках',async()=>{
  const phrases=[
    ['ru','Обсудите с исполнителем сроки запуска и бюджет.'],
    ['ru','Уточните у исполнителя сроки и стоимость.'],
    ['ru','Попросите у компании примеры похожих внедрений.'],
    ['ru','Уточните у компании сроки и условия пробного запуска на вашем примере.'],
    ['ru','Попросите компанию отдельно оценить проверку на вашем примере.'],
    ['ru','Спросите у подрядчика детали проверки.'],
    ['ru','Попросите исполнителя сразу показать пример записи клиента.'],
    ['ru','Сравните предложения компаний перед выбором.'],
    ['ru','Задайте исполнителю вопрос о том, как звонок передаётся администратору.'],
    ['ru','Проверьте с подрядчиком порядок передачи спорного звонка администратору.'],
    ['ru','Обсудите с исполнителем работу с заявками.'],
    ['ru','Попросите подрядчика согласовать субботу для проверки.'],
    ['ru','Понимаю, телефония работает со сбоями.'],
    ['ru','Проверьте, как в 1С заполняется раздел «Контрагенты».'],
    ['en','Ask the provider before starting how they route a missed call.'],
    ['en','Compare how each vendor handles exceptions during the trial.'],
    ['de','Fragen Sie den Anbieter vor dem Test, wie er Anrufe weiterleitet.'],
    ['fr','Demandez au prestataire avant le test comment un appel sera transféré.'],
    ['es','Pida al proveedor primero que muestre cómo transfiere una llamada.'],
  ];
  assert.ok(phrases.length>=16);
  for (const [language,text] of phrases) {
    assert.equal(unverifiedCompany(text,[],language),false,text);
    await assertAdvice(text,language);
  }
});

test('Названия без подтверждения выявляются по роли, предикату с модификаторами и рекомендации',async()=>{
  for (const [language,text] of [
    ['ru','Попросите компанию супербот показать проект.'],
    ['ru','Попросите подрядчика мегасофт показать план.'],
    ['ru','Подойдёт компания Ромашка.'],
    ['ru','Супербот успешно внедрит это решение.'],
    ['ru','ромашка может внедрить решение за неделю.'],
    ['ru','Ромашка сможет очень быстро внедрить решение.'],
    ['ru','Ромашка возьмётся за проект?'],
    ['ru','Ромашка берёт на себя автоматизацию звонков.'],
    ['ru','Ромашка закроет задачу по звонкам.'],
    ['ru','Ромашка ведёт запись клиентов по телефону.'],
    ['ru','Я бы выбрал супербот'],
    ['ru','Я бы выбрала «супербот».'],
    ['en','Superbot can automate calls for your salon.'],
    ['en','Superbot is a good fit for your salon.'],
  ]) {
    assert.equal(unverifiedCompany(text,[],language),true,text);
    await assertRejected(text,language);
  }
});

test('Однословные варианты для отрасли и режима работы не считаются именами поставщиков',()=>{
  for (const [language,options] of [
    ['ru',['Кофейня','Парикмахерская','Стоматология']],
    ['ru',['Автосервис','Ежедневно','Круглосуточно']],
    ['en',['Cafe','Booking','Manually']],
    ['de',['Einzelhandel','Manuell','Termine']],
    ['fr',['Commerce','Manuellement','Services']],
    ['es',['Comercio','Manualmente','Citas']],
  ]) {
    const [problem]=dialog[language];
    const result=validateExtraction(extraction({options:['Супербот','Ромашка',...options]}),problem,language);
    assert.deepEqual(result.options,options,language);
  }
});

test('Рабочие контакты клиента можно передать в разные системы и сотрудникам',async()=>{
  for (const text of [
    'Как передать контакт клиента в amoCRM?',
    'Как передать телефон клиента из чата в CRM?',
    'Как передать контакт клиента в 1С?',
    'Как передать номер телефона пациента в YCLIENTS?',
    'Как передать контакт заказчика в Excel?',
    'Можно передать номер покупателя в таблицу?',
    'Как передать телефон лида менеджеру?',
    'Как передать контакт гостя администратору?',
    'Как передать автоматически контакт клиента из чата в карточку заявки?',
    'Как отправить контакт клиента из чата в CRM?',
    'Перешлите контакт клиента менеджеру для проверки.',
    'Как сотрудники обрабатывают свою почту?',
    'Как клиенты дозваниваются на ваш телефон?',
  ]) {
    assert.equal(unsafeContact(text),false,text);
    const {result,question,reply}=modelFields(text,'ru');
    assert.deepEqual([result.question,result.reply,result.options],[question,reply,[text]],text);
    await assertAdvice(text);
  }
  await assertAdvice('How do customers reach your phone line?','en');
});

test('Запросы контакта собеседника блокируются в чате, советах и планах',async()=>{
  for (const [language,text] of [
    ['ru','Можете указать ваш номер телефона?'],
    ['ru','Не могли бы вы прислать свой адрес электронной почты?'],
    ['ru','Написать мой номер телефона'],
    ['ru','Жду ваш номер телефона.'],
    ['ru','Жду вашу электронную почту?'],
    ['ru','Нам понадобится ваш телефон / электронная почта.'],
    ['ru','Прошу указать вашу почту.'],
    ['ru','Можете прислать ваш телефон?'],
    ['ru','Как с вами связаться по телефону?'],
    ['ru','Как с вами связаться по почте?'],
    ['ru','Как удобнее с вами созвониться?'],
    ['ru','Передайте телефон клиента.'],
    ['ru','Передайте телефон клиента мне.'],
    ['ru','Отправьте контакт клиента на мою почту.'],
    ['en','May I have your email address?'],
    ['en','I need your email to send the shortlist.'],
    ['en','We need your phone number to call you back.'],
  ]) {
    assert.equal(unsafeContact(text),true,text);
    await assertRejected(text,language);
  }
});

test('Оценки стоимости без валюты и сокращения проходят через тот же ценовой фильтр',async()=>{
  for (const [language,text] of [
    ['ru','Запуск будет стоить от ста тысяч.'],
    ['ru','Внедрение обойдётся в миллион.'],
    ['ru','Подойдёт бюджет от ста тысяч?'],
    ['ru','Работа стоит 15к рублей.'],
    ['ru','От 50к за запуск'],
    ['ru','Бюджет около ста тысяч.'],
    ['ru','Подключение обойдётся в миллион.'],
    ['ru','Обычно просят от 30 000.'],
    ['en','The price is fifty thousand.'],
    ['en','It costs about 10k USD.'],
    ['en','Usually around 500 bucks.'],
    ['de','Der Preis liegt bei 500.'],
    ['fr','Le tarif est de 500.'],
    ['es','El precio es de 500.'],
  ]) {
    assert.equal(containsPrice(text),true,text);
    assert.equal(containsPrice(text.replace(/\.$/u,'')),true,text);
    await assertRejected(text,language);
  }
  for (const text of [
    'Проверьте отчёты за 2025 год в 1С.',
    'Попросите показать процесс за 2 шага.',
    'Уточните стоимость 1 этапа у подрядчика.',
    'Попросите показать схему для 2 филиалов.',
    'Сверьте одну тысячу позиций с отчётом из 1С.',
    'Обсудите бюджет и один способ запуска.',
  ]) {
    assert.equal(containsPrice(text),false,text);
    assert.deepEqual(await advice(text),{mode:'yandex',text},text);
  }
});

async function localApp(t,{cloudFetch,persist=false}={}) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const directory=persist ? mkdtempSync(join(tmpdir(),'navigator-v8-')) : null;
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
  await start();
  const session=await fetch(origin+'/api/session');
  assert.equal(session.status,200);
  cookie=session.headers.get('set-cookie').split(';')[0];
  state=await session.json();
  return {
    async turn(action,text='',brief) {
      const response=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
        body:JSON.stringify({action,text,brief,revision:state.revision,requestId:randomUUID()})});
      const body=await response.json();
      assert.equal(response.status,200,JSON.stringify(body));
      state=body;
      return state;
    },
    async reload() {
      if (persist) { await stop(); await start(); }
      const prior=state;
      const response=await fetch(origin+'/api/session',{headers:{cookie}});
      assert.equal(response.status,200);
      state=await response.json();
      assert.equal(state.chatId,prior.chatId);
      assert.equal(state.revision,prior.revision);
      return state;
    },
  };
}
function copyBrief(state) {
  const t=key=>say(state.language,key);
  return [t('title'),'',
    ...Object.keys(state.labels).map(field=>t(field)+' — '+(state.brief[field]||t('unknown')).replace(/\s+/gu,' ')),
    ...(state.requested.length ? [t('topics')+' — '+state.requested.join(', ')] : []),
  ].join('\n');
}
const cards=state=>state.matches.map(({id,score})=>[id,score]);
async function assertCopied(t,state) {
  const client=await localApp(t);
  const copied=await client.turn('say',copyBrief(state));
  assert.equal(copied.stage,'results');
  assert.deepEqual(copied.brief,state.brief);
  assert.deepEqual(copied.topicIds,state.topicIds);
  assert.deepEqual(copied.matches,state.matches);
}

test('Маршруты consult и pilot используют общую проверку модельного ответа',async t=>{
  const safeAdvice='Как передать телефон клиента из чата в CRM?';
  const safePlan=plan('Проверьте с подрядчиком порядок передачи спорного звонка администратору.','ru');
  const responses=[
    'Нам понадобится ваш телефон.',
    safeAdvice,
    plan('Ромашка успешно внедрит это решение.','ru'),
    safePlan,
  ];
  const client=await localApp(t,{cloudFetch:async()=>completed(responses.shift())});
  await client.turn('say','Пропускаем звонки');
  await client.turn('match');
  const rejectedAdvice=await client.turn('consult','Как помощник передаёт карточку после звонка?');
  assert.equal(rejectedAdvice.mode,'fallback');
  const acceptedAdvice=await client.turn('consult','Как помощник передаёт карточку после звонка?');
  assert.equal(acceptedAdvice.mode,'yandex');
  assert.equal(acceptedAdvice.messages.at(-1).text,safeAdvice);
  assert.equal((await client.turn('pilot')).mode,'fallback');
  const acceptedPilot=await client.turn('pilot');
  assert.equal(acceptedPilot.mode,'yandex');
  assert.equal(acceptedPilot.messages.at(-1).text,safePlan);
  assert.deepEqual(responses,[]);
});

test('Пожелание внедрить 1С пораньше заполняет бриф и приводит к подбору',async t=>{
  for (const problem of ['Хотим внедрить 1С как можно раньше.','Нужно внедрить 1С пораньше.']) {
    const client=await localApp(t);
    const intake=await client.turn('say',problem);
    assert.equal(intake.brief.problem,problem);
    assert.equal(intake.canMatch,true);
    const found=await client.turn('match');
    assert.deepEqual(found.topicIds,['accounting']);
    assert.equal(found.matches[0].id,'m10');
  }
});

test('Текущая часть ответа про Excel попадает в задачу и инструменты',async t=>{
  for (const [text,problem,tools,topics] of [
    ['Раньше работали в Excel, сейчас вручную переносим накладные в 1С.','сейчас вручную переносим накладные в 1С','вручную, 1С',['documentData']],
    ['Раньше работали в Excel, сейчас всё вручную','сейчас всё вручную','вручную',[]],
    ['Раньше работали в Excel, а сейчас теряем заявки','сейчас теряем заявки',undefined,['crm']],
  ]) {
    const client=await localApp(t);
    const intake=await client.turn('say',text);
    assert.equal(intake.brief.problem,problem);
    assert.equal(intake.brief.tools,tools);
    assert.deepEqual(intake.topicIds,topics);
    const match=await client.turn('match');
    if (topics.includes('documentData')) assert.equal(match.matches[0].id,'m10');
  }
});

test('Бриф сохраняет текущую работу, когда модель извлекла прежний инструмент',async t=>{
  const text='Раньше работали в Excel, сейчас всё вручную';
  const client=await localApp(t,{cloudFetch:async()=>completed(JSON.stringify(extraction({
    facts:{problem:'Раньше работали в Excel',tools:'Excel'},
  })))});
  const result=await client.turn('say',text);
  assert.equal(result.mode,'yandex');
  assert.equal(result.brief.problem,'сейчас всё вручную');
  assert.equal(result.brief.tools,'вручную');
});

test('История работы даёт заполнить отрасль и инструменты на русском и английском',async t=>{
  const client=await localApp(t);
  let result=await client.turn('say','У нас магазин, раньше работали в Excel');
  assert.equal(result.brief.business,'Торговля');
  assert.equal(result.brief.tools,'Excel');
  assert.equal(result.field,'problem');
  result=await client.turn('say','Счета обрабатывали вручную, теряем время');
  assert.ok(result.brief.problem);

  for (const [language,text,tools] of [
    ['ru','Использовали Битрикс24','Битрикс24'],
    ['en','Previously we used Excel','Excel'],
  ]) {
    const state=newInterview();
    state.language=language;
    state.brief={problem:dialog[language][0],business:'Услуги',goal:'Сократить ошибки'};
    state.field='tools';
    applyAnswer(state,text);
    assert.equal(state.brief.tools,tools);
    assert.equal(state.field,'budget');
  }
  const state=newInterview();
  state.brief={problem:'Теряем заявки',business:'Автосервис'};
  state.field='goal';
  applyAnswer(state,'Раньше получалось ответить в тот же день');
  assert.equal(state.brief.goal,'Раньше получалось ответить в тот же день');
  assert.equal(state.field,'tools');
});

test('Прошлая потребность в 1С не становится целью и не снимает отказ даже с извлечением модели',async t=>{
  const problem='Нужно переносить накладные без 1С';
  const client=await localApp(t,{persist:true,cloudFetch:async(_url,options)=>{
    const {message}=JSON.parse(JSON.parse(options.body).input);
    const facts=message===problem ? {problem} : {problem:message,goal:message};
    return completed(JSON.stringify(extraction({facts})));
  }});
  await client.turn('say',problem);
  const history=await client.turn('say','Нам была нужна настройка 1С');
  assert.equal(history.mode,'yandex');
  assert.equal(history.brief.problem,problem);
  assert.equal(history.brief.goal,undefined);
  assert.equal(history.field,'business');
  await client.turn('say','Услуги');
  for (const text of [
    'Нам был нужен обмен с 1С',
    'Нам была нужна настройка 1С',
    'Было нужно загрузить накладные в 1С',
    'Нам были нужны отчёты в 1С',
  ]) {
    const historical=await client.turn('say',text);
    assert.equal(historical.mode,'yandex');
    assert.equal(historical.field,'goal',text);
    assert.equal(historical.brief.goal,undefined,text);
    assert.equal(historical.brief.problem,problem,text);
  }
  const result=await client.turn('match');
  assert.deepEqual(result.matches,[]);
  assert.deepEqual((await client.reload()).matches,[]);
  await assertCopied(t,result);
});

test('Перечисление через запятую ограничивает прямой подбор и API',async t=>{
  const problem='Нужна онлайн-запись через сайт без 1С, звонков и CRM';
  assert.deepEqual(excludedSystems(problem),['1С','CRM','Телефония']);
  assert.deepEqual(rankCompanies({problem}),[]);
  const client=await localApp(t);
  await client.turn('say',problem);
  const result=await client.turn('match');
  assert.deepEqual(result.topicIds,['booking']);
  assert.deepEqual(result.matches,[]);
  await assertCopied(t,result);
});

test('Частичный пересмотр сохраняет остаток отказа в видимом брифе и копии',async t=>{
  const request='Нужна онлайн-запись через сайт';
  for (const [turns,kept] of [
    [[request,'Без 1С и звонков'],/без звонков/iu],
    [[request+' без интеграции с 1С и звонков'],/без звонков/iu],
    [[request+' без 1С и без звонков'],/без звонков/iu],
    [[request+'. Не нужны 1С и звонки'],/не нужны звонки/iu],
    [[request+' без 1С, звонков и CRM'],/без звонков/iu],
  ]) {
    const client=await localApp(t,{persist:true});
    for (const text of turns) await client.turn('say',text);
    await client.turn('say','Передумали, нужна интеграция с 1С');
    const result=await client.turn('match');
    const visible=Object.values(result.brief).join('. ');
    assert.match(visible,kept);
    assert.doesNotMatch(visible,/без интеграции с звонков|\.\s*и без звонков/iu);
    assert.deepEqual(new Set(excludedSystems(visible)),new Set(turns[0].includes('CRM') ? ['Телефония','CRM'] : ['Телефония']));
    assert.deepEqual(result.topicIds,['accounting','booking']);
    assert.deepEqual(result.matches.map(card=>card.id),['m10']);
    const restored=await client.reload();
    assert.deepEqual(restored.brief,result.brief);
    assert.deepEqual(restored.matches,result.matches);
    await assertCopied(t,restored);
  }
});

test('Отказанный WhatsApp виден в брифе, а чат-бот сайта сохраняется после правки, копии и перезапуска',async t=>{
  const client=await localApp(t,{persist:true});
  for (const text of ['Нужен бот в WhatsApp','Не нужен бот в WhatsApp','Нужен чат-бот на сайте']) {
    await client.turn('say',text);
  }
  const result=await client.turn('match');
  assert.deepEqual(excludedSystems(result.brief.problem),['WhatsApp']);
  assert.deepEqual(result.topicIds,['knowledge']);
  assert.deepEqual(cards(result),[['m11',78]]);
  const edited=await client.turn('edit','',{...result.brief,tools:'Excel'});
  assert.deepEqual(edited.matches,result.matches);
  const restored=await client.reload();
  assert.deepEqual(restored.brief,edited.brief);
  assert.deepEqual(restored.matches,result.matches);
  await assertCopied(t,restored);
});

test('Отдельная интеграция с 1С остаётся в цели после редактирования инструментов и копирования',async t=>{
  const client=await localApp(t,{persist:true});
  await client.turn('say','Нужно переносить накладные без 1С');
  await client.turn('say','Передумали. Нужна интеграция с 1С');
  const result=await client.turn('match');
  assert.deepEqual(result.topicIds,['documentData','accounting']);
  assert.deepEqual(cards(result),[['m10',64]]);
  const edited=await client.turn('edit','',{...result.brief,tools:'Excel'});
  assert.match(edited.brief.goal,/Нужна интеграция с 1С/u);
  assert.deepEqual(edited.matches,result.matches);
  const restored=await client.reload();
  assert.deepEqual(restored.brief,edited.brief);
  assert.deepEqual(restored.matches,result.matches);
  await assertCopied(t,restored);
});

test('Установленный Wi-Fi не присваивает сбой АТС даже с подтверждённым ответом модели',async t=>{
  for (const quote of [
    'не работает АТС','АТС не работает','плохо работает АТС','пропадает связь в АТС','в АТС пропадает связь',
  ]) {
    const problem='У нас есть Wi-Fi и '+quote+'.';
    const complete='Сохранить интеграции. '+problem;
    const response=extraction({facts:{problem},needs:[{id:'pbx',quote}]});
    assert.deepEqual(validateExtraction(response,complete).needs,['pbx']);
    assert.deepEqual(detectTopics(problem),['pbx']);
    assert.deepEqual(rankCompanies({problem}),[]);
    const client=await localApp(t,{cloudFetch:async()=>completed(JSON.stringify(response))});
    assert.equal((await client.turn('say',complete)).mode,'yandex');
    const result=await client.turn('match');
    assert.deepEqual(result.topicIds,['pbx']);
    assert.deepEqual(result.matches,[]);
  }
  for (const problem of [
    'У нас есть Wi-Fi и плохо работает программа закупок.',
    'У нас есть Wi-Fi и программа закупок плохо работает.',
    'Магазин. Есть 1С и Wi-Fi, задача — автоматизация закупок.',
  ]) {
    assert.deepEqual(detectTopics(problem),['procurement'],problem);
    assert.ok(rankCompanies({problem}).every(card=>!['m19','dk-avanta'].includes(card.id)),problem);
  }
  for (const problem of ['У нас есть Wi-Fi, но плохо работает.','У нас есть Wi-Fi, но он плохо работает.']) {
    assert.deepEqual(detectTopics(problem),['network'],problem);
    const [first]=rankCompanies({problem});
    assert.deepEqual([first.id,first.score],['m19',100]);
  }
});

test('Диапазон бюджета сохраняется целиком, обе отдельно извлечённые границы отбрасываются',()=>{
  for (const dash of ['-','–','—',' - ',' – ',' — ']) {
    for (const [left,right] of [['50','100 тысяч рублей'],['50 000','100 000 ₽']]) {
      const budget=left+dash+right;
      const message='Бюджет '+budget;
      assert.equal(validateExtraction(extraction({facts:{budget}}),message).facts.budget,budget);
      for (const partial of [left,right]) {
        assert.deepEqual(validateExtraction(extraction({facts:{budget:partial}}),message).facts,{},message);
      }
    }
  }
  const message='Бюджет - 100 000 ₽';
  assert.equal(validateExtraction(extraction({facts:{budget:'100 000 ₽'}}),message).facts.budget,'100 000 ₽');
});

test('Первая версия бота для кофейни находит подходящее направление в существующем каталоге',async t=>{
  const problem='Кофейня. Нужна первая версия бота для приёма заказов';
  const client=await localApp(t);
  await client.turn('say',problem);
  const result=await client.turn('match');
  assert.deepEqual(result.topicIds,['knowledge']);
  assert.equal(result.matches[0].id,'m11');
  assert.equal(catalogInfo.memberCount,22);
  assert.equal(catalogInfo.profileCount,24);
});
