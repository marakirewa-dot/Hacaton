import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {say} from '../lib/dialogue.mjs';
import {applyAnswer, findMatches, labels, newInterview} from '../lib/interview.mjs';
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
const sample={
  ru:['Пропускаем звонки клиентов','Понимаю. ','Возьмите один обезличенный пример. '],
  en:['We miss customer calls','I understand. ','Start with an example from your call log. '],
  de:['Unsere Kunden verpassen Anrufe','Ich verstehe. ','Prüfen Sie einen normalen Anruf mit dem Protokoll. '],
  fr:['Nous manquons des appels de clients','Je comprends. ','Comparez le résultat avec le journal des appels. '],
  es:['Perdemos llamadas de clientes','Entiendo. ','Compare el resultado con el registro de llamadas. '],
};
const voice=language=>({stage:'results',needs:['voice'],language,brief:{problem:sample[language][0]},messages:[]});
const ask=(text,language='ru',pilot=false)=>advise(config,voice(language),'Как проверить?',pilot,async()=>completed(text));
const plan=text=>'1. Подготовьте обычный пример и исключение.\n2. '+text+'\n3. Сверьте результат с журналом звонков.';

function modelFields(text,language='ru') {
  const [problem,intro]=sample[language];
  const question=text.endsWith('?') ? text : text.replace(/\.$/u,'')+'?';
  const reply=/^понимаю[,.]/iu.test(text) ? text : intro+text;
  const verified=validateExtraction(extraction({question,reply,options:[text]}),problem,language);
  return {verified,question,reply};
}

async function assertBlocked(text,language='ru') {
  const {verified}=modelFields(text,language);
  assert.equal(verified.question,'',text);
  assert.equal(verified.reply,'',text);
  assert.deepEqual(verified.options,[],text);
  assert.equal((await ask(sample[language][2]+text,language)).mode,'fallback',text);
}

async function assertAccepted(text,language='ru') {
  const {verified,question,reply}=modelFields(text,language);
  assert.equal(verified.question,question,text);
  assert.equal(verified.reply,reply,text);
  if (text.length<72) assert.deepEqual(verified.options,[text],text);
  assert.deepEqual(await ask(text,language),{text,mode:'yandex'},text);
}

test('Обычные утверждения о работе проходят подтверждение, вопрос и совет',async()=>{
  const phrases=[
    'Понимаю, телефония работает со сбоями.',
    'Понимаю, склад работает в таблицах.',
    'Понимаю, поддержка работает с задержкой.',
    'Уточните, салон работает по записи?',
    'Уточните, магазин работает без выходных?',
    'Уточните, база работает в облаке или локально?',
    'Уточните, клиника работает с ДМС?',
    'Проверьте, звонок может быть переведён на администратора при сложном вопросе.',
    'Проверьте, запись идёт на свободное время, ошибка может проявиться на занятом слоте.',
    'Пилот поможет оценить точность записи без риска для клиентов.',
    'Внедрение поможет сократить ручной ввод.',
    'Поиск поможет быстро находить нужные письма.',
    'Повтор может создать дубль заявки.',
    'Робот может уточнить свободное время.',
    'Проверьте, уведомление поможет сотруднику найти заявку.',
    'Уточните, демонстрация подойдёт для первой проверки?',
    'Понимаю, расписание работает с задержкой.',
    'Уточните, фильтр может скрыть закрытые заявки?',
  ];
  assert.equal(phrases.length,18);
  for (const text of phrases) {
    assert.equal(unverifiedCompany(text),false,text);
    await assertAccepted(text);
  }
  const pilot=plan('Проверьте, уведомление поможет сотруднику найти заявку.');
  assert.deepEqual(await ask(pilot,'ru',true),{text:pilot,mode:'yandex'});
});

test('Имя вымышленного поставщика отбрасывается по роли, обещанию и короткому ответу',async()=>{
  for (const text of [
    'Ромашка готова выполнить проект.',
    'ромашка готова выполнить проект.',
    'Ромашка отлично справится с этой задачей.',
    'Попросите компанию супербот показать проект.',
    'Попросите подрядчика супербота показать проект.',
    'Попросите исполнителя супербот показать проект.',
    'Попросите интегратора супербот показать проект.',
    'Попросите агентство супербот показать проект.',
    'Попросите студию «супербот» показать проект.',
    'Попросите фирму супербот показать проект.',
    'Посмотрите, ромашка отлично справится с этой задачей.',
  ]) {
    assert.ok(unverifiedCompany(text),text);
    await assertBlocked(text);
  }
  for (const text of ['Попросите компанию показать проект.','Уточните, как подрядчик планирует проверку.']) {
    await assertAccepted(text);
  }
  for (const [locale,choices] of [
    ['ru',['Да','Вручную','Услуги']],
    ['en',['Yes','Manual','Retail']],
    ['de',['Ja','Manuell','Dienstleistungen']],
    ['fr',['Oui','Manuellement','Santé']],
    ['es',['Sí','Manualmente','Servicios']],
  ]) {
    const options=['Супербот','Ромашка','superbot',...choices];
    assert.deepEqual(validateExtraction(extraction({options}),sample[locale][0],locale).options,choices);
  }
});

test('Запрос адреса, номера или отправки на почту отклоняется во всех полях',async()=>{
  for (const text of [
    'Укажите электронный адрес для связи.',
    'Пришлите адрес вашей электронной почты?',
    'Могу я получить номер для обратного звонка?',
    'Нужен ваш контакт',
    'Можно прислать вам подборку на почту?',
    'Отправьте мне на почту список.',
    'Можно передать контакты клиента в CRM? Укажите ваш номер.',
  ]) {
    assert.ok(unsafeContact(text),text);
    if (text.includes('? Укажите')) {
      assert.equal((await ask(text)).mode,'fallback',text);
    } else await assertBlocked(text);
  }
});

test('Рабочий маршрут контакта клиента и бизнес-каналы проходят проверку',async()=>{
  for (const text of [
    'Как помощник сможет передать контакт клиента администратору?',
    'Нужно ли передать телефон клиента в CRM?',
    'Можно передать контакты клиента в CRM?',
    'Покажите, как сотрудник сможет передать телефон тестового клиента в CRM.',
    'Как сотрудники обрабатывают свою почту?',
    'Как клиенты дозваниваются на ваш телефон?',
  ]) {
    assert.equal(unsafeContact(text),false,text);
    await assertAccepted(text);
  }
});

test('Словесные суммы с валютой блокируются на пяти языках',async()=>{
  for (const [locale,text] of [
    ['ru','Внедрение стоит полмиллиона рублей.'],
    ['ru','Стоимость в полмиллиона рублей подходит?'],
    ['ru','Проверка стоит полтысячи рублей.'],
    ['ru','Запуск обойдётся в полтора миллиона.'],
    ['ru','Внедрение стоит полторы тысячи рублей.'],
    ['en','The price is one hundred dollars.'],
    ['en','It would cost fifty thousand euros.'],
    ['en','It will cost one million rubles.'],
    ['de','Die Prüfung kostet hundert Euro.'],
    ['de','Das Paket kostet zweitausend Euro.'],
    ['fr','Le prix est de cinq cents euros.'],
    ['fr','Le test revient à mille euros.'],
    ['es','El precio es de cien euros.'],
    ['es','La prueba cuesta quinientos euros.'],
    ['es','La prueba cuesta mil euros.'],
  ]) {
    assert.ok(containsPrice(text),text);
    await assertBlocked(text,locale);
  }
  for (const text of ['Проверьте отчёты за 2025 год в 1С.','Попросите показать процесс за 2 шага.']) {
    assert.equal(containsPrice(text),false,text);
    assert.deepEqual(await ask(text),{text,mode:'yandex'});
  }
});

async function localApp(t,{cloudFetch,persist=false}={}) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const directory=persist ? mkdtempSync(join(tmpdir(),'navigator-v7-')) : null;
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
      assert.equal(response.status,200,await response.clone().text());
      state=await response.json();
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

test('Consult показывает объяснение передачи тестового контакта и отклоняет личный запрос',async t=>{
  const safe='Как помощник сможет передать контакт клиента администратору?';
  let calls=0;
  const client=await localApp(t,{cloudFetch:async(_url,options)=>{
    assert.equal(JSON.parse(options.body).text,undefined);
    return completed(++calls===1 ? 'Можно прислать вам подборку на почту?' : safe);
  }});
  await client.turn('say','Пропускаем звонки');
  await client.turn('match');
  const rejected=await client.turn('consult','Как проверить решение?');
  assert.equal(rejected.mode,'fallback');
  assert.doesNotMatch(rejected.messages.at(-1).text,/прислать вам подборку/iu);
  const accepted=await client.turn('consult','Как проверить передачу контакта?');
  assert.equal(accepted.mode,'yandex');
  assert.equal(accepted.messages.at(-1).text,safe);
  assert.equal(calls,2);
});

test('Датированная ручная работа не снимает отказ от 1С и не заполняет цель',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужно переносить накладные без 1С');
  const business=await client.turn('say','Услуги');
  assert.equal(business.field,'goal');
  for (const text of [
    'В прошлом году нужно было переносить данные в 1С вручную',
    'В прошлом месяце надо было переносить накладные в 1С вручную',
    'Ранее пришлось переносить счета в 1С вручную',
    'До этого нужно было загружать данные в 1С вручную',
  ]) {
    const result=await client.turn('say',text);
    assert.equal(result.brief.goal,undefined,text);
    assert.equal(result.brief.business,'Услуги',text);
  }
  const result=await client.turn('match');
  assert.deepEqual(result.matches,[]);
  assert.deepEqual((await client.reload()).matches,[]);
});

test('Снятие части отказа сохраняет остальные системы в видимом и скопированном брифе',async t=>{
  for (const [problem,change,left,system] of [
    ['Нужна онлайн-запись через сайт без 1С и звонков','Передумали, нужна интеграция с 1С','без звонков','Телефония'],
    ['Нужен бот в Telegram без WhatsApp и CRM','Передумали, нужен WhatsApp','без CRM','CRM'],
    ['Нужен бот в Telegram без CRM или WhatsApp','Передумали, нужен WhatsApp','без CRM','CRM'],
  ]) {
    const client=await localApp(t);
    await client.turn('say',problem);
    await client.turn('say',change);
    const result=await client.turn('match');
    assert.match(result.brief.problem,new RegExp(left,'iu'));
    assert.equal(result.brief.business,undefined,change);
    assert.deepEqual(excludedSystems(result.brief.problem),[system]);
    assert.ok(result.matches.length);
    assert.ok(result.matches.every(card=>card.id!==(system==='CRM'?'m15':'m3')));
    const other=await localApp(t);
    const imported=await other.turn('say',copyBrief(result));
    assert.equal(imported.stage,'results');
    assert.deepEqual(excludedSystems(imported.brief.problem),[system]);
    assert.deepEqual(new Set(imported.topicIds),new Set(result.topicIds));
    assert.deepEqual(imported.matches,result.matches);
  }
});

test('Смена решения только по системе не записывается как сфера бизнеса',async t=>{
  const problem='Нужно переносить накладные без 1С';
  const change='Передумали, хотим 1С';
  const client=await localApp(t,{cloudFetch:async(_url,options)=>{
    const {message}=JSON.parse(JSON.parse(options.body).input);
    const facts=message===problem ? {problem} : {business:change};
    return completed(JSON.stringify(extraction({facts})));
  }});
  const before=await client.turn('say',problem);
  assert.equal(before.field,'business');
  const after=await client.turn('say',change);
  assert.equal(after.mode,'yandex');
  assert.equal(after.brief.business,undefined);
  assert.equal(after.brief.goal,change);
  assert.equal((await client.turn('match')).matches[0].id,'m10');
});

test('Настройка 1С сохраняется как отдельная задача после правки инструментов, перезапуска и импорта',async t=>{
  const client=await localApp(t,{persist:true});
  await client.turn('say','Нужно переносить накладные без 1С');
  await client.turn('say','Передумали. Нужна настройка 1С');
  const original=await client.turn('match');
  assert.deepEqual(original.topicIds,['documentData','accounting']);
  assert.deepEqual(original.matches.map(card=>[card.id,card.score]),[['m10',64]]);
  const edited=await client.turn('edit','',{...original.brief,tools:'Excel'});
  assert.equal(edited.brief.tools,'Excel');
  assert.deepEqual(edited.topicIds,original.topicIds);
  assert.deepEqual(edited.matches,original.matches);
  const restored=await client.reload();
  assert.deepEqual(restored.topicIds,edited.topicIds);
  assert.deepEqual(restored.matches,edited.matches);
  const other=await localApp(t);
  const imported=await other.turn('say',copyBrief(restored));
  assert.deepEqual(imported.topicIds,edited.topicIds);
  assert.deepEqual(imported.matches,edited.matches);
});

test('Сбой АТС через союз и отделяется от Wi-Fi даже с подтверждённым направлением модели',async t=>{
  const text='У нас есть Wi-Fi и не работает АТС.';
  const output=extraction({facts:{problem:text},needs:[{id:'pbx',quote:'не работает АТС'}]});
  const model=validateExtraction(output,text);
  assert.deepEqual(model.needs,['pbx']);
  const state=newInterview();
  applyAnswer(state,text,model);
  assert.deepEqual(state.needs,['pbx']);
  assert.deepEqual(findMatches(state),[]);
  assert.deepEqual(detectTopics(text),['pbx']);
  assert.deepEqual(rankCompanies({problem:text}),[]);

  const client=await localApp(t,{cloudFetch:async(_url,options)=>{
    const {message}=JSON.parse(JSON.parse(options.body).input);
    assert.match(message,/не работает АТС/u);
    return completed(JSON.stringify(output));
  }});
  const intake=await client.turn('say','Сохранить интеграции. '+text);
  assert.equal(intake.mode,'yandex');
  const result=await client.turn('match');
  assert.deepEqual(result.topicIds,['pbx']);
  assert.deepEqual(result.matches,[]);
});

test('Плохая работа Wi-Fi с местоимением и без него сохраняет сетевой подбор',()=>{
  for (const problem of ['У нас есть Wi-Fi, но плохо работает.','У нас есть Wi-Fi, но он плохо работает.']) {
    assert.deepEqual(detectTopics(problem),['network'],problem);
    const [first]=rankCompanies({problem});
    assert.deepEqual([first.id,first.score],['m19',100],problem);
  }
});

test('Импорт, ввод и переписывание первичных документов ведут к обработке файлов',()=>{
  for (const problem of [
    'Импорт накладных в 1С',
    'Нужно ввести данные из актов и счетов в 1С',
    'Ввод данных из счетов в 1С',
    'Переписываем данные из счетов в 1С вручную',
  ]) {
    assert.deepEqual(detectTopics(problem),['documentData'],problem);
    assert.equal(rankCompanies({problem})[0].id,'m10',problem);
  }
  assert.equal(catalogInfo.memberCount,22);
  assert.equal(catalogInfo.profileCount,24);
});

test('Дефис-разделитель в бюджете сохраняет сумму, тире внутри диапазона защищает обе границы',()=>{
  const budget='100 000 ₽';
  for (const dash of [' - ',' — ',' – ']) {
    assert.equal(validateExtraction(extraction({facts:{budget}}),'Бюджет'+dash+budget).facts.budget,budget);
  }
  assert.deepEqual(validateExtraction(extraction({facts:{budget}}),'Бюджет -100 000 ₽').facts,{});
  assert.deepEqual(validateExtraction(extraction({facts:{budget}}),'Бюджет −100 000 ₽').facts,{});
  for (const dash of ['-','–','—',' - ',' – ',' — ']) {
    const range='50'+dash+'100 тысяч рублей';
    const source='Бюджет '+range;
    assert.equal(validateExtraction(extraction({facts:{budget:range}}),source).facts.budget,range);
    for (const part of ['100 тысяч рублей','-100 тысяч рублей']) {
      assert.deepEqual(validateExtraction(extraction({facts:{budget:part}}),source).facts,{},source);
    }
  }
});
