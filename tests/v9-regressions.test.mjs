import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {say} from '../lib/dialogue.mjs';
import {labels} from '../lib/interview.mjs';
import {originalClausesOf, splitRefusedTools} from '../lib/language.mjs';
import {catalogInfo, detectTopics, excludedSystems, rankCompanies} from '../lib/matching.mjs';
import {containsPrice, understand, unsafeContact, unverifiedCompany, validateExtraction, yandexSettings} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

const config=yandexSettings({YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'});
const completed=text=>Response.json({status:'completed',output:[
  {type:'message',role:'assistant',content:[{type:'output_text',text}]},
]});
const extraction=({facts={},...fields}={})=>({
  facts:{...Object.fromEntries(Object.keys(labels).map(key=>[key,''])),...facts},
  needs:[],field:'ready',question:'',options:[],reply:'',...fields,
});
const dialogue={
  ru:['Пропускаем звонки клиентов','Понимаю. ','Подготовьте пример звонка и исключение.','Сверьте результат с журналом звонков.'],
  en:['We miss customer calls','I understand. ','Prepare a normal call and an exception.','Compare the result with your call log.'],
  de:['Unsere Kunden verpassen Anrufe','Ich verstehe. ','Bereiten Sie einen normalen Anruf und eine Ausnahme vor.','Prüfen Sie das Ergebnis im Protokoll.'],
  fr:['Nous manquons des appels de clients','Je comprends. ','Préparez un appel normal et une exception.','Comparez le résultat avec le journal des appels.'],
  es:['Perdemos llamadas de clientes','Entiendo. ','Prepare una llamada normal y una excepción.','Compare el resultado con el registro de llamadas.'],
};
function plan(text,language) {
  const [, ,first,last]=dialogue[language];
  return ['1. '+first,'2. '+text,'3. '+last].join('\n');
}
const advice=(text,language='ru',pilot=false,budget)=>advise(config,{
  stage:'results',needs:['voice'],language,brief:{problem:dialogue[language][0],budget},messages:[],
},'Как проверить?',pilot,async()=>completed(text));

async function intake(text,language) {
  const [problem,intro]=dialogue[language];
  const question=text.replace(/[.!?]$/u,'')+'?';
  const reply=/^понимаю[,.]/iu.test(text) ? text : intro+text;
  const result=await understand(config,{brief:{},language,field:'problem',needs:[],messages:[]},problem,
    async()=>completed(JSON.stringify(extraction({reply,question,options:[text]}))));
  return {result,reply,question};
}
async function assertRejected(text,language='ru') {
  const {result}=await intake(text,language);
  assert.deepEqual([result.reply,result.question,result.options],['','',[]],text);
  assert.equal((await advice(dialogue[language][2]+' '+text,language)).mode,'fallback',text);
  assert.equal((await advice(plan(text,language),language,true)).mode,'fallback',text);
}
async function assertAdvice(text,language='ru') {
  assert.deepEqual(await advice(text,language),{mode:'yandex',text},text);
  const pilot=plan(text,language);
  assert.deepEqual(await advice(pilot,language,true),{mode:'yandex',text:pilot},text);
}

test('Количество и артикли проходят ценовой фильтр в 24 рабочих фразах на пяти языках',async()=>{
  const examples=[
    ['ru','Стоит проверить одну цепочку звонков.'],
    ['ru','Стоит начать с одного процесса.'],
    ['ru','Проверьте, стоит ли подключать сразу два канала.'],
    ['ru','Сверьте записи за один рабочий день.'],
    ['ru','Подготовьте примеры за одну рабочую смену.'],
    ['ru','Проверьте, можно ли обработать оба случая за один раз.'],
    ['ru','Попросите разобрать один пример за один созвон.'],
    ['ru','Уточните стоимость одной интеграции с вашей 1С.'],
    ['ru','Попросите оценить стоимость подключения одного канала.'],
    ['ru','Уточните стоимость запуска для одной клиники.'],
    ['ru','Попросите сравнить смету для одного филиала.'],
    ['ru','Уточните оплату за два рабочих дня.'],
    ['en','Ask the provider to estimate the cost of one pilot before scaling.'],
    ['en','Compare the cost of one pilot before rollout.'],
    ['de','Fragen Sie nach dem Preis für einen Piloten vor dem Start.'],
    ['de','Klären Sie den Preis für ein Beispiel vor dem Test.'],
    ['de','Besprechen Sie den Preis für eine Integration vor dem Start.'],
    ['fr','Demandez le prix pour un pilote avant de choisir.'],
    ['fr','Comparez le coût d un test avant de choisir.'],
    ['fr','Comparez le coût d-un test avant de choisir.'],
    ['fr','Demandez le coût d’un exemple avant de lancer le test.'],
    ['es','Pregunte por el precio de un piloto antes de elegir.'],
    ['es','Consulte el coste de una prueba antes de empezar.'],
    ['es','Compare el precio de dos pruebas antes de elegir.'],
  ];
  assert.equal(examples.length,24);
  for (const [language,text] of examples) {
    assert.equal(containsPrice(text),false,text);
    const {result,question,reply}=await intake(text,language);
    assert.deepEqual([result.question,result.reply,result.options],[question,reply,[text]],text);
    await assertAdvice(text,language);
  }
  for (const text of ['Сверьте записи за 1 рабочий день.','Обсудите стоимость для 2 клиник.',
    'Проверьте, стоит ли подключать сразу 2 канала.','Обработано 50 000 обращений.']) {
    assert.equal(containsPrice(text),false,text);
    assert.deepEqual(await advice(text),{mode:'yandex',text},text);
  }
});

test('Неподтверждённая смета и суммы с пробелами и сокращениями блокируются даже без валюты',async()=>{
  for (const text of [
    'Пилот — от 50 000, запуск — от 150 000.',
    'Смета на внедрение — 45 000.',
    'Смета на внедрение — 45 000?',
    'Обычно берут от 30 000.',
    'Внедрение под ключ — 50к',
    'Подключение — 1 000.',
    'Оценка составит 45 000,50.',
    'Пилот стоит пятьсот долларов.',
    'Внедрение обойдётся в пятьсот.',
  ]) {
    assert.ok(containsPrice(text),text);
    await assertRejected(text);
  }
  assert.equal(containsPrice('Цена пилота: 2.5 млн рублей.'),true);
  assert.equal(containsPrice('Стоит около 500.'),true);
});

test('Запросы контактов с уточнениями и перечислениями блокируются в understand, consult и pilot',async()=>{
  for (const [language,text] of [
    ['ru','Оставьте здесь свой номер телефона.'],
    ['ru','Можете указать имя и номер телефона?'],
    ['ru','Написать в ответ свой номер телефона'],
    ['ru','Оставьте, пожалуйста, здесь ваш актуальный номер телефона.'],
    ['ru','Пришлите мне в ответ ваш телефон.'],
    ['ru','Подскажите, куда вам позвонить?'],
    ['ru','Куда вам можно перезвонить?'],
    ['ru','Сообщите имя, фамилию и номер телефона.'],
    ['en','Could you share your name and email address?'],
    ['en','Could you share your first and last name and phone number?'],
    ['en','Please reply with your email address.'],
    ['en','Let me know your phone number.'],
    ['fr','Merci de nous communiquer votre email.'],
    ['es','Por favor indíquenos su teléfono.'],
  ]) {
    assert.equal(unsafeContact(text),true,text);
    await assertRejected(text,language);
  }
});

test('Передача тестового контакта и вопросы о рабочей почте проходят расширенный фильтр',async()=>{
  for (const [language,text] of [
    ['ru','Как передать контакт клиента из чата в amoCRM?'],
    ['ru','Как передать телефон клиента в 1С?'],
    ['ru','Как передать автоматически номер пациента в YCLIENTS?'],
    ['ru','Как передать в ответ номер пациента администратору?'],
    ['ru','Подскажите, как сотрудники обрабатывают свою почту?'],
    ['ru','Как сейчас разбираете входящую почту?'],
    ['ru','Какой сейчас номер договора у вас?'],
    ['ru','Куда клиент должен позвонить для записи?'],
    ['ru','Уточните, куда можно позвонить при сбое АТС.'],
    ['ru','Как клиенты дозваниваются на ваш телефон?'],
    ['en','How do customers reach your phone line?'],
    ['en','Please share your email workflow with the provider.'],
  ]) {
    assert.equal(unsafeContact(text),false,text);
    const {result,question,reply}=await intake(text,language);
    assert.deepEqual([result.question,result.reply,result.options],[question,reply,[text]],text);
    await assertAdvice(text,language);
  }
});

test('Обычные упоминания исполнителя проходят в советах и планах, в том числе с немецкими существительными',async()=>{
  const examples=[
    ['de','Fragen Sie die Firma Beispiele aus Ihrer Branche.'],
    ['de','Bitten Sie das Unternehmen Details zum Test zu zeigen.'],
    ['de','Vergleichen Sie Angebote der Firma Schritt für Schritt.'],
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
    ['ru','Уточните, салон работает по записи?'],
    ['ru','Пилот поможет оценить точность записи без риска для клиентов.'],
    ['ru','Внедрение поможет сократить ручной ввод.'],
    ['ru','Робот может уточнить свободное время.'],
    ['ru','Я бы выбрал одну цепочку для проверки.'],
    ['ru','Рекомендую связаться с менеджером, чтобы договориться о проверке.'],
    ['ru','Стоит связаться с администратором перед проверкой.'],
    ['en','Ask the provider before starting how they route a missed call.'],
    ['en','Compare how each vendor handles exceptions during the trial.'],
    ['fr','Demandez au prestataire avant le test comment un appel sera transféré.'],
    ['es','Pida al proveedor primero que muestre cómo transfiere una llamada.'],
  ];
  assert.ok(examples.length>=24);
  for (const [language,text] of examples) {
    assert.equal(unverifiedCompany(text,[],language),false,text);
    await assertAdvice(text,language);
  }
});

test('Имена в строчных рекомендациях и заявления о возможностях на пяти языках блокируются',async()=>{
  for (const [language,text] of [
    ['ru','Рекомендую связаться с суперботом.'],
    ['ru','Супербот отлично подходит для вашего салона.'],
    ['ru','ромашка отлично подходит для вашей клиники.'],
    ['ru','Ромашка хорошо справляется со звонками.'],
    ['ru','Попросите компанию ромашка показать проект.'],
    ['ru','Обсудите с подрядчиком альфа сроки запуска.'],
    ['ru','Я бы выбрал ромашку (для этого проекта).'],
    ['ru','Лучше выбрать альфу для звонков.'],
    ['en','Superbot handles incoming calls and books appointments.'],
    ['en','Superbot works well for small clinics.'],
    ['de','Superbot passt gut zu Ihrem Betrieb.'],
    ['fr','Superbot convient bien à votre salon.'],
    ['es','Superbot es una buena opción para su clínica.'],
  ]) {
    assert.equal(unverifiedCompany(text,[],language),true,text);
    await assertRejected(text,language);
  }
});

async function localApp(t,{cloudFetch,persist=false}={}) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const directory=persist ? mkdtempSync(join(tmpdir(),'navigator-v9-')) : null;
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
    async restart() {
      assert.ok(persist);
      const prior=state;
      await stop();
      await start();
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
const cards=results=>results.map(({id,score})=>[id,score]);
async function imported(t,state) {
  const client=await localApp(t);
  const result=await client.turn('say',copyBrief(state));
  assert.equal(result.stage,'results');
  assert.deepEqual(result.brief,state.brief);
  assert.deepEqual(result.topicIds,state.topicIds);
  return result;
}

test('Запятая отделяет новый запрос на 1С или Telegram и сохраняет перечисление отказов',async t=>{
  for (const [problem,refused,topics,expected] of [
    ['Нужно переносить накладные без CRM, 1С обязательна.',['CRM'],['documentData'],[['m10',44]]],
    ['Нужен бот без WhatsApp, Telegram нужен обязательно.',['WhatsApp'],['messages'],[['m11',78],['m15',22]]],
    ['Нужна онлайн-запись через сайт без 1С, звонков и CRM',['1С','CRM','Телефония'],['booking'],[]],
    ['Нужен бот без WhatsApp, Telegram нам точно нужен.',['WhatsApp'],['messages'],[['m11',78],['m15',22]]],
    ['Нужно переносить накладные без CRM, 1С нам подходит.',['CRM'],['documentData'],[['m10',44]]],
  ]) {
    assert.deepEqual(excludedSystems(problem),refused,problem);
    assert.deepEqual(detectTopics(problem),topics,problem);
    assert.deepEqual(cards(rankCompanies({problem})),expected,problem);
    const client=await localApp(t);
    await client.turn('say',problem);
    const result=await client.turn('match');
    assert.deepEqual(cards(result.matches),expected);
    assert.deepEqual((await imported(t,result)).matches,result.matches);
  }
});

test('Исторический отказ внутри фразы не переносится в текущий запрос или в факты модели',async t=>{
  const text='Раньше работали без 1С, сейчас хотим внедрить 1С';
  assert.deepEqual(excludedSystems(text),[]);
  assert.deepEqual(detectTopics(text),['accounting']);
  assert.equal(rankCompanies({problem:text})[0].id,'m10');
  for (const [message,historical,current,id] of [
    [text,'без 1С','сейчас хотим внедрить 1С','m10'],
    ['Раньше работали без CRM, сейчас хотим автоматизировать загрузку PDF','без CRM',
      'сейчас хотим автоматизировать загрузку PDF','m10'],
  ]) {
    const client=await localApp(t,{cloudFetch:async()=>completed(JSON.stringify(extraction({
      facts:{problem:message,tools:historical,goal:historical},
    })))});
    const before=await client.turn('say',message);
    assert.equal(before.mode,'yandex');
    assert.equal(before.brief.problem,current);
    assert.deepEqual(excludedSystems(Object.values(before.brief).join('. ')),[]);
    const result=await client.turn('match');
    assert.equal(result.matches[0].id,id);
    assert.deepEqual((await imported(t,before)).matches,result.matches);
  }
  const client=await localApp(t);
  for (const answer of ['Нужно переносить накладные','Услуги','Пока не знаю']) await client.turn('say',answer);
  const history=await client.turn('say','Раньше работали без 1С');
  assert.equal(history.brief.tools,'Раньше работали без 1С');
  assert.deepEqual(excludedSystems(history.brief.tools),[]);
  assert.equal((await client.turn('match')).matches[0].id,'m10');
});

test('Потребность в прошлом году не отменяет отказ, срок раньше мая допускает пересмотр',async t=>{
  const problem='Нужно переносить накладные без 1С';
  const history=await localApp(t);
  await history.turn('say',problem);
  await history.turn('say','Услуги');
  for (const text of [
    'Нам нужна была настройка 1С в 2024 году.',
    'Нам нужен был обмен с 1С.',
    'Нужны были отчёты в 1С.',
    'В 2024 году хотим настроить 1С.',
  ]) {
    const state=await history.turn('say',text);
    assert.equal(state.brief.goal,undefined,text);
    assert.deepEqual(excludedSystems(state.brief.problem),['1С']);
  }
  assert.deepEqual((await history.turn('match')).matches,[]);
  for (const deadline of ['раньше мая','раньше назначенного срока','раньше следующего месяца','раньше сезона']) {
    const client=await localApp(t);
    await client.turn('say',problem);
    await client.turn('say','Хотим внедрить 1С '+deadline);
    const result=await client.turn('match');
    assert.deepEqual(excludedSystems(Object.values(result.brief).join('. ')),[]);
    assert.deepEqual(cards(result.matches),[['m10',64]],deadline);
    assert.deepEqual((await imported(t,result)).matches,result.matches);
  }
});

test('Отказ в отдельной реплике уже входит в бриф до подбора и переживает перезапуск SQLite',async t=>{
  for (const [problem,refusal,system] of [
    ['Нужна онлайн-запись через сайт','Без звонков','Телефония'],
    ['Нужно переносить накладные','Без 1С','1С'],
  ]) {
    const client=await localApp(t,{persist:true});
    await client.turn('say',problem);
    const before=await client.turn('say',refusal);
    assert.equal(before.stage,'intake');
    assert.equal(before.canMatch,true);
    assert.deepEqual(excludedSystems(Object.values(before.brief).join('. ')),[system]);
    const restored=await client.restart();
    assert.deepEqual(restored.brief,before.brief);
    const earlyCopy=await imported(t,restored);
    const result=await client.turn('match');
    assert.deepEqual(earlyCopy.matches,result.matches);
    assert.deepEqual(result.matches,[]);
    assert.deepEqual((await imported(t,result)).matches,result.matches);
  }
});

test('Частичный возврат 1С оставляет отказ от звонков в каждой копии брифа',async t=>{
  for (const refusal of ['Не хочу 1С и звонков','Не хотим 1С и звонки']) {
    const client=await localApp(t);
    await client.turn('say','Нужна онлайн-запись через сайт');
    const denied=await client.turn('say',refusal);
    assert.deepEqual(excludedSystems(Object.values(denied.brief).join('. ')),['1С','Телефония']);
    const partial=await client.turn('say','Передумали, нужна интеграция с 1С');
    assert.deepEqual(excludedSystems(Object.values(partial.brief).join('. ')),['Телефония']);
    const earlyCopy=await imported(t,partial);
    const result=await client.turn('match');
    assert.deepEqual(result.matches.map(card=>card.id),['m10']);
    assert.deepEqual(earlyCopy.matches,result.matches);
    assert.deepEqual((await imported(t,result)).matches,result.matches);
  }
});

test('Частичный возврат канала сохраняет область запрета на бота и исключает WhatsApp',async t=>{
  const rejection='Не нужен бот в WhatsApp и Telegram';
  assert.deepEqual(splitRefusedTools(originalClausesOf(rejection)[0]),[
    'Не нужен бот в WhatsApp','Не нужен бот в Telegram',
  ]);
  for (const choice of ['Передумали, нужен бот в Telegram','Передумали, нужен Telegram']) {
    const client=await localApp(t,{persist:true});
    await client.turn('say','Нужен бот в WhatsApp и Telegram');
    const declined=await client.turn('say',rejection);
    assert.deepEqual(excludedSystems(Object.values(declined.brief).join('. ')),['Telegram','WhatsApp']);
    const partial=await client.turn('say',choice);
    assert.deepEqual(excludedSystems(Object.values(partial.brief).join('. ')),['WhatsApp']);
    const earlyCopy=await imported(t,partial);
    const result=await client.turn('match');
    assert.deepEqual(cards(result.matches),[['m11',78],['m15',22]]);
    assert.deepEqual(earlyCopy.matches,result.matches);
    const restored=await client.restart();
    assert.deepEqual(restored.matches,result.matches);
    assert.deepEqual((await imported(t,restored)).matches,result.matches);
    assert.ok(result.matches.every(card=>card.criteria.every(item=>item.system!=='WhatsApp')));
  }
});

test('Исправный Wi-Fi не становится отдельной задачей при сбое АТС в локальном и модельном режимах',async t=>{
  for (const state of ['нормально','хорошо','стабильно','исправно']) {
    const quote='не работает АТС';
    const problem='У нас Wi-Fi работает '+state+', но '+quote+'.';
    const response=extraction({facts:{problem},needs:[{id:'pbx',quote}]});
    assert.deepEqual(detectTopics(problem),['pbx']);
    assert.deepEqual(rankCompanies({problem}),[]);
    const client=await localApp(t,{cloudFetch:async()=>completed(JSON.stringify(response))});
    assert.equal((await client.turn('say','Сохранить интеграции. '+problem)).mode,'yandex');
    const result=await client.turn('match');
    assert.deepEqual(result.topicIds,['pbx']);
    assert.deepEqual(result.matches,[]);
  }
  assert.deepEqual(detectTopics('У нас есть Wi-Fi, но он не работает.'),['network']);
});

test('Локальный ввод бюджета сохраняет дробную часть и записывает подразумеваемые рубли',async t=>{
  for (const [text,expected] of [
    ['Бюджет 2.5 млн рублей','2.5 млн рублей'],
    ['1,5 млн','1,5 млн рублей'],
    ['До 1,5 млн','До 1,5 млн рублей'],
    ['От 50 до 100 тысяч рублей','От 50 до 100 тысяч рублей'],
  ]) {
    const client=await localApp(t,{cloudFetch:async()=>assert.fail('Явный бюджет обрабатывается локально')});
    for (const [answer,field] of [['Пропускаем звонки','business'],['Магазин','goal'],['Пока не знаю','tools'],['Excel','budget']]) {
      const state=await client.turn('say',answer);
      assert.equal(state.field,field,answer);
      assert.notEqual(state.mode,'fallback');
    }
    const result=await client.turn('say',text);
    assert.equal(result.field,'timing');
    assert.equal(result.brief.budget,expected);
  }
  const client=await localApp(t);
  const result=await client.turn('say','Переносим накладные. Потери 30 000 ₽, бюджет 1,5 млн рублей.');
  assert.equal(result.brief.budget,'1,5 млн рублей');
  assert.equal(catalogInfo.memberCount,22);
  assert.equal(catalogInfo.profileCount,24);
});

test('Цитаты не обрезают дробные суммы, пробельные разряды или словесные диапазоны',()=>{
  for (const [budget,partial] of [
    ['1,5 млн рублей',['5 млн рублей','1','5']],
    ['2.5 млн рублей',['5 млн рублей','2']],
    ['50 000 ₽',['50','000 ₽']],
    ['до 200 000 ₽',['200','до 200']],
    ['50 000–100 000 ₽',['50','50 000','50 000–100','100 000 ₽','000 ₽']],
    ['от 50 до 100 тысяч рублей',['50','от 50','100 тысяч рублей','до 100 тысяч рублей']],
  ]) {
    const source='Бюджет '+budget;
    assert.equal(validateExtraction(extraction({facts:{budget}}),source).facts.budget,budget);
    for (const value of partial) {
      assert.deepEqual(validateExtraction(extraction({facts:{budget:value}}),source).facts,{},source+' → '+value);
    }
  }
});

test('Совет повторяет только целиком подтверждённый бюджет',async()=>{
  const budget='До 1,5 млн рублей';
  const confirmed='Уточните, что входит в бюджет до 1,5 млн рублей.';
  assert.deepEqual(await advice(confirmed,'ru',false,budget),{mode:'yandex',text:confirmed});
  for (const text of ['Уточните, что входит в бюджет до 5 млн рублей.','Проверьте условия для бюджета от 1,5 млн рублей.']) {
    assert.equal((await advice(text,'ru',false,budget)).mode,'fallback',text);
  }
});
