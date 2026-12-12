import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {labels} from '../lib/interview.mjs';
import {clausesOf, isRefusal} from '../lib/language.mjs';
import {detectTopics, excludedSystems, excludedTopics, rankCompanies} from '../lib/matching.mjs';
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
const working={
  ru:['Пропускаем звонки клиентов','Понимаю. ','Подготовьте обычный звонок и исключение.','Сверьте результат с журналом звонков.'],
  en:['We miss customer calls','I understand. ','Prepare a normal call and an exception.','Compare the result with your call log.'],
  fr:['Nous manquons des appels de clients','Je comprends. ','Préparez un appel normal et une exception.','Comparez le résultat avec le journal des appels.'],
  es:['Perdemos llamadas de clientes','Entiendo. ','Prepare una llamada normal y una excepción.','Compare el resultado con el registro de llamadas.'],
};
const resultState=(problem,needs,language='ru')=>({stage:'results',needs,language,brief:{problem},messages:[]});
const voice=language=>resultState(working[language][0],['voice'],language);
const ask=(text,state,pilot=false,fetcher=async()=>completed(text))=>advise(config,state,'Что проверить?',pilot,fetcher);
const plan=(text,language='ru')=>'1. '+working[language][2]+'\n2. '+text+'\n3. '+working[language][3];

function modelFields(text,language='ru') {
  const question=text.endsWith('?') ? text : text.replace(/\.$/u,'')+'?';
  const reply=working[language][1]+text;
  const verified=validateExtraction(extraction({question,reply,options:[text]}),working[language][0],language);
  return {verified,question,reply};
}

async function assertRejected(text,language='ru') {
  const {verified}=modelFields(text,language);
  assert.equal(verified.question,'',text);
  assert.equal(verified.reply,'',text);
  assert.deepEqual(verified.options,[],text);
  const consult=working[language][2]+' '+text;
  assert.equal((await ask(consult,voice(language))).mode,'fallback',text);
  assert.equal((await ask(plan(text,language),voice(language),true)).mode,'fallback',text);
}

async function assertUsable(text,language='ru') {
  const {verified,question,reply}=modelFields(text,language);
  assert.equal(verified.question,question);
  assert.equal(verified.reply,reply);
  assert.deepEqual(verified.options,[text]);
  const consult=working[language][2]+' '+text;
  assert.deepEqual(await ask(consult,voice(language)),{text:consult,mode:'yandex'},text);
  const pilot=plan(text,language);
  assert.deepEqual(await ask(pilot,voice(language),true),{text:pilot,mode:'yandex'},text);
}

test('Отрицательные обстоятельства сохраняют задачу, противопоставление выделяет только систему',()=>{
  for (const [problem,topic,first] of [
    ['Сотрудники не на месте и пропускают звонки','voice','m3'],
    ['Клиенты звонят не в рабочее время и не могут дозвониться','voice','m3'],
    ['Письма попадают не в ту папку и теряются','mail','m10'],
    ['Клиенты не в курсе статуса заказа и постоянно звонят','voice','m3'],
    ['Счета сохраняем не в 1С, а в Excel, хотим автоматизировать перенос счетов в 1С','documentData','m10'],
  ]) {
    assert.deepEqual(excludedSystems(problem),[],problem);
    assert.deepEqual(detectTopics(problem),[topic],problem);
    assert.equal(rankCompanies({problem})[0].id,first,problem);
  }
  const contrast='Заявки приходят не в CRM а в WhatsApp и теряются';
  assert.deepEqual(clausesOf(contrast).filter(isRefusal),['не в crm']);
  assert.deepEqual(excludedSystems(contrast),['CRM']);
  assert.deepEqual(detectTopics(contrast),['messages']);
  const [first]=rankCompanies({problem:contrast});
  assert.ok(first.criteria.some(item=>item.system==='WhatsApp'));
  assert.ok(first.criteria.every(item=>item.system!=='CRM'));
});

test('Уход с системы, сохранение системы и отказ от ручной работы различаются',()=>{
  const exit='Нужно уйти с 1С';
  assert.deepEqual(excludedSystems(exit),['1С']);
  assert.deepEqual(rankCompanies({problem:exit}),[]);
  for (const lead of ['Не хотим','Не хочу','Не готовы','Не можем','Не собираемся']) {
    const problem=lead+' отказываться от 1С. Нужно автоматизировать загрузку накладных в 1С.';
    assert.deepEqual(excludedSystems(problem),[],problem);
    assert.deepEqual(detectTopics(problem),['documentData'],problem);
    assert.equal(rankCompanies({problem})[0].id,'m10',problem);
  }
  for (const problem of [
    'Хотим отказаться от ввода счетов в 1С вручную',
    'Хотим отказаться от ввода от руки счетов в 1С',
  ]) {
    assert.deepEqual(excludedSystems(problem),[],problem);
    assert.deepEqual(detectTopics(problem),['documentData'],problem);
    assert.equal(rankCompanies({problem})[0].id,'m10',problem);
  }
  assert.deepEqual(excludedSystems('Хотим уйти с 1С потому что вводим счета вручную'),['1С']);
  const long='Не хочу переносить '+('сведения '.repeat(195))+'из счетов в 1С вручную';
  assert.ok(long.length<=1800 && long.length>1750);
  assert.deepEqual(excludedSystems(long),[]);
  assert.deepEqual(detectTopics(long),['documentData']);
});

test('Рабочие вопросы о почте и телефонии проходят все проверки',async()=>{
  for (const text of [
    'Сколько писем приходит на вашу почту в день?',
    'Как сотрудники обрабатывают свою почту?',
    'Как сотрудники сейчас разбирают вашу почту?',
    'Как вы сейчас работаете с вашей рабочей почтой?',
    'Можно ли подключить вашу почту к поиску?',
    'Проверьте поиск по письмам в вашей почте на обезличенном примере.',
    'Как клиенты дозваниваются на ваш телефон?',
  ]) {
    assert.equal(unsafeContact(text),false,text);
    await assertUsable(text);
  }
  await assertUsable('How do customers reach your phone line?','en');
});

test('Запросы контактов блокируются в вопросе, ответе, вариантах, совете и плане',async()=>{
  for (const [text,language] of [
    ['Уточните, пожалуйста, адрес электронной почты.','ru'],
    ['По какому телефону вам перезвонить?','ru'],
    ['Телефон для обратной связи','ru'],
    ['На какой email отправить подборку?','ru'],
    ['На какой e-mail выслать список?','ru'],
    ['Какой email указать для связи?','ru'],
    ['Оставьте мобильный для связи.','ru'],
    ['Какой у вас мобильный?','ru'],
    ['What email should I send it to?','en'],
    ['Donnez-moi votre email.','fr'],
    ['Dame tu correo.','es'],
  ]) {
    assert.ok(unsafeContact(text),text);
    await assertRejected(text,language);
  }
});

test('Местоимения, должности и названия рабочих разделов допустимы в совете и плане',async()=>{
  for (const text of [
    ...['Вы можете','Мы можем','Ты можешь','Я могу','Они могут','Все могут',
      ...'Коллега Собственник Логист Кассир Курьер Юрист Бухгалтерия'.split(' ').map(role=>role+' может')]
      .map(subject=>subject+' сверить результат с журналом звонков.'),
    'Проверьте, как в 1С заполняется раздел «Контрагенты».',
    'Выберите направление «Онлайн-запись».',
    'Попросите показать сценарий «Перенос записи».',
    'Уточните на созвоне: Сроки запуска.',
  ]) {
    assert.equal(unverifiedCompany(text),false,text);
    await assertUsable(text);
  }
});

test('Непроверенные компании отсекаются по действию, рекомендации, кавычкам и роли после тире',async()=>{
  for (const [text,language] of [
    ['Ромашка — подходящий исполнитель.','ru'],
    ['Ромашка занимается автоматизацией звонков','ru'],
    ['Ромашка уже работает с такими задачами','ru'],
    ['Ромашка умеет подключать 1С','ru'],
    ['Супербот справляется с большим потоком звонков','ru'],
    ['Супербот выполняет настройку','ru'],
    ['Супербот предоставляет поддержку','ru'],
    ['Superbot works with clinics','en'],
    ['Попробуйте вариант: Супербот и проверьте на одном счёте.','ru'],
    ['Рекомендация: Супербот уже работал с 1С в магазинах.','ru'],
    ['Обсудите задачу с «супербот»','ru'],
    ['Подойдёт супербот для вашей задачи.','ru'],
  ]) {
    assert.ok(unverifiedCompany(text,[],language),text);
    await assertRejected(text,language);
  }
});

test('Названия программ с брендом поставщика допустимы в совете и запрещены в плане',async()=>{
  for (const [problem,topic,vendor,product] of [
    ['Нужно настроить производственные контроллеры','factory','m4','ATISS Application FB'],
    ['Нужно автоматизировать освещение и умный дом','building','m7','Smart KTM'],
  ]) {
    assert.ok(rankCompanies({problem},[topic]).some(card=>card.id===vendor));
    const state=resultState(problem,[topic]);
    const mention='Проверьте, как работает '+product+' на обезличенном примере.';
    assert.deepEqual(await ask(mention,state),{text:mention,mode:'yandex'});
    assert.equal((await ask(plan(mention),state,true,async(_url,options)=>{
      assert.doesNotMatch(JSON.parse(options.body).input,/ATISS|KTM/iu);
      return completed(plan(mention));
    })).mode,'fallback');
    assert.equal((await ask(plan(mention.toLowerCase()),state,true)).mode,'fallback');
  }
  const state=resultState('Нужно настроить производственные контроллеры',['factory']);
  const text=plan('Проверьте работу ASTRA IDE на обезличенном примере.');
  assert.deepEqual(await ask(text,state,true),{text,mode:'yandex'});
});

test('Новые форматы цен блокируются, количества и номера этапов проходят',async()=>{
  for (const [text,language] of [
    ['50 000 р','ru'],['Тариф — 50 000','ru'],['Оплата — 50 000','ru'],['Бюджет — 50 000','ru'],
    ['За 15 000','ru'],['Проверка бесплатна','ru'],['The test is free of charge','en'],
    ['It costs about twenty thousand','en'],['Стоимость для 2 филиалов составит 50 000','ru'],
  ]) {
    assert.ok(containsPrice(text),text);
    await assertRejected(text,language);
  }
  for (const text of [
    'Уточните стоимость 1 этапа.','Обсудите стоимость для 2 филиалов.',
    'Сравните шаги для 3 сотрудников.','Одна тысяча позиций проходит сверку.',
    'Обсудите срок за 3 дня и объём в 50 тысяч позиций.',
  ]) {
    assert.equal(containsPrice(text),false,text);
    const verified=modelFields(text).verified;
    assert.deepEqual(verified.options,[text],text);
    assert.deepEqual(await ask(text,voice('ru')),{text,mode:'yandex'},text);
  }
  await assertUsable('Одна тысяча позиций проходит сверку.');
});

test('Сетевой сбой ищется в том же предложении, настройка установленной 1С остаётся задачей',()=>{
  for (const [problem,topics] of [
    ['У нас есть Wi-Fi. Не работает АТС.',['pbx']],
    ['У нас есть Wi-Fi. Плохо работает программа закупок.',['procurement']],
    ['Пользуемся Wi-Fi!\nОнлайн-запись на сайте нужна клиентам.',['booking']],
  ]) {
    assert.deepEqual(detectTopics(problem),topics,problem);
    assert.ok(rankCompanies({problem}).every(card=>card.id!=='m19'),problem);
  }
  assert.deepEqual(rankCompanies({problem:'У нас есть Wi-Fi. Не работает АТС.'}),[]);
  const wifi='У нас есть Wi-Fi, но он не работает';
  assert.deepEqual(detectTopics(wifi),['network']);
  assert.ok(rankCompanies({problem:wifi}).some(card=>card.id==='m19'));
  const accounting='У нас уже есть 1С. Нужна настройка.';
  assert.deepEqual(detectTopics(accounting),['accounting']);
  assert.equal(rankCompanies({problem:accounting})[0].id,'m10');
  assert.deepEqual(detectTopics('У нас уже есть 1С. Нужно настроить Wi-Fi.'),['network']);
});

async function localApp(t) {
  const app=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(done=>app.close(done)));
  const origin='http://127.0.0.1:'+app.address().port;
  const session=await fetch(origin+'/api/session');
  const cookie=session.headers.get('set-cookie').split(';')[0];
  let state=await session.json();
  return {
    async turn(action,text='',brief) {
      const response=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
        body:JSON.stringify({action,text,brief,revision:state.revision,requestId:randomUUID()})});
      assert.equal(response.status,200,await response.clone().text());
      state=await response.json();
      return state;
    },
    async read() {
      const response=await fetch(origin+'/api/session',{headers:{cookie}});
      assert.equal(response.status,200);
      return response.json();
    },
  };
}

test('Отказ от WhatsApp сохраняет бота в Telegram, ВКонтакте или на сайте в обоих порядках',async t=>{
  assert.deepEqual(excludedTopics('Не нужен бот в WhatsApp'),[]);
  const refusal='Не нужен бот в WhatsApp';
  const cases=[
    ['Нужен бот в Telegram','messages',['m11','m15'],'Telegram'],
    ['Нужен бот во ВКонтакте','messages',['m11','m15'],'VK'],
    ['Нужен чат-бот на сайте','knowledge',['m11'],'Сайт'],
  ];
  for (const [request,topic,providers,system] of cases) for (const phrases of [[refusal,request],[request,refusal]]) {
    const client=await localApp(t);
    for (const phrase of phrases) await client.turn('say',phrase);
    const result=await client.turn('match');
    assert.deepEqual(result.topicIds,[topic],phrases.join(' → '));
    assert.deepEqual(result.matches.map(card=>card.id),providers,phrases.join(' → '));
    assert.ok(result.matches[0].criteria.some(item=>item.system===system),request);
    assert.ok(result.matches.every(card=>card.criteria.every(item=>item.system!=='WhatsApp')),request);
  }
});

test('Смена уже выбранного канала при открытом вопросе о бизнесе возвращает подбор',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужен бот в WhatsApp');
  const denied=await client.turn('say','Не нужен бот в WhatsApp');
  assert.deepEqual(denied.topicIds,[]);
  assert.equal(denied.field,'business');
  await client.turn('say','Нужен бот в Telegram');
  const result=await client.turn('match');
  assert.equal(result.brief.business,undefined);
  assert.deepEqual(result.topicIds,['messages']);
  assert.deepEqual(result.matches.map(card=>card.id),['m11','m15']);
  assert.ok(result.matches.every(card=>card.criteria.every(item=>item.system!=='WhatsApp')));
});

test('История работы с 1С и повторный отказ сохраняют ограничение при редактировании',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужно переносить накладные в 1С');
  await client.turn('say','Без 1С');
  const before=await client.turn('match');
  assert.deepEqual(before.matches,[]);
  let result=before;
  for (const tools of ['Раньше приходилось переносить данные в 1С вручную',
    'Переносим данные в 1С вручную','Нужно уйти с 1С']) {
    result=await client.turn('edit','',{...result.brief,tools});
    assert.deepEqual(result.matches,[],tools);
    assert.deepEqual((await client.read()).matches,[],tools);
  }
});

test('Удаление указанного в брифе ограничения возвращает подходящее направление',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужно переносить накладные без 1С. Перенос в 1С обсуждали.');
  const before=await client.turn('match');
  assert.match(before.brief.problem,/без 1С/u);
  assert.deepEqual(before.matches,[]);
  const result=await client.turn('edit','',{...before.brief,problem:before.brief.problem.replace(' без 1С','')});
  assert.deepEqual(result.topicIds,['documentData']);
  assert.equal(result.matches[0].id,'m10');
  assert.deepEqual((await client.read()).matches,result.matches);
});

test('Запрос настройки АТС после отказа от звонков остаётся направлением АТС',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужна онлайн-запись клиентов через сайт');
  await client.turn('say','Без звонков');
  const before=await client.turn('match');
  const result=await client.turn('edit','',{...before.brief,problem:'Нужна настройка АТС'});
  assert.deepEqual(result.topicIds,['pbx']);
  assert.deepEqual(result.matches,[]);
});

test('Прямой подбор учитывает отказ от голосового бота в задаче и инструментах',async t=>{
  const task='Нужна онлайн-запись через сайт';
  assert.equal(rankCompanies({problem:task})[0].id,'m3');
  const problem=task+' без голосового бота';
  assert.deepEqual(rankCompanies({problem}),[]);
  assert.deepEqual(rankCompanies({problem:task,tools:'Без голосового бота'},['booking']),[]);
  const client=await localApp(t);
  await client.turn('say',problem);
  const result=await client.turn('match');
  assert.deepEqual(result.topicIds,['booking']);
  assert.deepEqual(result.matches,[]);
});

test('Извлечение цитат сохраняет знаки рядом с числовыми токенами',()=>{
  const problem='Пять сотрудников проверяют заявки. 5 сотрудников обрабатывают письма.';
  for (const goal of ['5% сотрудников','5 % сотрудников','5‰ сотрудников','5₽ сотрудников','5/ сотрудников']) {
    assert.deepEqual(validateExtraction(extraction({facts:{goal}}),problem).facts,{},goal);
  }
  const goal='5 сотрудников';
  assert.deepEqual(validateExtraction(extraction({facts:{goal}}),problem).facts,{goal});
  assert.deepEqual(validateExtraction(extraction({facts:{goal:'5% сотрудников'}}),
    'Сейчас 5% сотрудников разбирают входящие.').facts,{goal:'5% сотрудников'});
  assert.deepEqual(validateExtraction(extraction({facts:{goal:'5 сотрудников'}}),
    'Сейчас 5% сотрудников разбирают входящие.').facts,{});
});
