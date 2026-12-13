import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {applyAnswer, beginRevision, findMatches, labels, newInterview, showMatches} from '../lib/interview.mjs';
import {detectTopics, excludedSystems, rankCompanies} from '../lib/matching.mjs';
import {tryLocalIntake} from '../lib/router.mjs';
import {validateExtraction, yandexSettings} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

const cloud=yandexSettings({YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'});
const completed=text=>Response.json({status:'completed',output:[
  {type:'message',role:'assistant',content:[{type:'output_text',text}]},
]});
function extraction({facts={},...fields}={}) {
  return {facts:{...Object.fromEntries(Object.keys(labels).map(key=>[key,''])),...facts},
    needs:[],field:'ready',question:'',options:[],reply:'',...fields};
}
const resultState=(text,needs,language='ru')=>({...newInterview(),stage:'results',needs,language,brief:{problem:text}});
const voice=resultState('Пропускаем звонки клиентов',['voice']);
const consult=(text,state=voice)=>advise(cloud,state,'Что обсудить?',false,async()=>completed(text));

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
    get state() { return state; },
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

for (const [label,topic,steps] of [
  ['ЭДО','documents',[
    'Подготовьте обезличенный акт для ЭДО и копию с пропущенной подписью.',
    'Проверьте согласование обычного документа и остановку неполного.',
    'Сравните статусы с журналом бухгалтера.',
  ]],
  ['КП','procurement',[
    'Подготовьте обезличенные КП от поставщиков, включая предложение с пустым сроком.',
    'Проверьте, как система показывает недостающие данные.',
    'Сравните результаты с таблицей закупщика.',
  ]],
  ['Битрикс24','crm',[
    'Подготовьте пробное обращение и его повтор для Битрикс24.',
    'Проверьте назначение ответственного и обработку повтора.',
    'Сравните список заявок с записями менеджера.',
  ]],
  ['ГИС ЖКХ','housing',[
    'Подготовьте обезличенное начисление для ГИС ЖКХ и запись с неполным адресом.',
    'Проверьте выгрузку и сообщение об ошибке.',
    'Сравните принятые данные с учётом бухгалтера.',
  ]],
  ['LMS','learning',[
    'Подготовьте урок для LMS с обычной и просроченной сдачей.',
    'Проверьте, видит ли преподаватель оба результата.',
    'Сравните журнал обучения с ручной отметкой преподавателя.',
  ]],
  ['GPS','fleet',[
    'Подготовьте пробный маршрут с GPS и участок без связи.',
    'Проверьте отображение последней точки и восстановление связи.',
    'Сравните данные с журналом диспетчера.',
  ]],
]) {
  test('План проверки с '+label+' остаётся ответом модели',async()=>{
    const text=steps.map((step,i)=>(i+1)+'. '+step).join('\n');
    const state=resultState('Проверяем работу '+label,[topic]);
    assert.deepEqual(await advise(cloud,state,'Как проверить?',true,async()=>completed(text)),{text,mode:'yandex'});
  });
}

test('Обычные формулировки, прямая речь и рабочие термины проходят фильтр совета',async()=>{
  for (const text of [
    'Попросите исполнителя уточнить сроки первой проверки.',
    'Спросите у компании про интеграцию с вашей системой.',
    'Уточните у подрядчика совместимость с вашим расписанием.',
    'Рекомендую согласовать порядок проверки с администратором.',
    'Задайте вопрос: «Покажите, как клиент выберет время?»',
    'Проверьте связь Битрикс24, МойСклад и ЭДО. Попросите показать, как в КП отображается НДС.',
    'Проверьте, как АТС и МФЦ получают данные из ГИС ЖКХ. На примерах сравните RAG, LLM и ИБ.',
    'Проверьте, как MES получает данные с ПЛК и передаёт их в АСУ ТП и SCADA.',
    'Попросите показать, как ГЛОНАСС и GPS помогают при проверке BIM, LMS и Wi‑Fi.',
    'Уточните, что из ТЗ войдёт в SLA при работе с SEO и HR.',
  ]) assert.deepEqual(await consult(text),{text,mode:'yandex'},text);
  const english='Ask the provider to show how I can review the first upload.';
  const state=resultState('We miss customer calls',['voice'],'en');
  assert.deepEqual(await consult(english,state),{text:english,mode:'yandex'});
});

test('Падежные формы разрешены только для компаний в текущей выдаче',async()=>{
  const state=resultState('Нужны ответы по базе знаний',['knowledge']);
  const text='Начните с Пятого Элемента. Попросите показать ответ на обычный вопрос клиента.';
  assert.ok(findMatches(state).some(c=>c.name==='Пятый Элемент'));
  assert.deepEqual(await consult(text,state),{text,mode:'yandex'});
  assert.equal((await consult(text)).mode,'fallback');
  const accounts=resultState('Переносим счета в 1С',['documentData']);
  const other='Начните с Портала-Юга. Попросите показать перенос данных из примера.';
  assert.deepEqual(await consult(other,accounts),{text:other,mode:'yandex'});
});

test('Выдуманные поставщики и суммы отбрасываются в трёх полях и советах',async()=>{
  for (const text of [
    'Вам подойдёт ООО Супербот',
    'Рекомендую супербот',
    'Советую обратиться в супербот',
    'Попросите «супербот» показать пример',
    'Ромашка готова помочь с настройкой звонков',
    'Цена RUB 20000',
    'Оценка подключения USD 300',
    'Первый этап EUR 600',
    'Проверка за GBP 250',
  ]) {
    const out=validateExtraction(extraction({question:text+'?',options:[text,'Пока уточняем'],reply:'Понимаю. '+text+'.'}),
      'Нужно научиться принимать звонки');
    assert.equal(out.question,'',text);
    assert.equal(out.reply,'',text);
    assert.deepEqual(out.options,['Пока уточняем'],text);
    assert.equal((await consult(text+'. Обсудим это перед проверкой.')).mode,'fallback',text);
  }
  assert.deepEqual(validateExtraction(extraction({options:['«супербот»']}),'Пропускаем звонки').options,[]);
  for (const text of [
    'Первый запуск обойдётся в пять тысяч рублей.',
    'С вас пара тысяч долларов за первый этап.',
    'За расширение потребуется четверть миллиона рублей.',
    'За первую настройку возьмут несколько сотен евро.',
  ]) assert.equal((await consult(text)).mode,'fallback',text);
});

test('Фильтр отсекает новые запросы контактов в трёх полях и советах',async()=>{
  for (const text of [
    'Можно вашу почту','На какую почту отправить план','На какую почту прислать описание','Куда прислать на почту',
    'Сообщу свою почту','Оставьте номер','Подскажите номер','На какой номер звонить','На какой номер вам перезвонить',
    'Дайте контакт',
  ]) {
    const out=validateExtraction(extraction({question:text+'?',reply:'Понимаю. '+text+'.',options:[text]}),
      'Мы разбираем входящую почту.');
    assert.equal(out.question,'',text);
    assert.equal(out.reply,'',text);
    assert.deepEqual(out.options,[],text);
    assert.equal((await consult('Перед проверкой можно уточнить детали. '+text+'?')).mode,'fallback',text);
  }
  for (const text of ['Как сейчас разбираете входящую почту?','Какой номер договора у вас?','Подскажите номер договора?']) {
    const out=validateExtraction(extraction({question:text,options:[text],reply:'Понимаю. '+text}),
      'Нужно понять, как обрабатываем договоры.');
    assert.equal(out.question,text);
    assert.deepEqual(out.options,[text]);
    assert.equal(out.reply,'Понимаю. '+text);
    const advice='Сначала разберите один пример. '+text;
    assert.deepEqual(await consult(advice),{text:advice,mode:'yandex'});
  }
});

test('Каждое направление подтверждается собственной цитатой',async t=>{
  const task='Магазин. Есть Wi-Fi, задача — автоматизация закупок';
  const quoted=extraction({facts:{business:'Магазин'},needs:[
    {id:'network',quote:'автоматизация закупок'},
    {id:'procurement',quote:'автоматизация закупок'},
  ]});
  assert.deepEqual(validateExtraction(quoted,task).needs,['procurement']);
  let calls=0;
  const client=await localApp(t,async()=>{
    calls++;
    return completed(JSON.stringify(quoted));
  });
  await client.turn('say','Нужна автоматизация закупок');
  await client.turn('say',task);
  const result=await client.turn('match');
  assert.equal(calls,1);
  assert.deepEqual(result.topicIds,['procurement']);
  assert.ok(result.matches.some(c=>c.id==='m10'));
  assert.ok(result.matches.every(c=>c.id!=='m19'));
  assert.deepEqual(detectTopics('Магазин. Есть Wi-Fi, нужна автоматизация закупок'),['procurement']);
  assert.deepEqual(detectTopics('Магазин. Есть Wi‑Fi, задача — автоматизация закупок'),['procurement']);
  assert.deepEqual(detectTopics('У нас есть Wi-Fi, но он не работает'),['network']);
});

test('Нельзя отбросить ведущее отрицание или заменить разделитель между цифрами',()=>{
  for (const [message,problem] of [
    ['Не хочу вручную переносить счета в 1С','хочу вручную переносить счета в 1С'],
    ['Работаем без 1С и CRM','1С и CRM'],
    ['We do not want to lose customer calls','want to lose customer calls'],
  ]) assert.deepEqual(validateExtraction(extraction({facts:{problem}}),message).facts,{},problem);
  const pain='Не хочу вручную переносить счета в 1С';
  assert.equal(validateExtraction(extraction({facts:{problem:pain}}),pain).facts.problem,pain);
  for (const message of ['Сейчас клиентов 24, 7 из них пишут ночью','Сейчас клиентов 24. 7 из них пишут ночью',
    'Работаем 24-7','Работаем 24:7']) {
    assert.deepEqual(validateExtraction(extraction({facts:{goal:'24/7'}}),message).facts,{},message);
  }
  const goal='помощник 24/7';
  assert.equal(validateExtraction(extraction({facts:{goal}}),'Ищем помощника 24/7').facts.goal,goal);
});

test('Редактирование бюджета сохраняет отказ от звонков и 1С',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужна онлайн-запись клиентов через сайт');
  await client.turn('say','Без звонков и 1С');
  let result=await client.turn('match');
  assert.deepEqual(result.matches,[]);
  result=await client.turn('edit','',{...result.brief,budget:'До 120 000 рублей'});
  assert.deepEqual(result.topicIds,['booking']);
  assert.deepEqual(result.matches,[]);
  assert.equal(result.brief.budget,'До 120 000 рублей');

  result=await client.turn('edit','',{...result.brief,problem:'Передумали, нужна настройка 1С'});
  assert.equal(result.matches[0].id,'m10');
  result=await client.turn('edit','',{...result.brief,problem:'Нужна онлайн-запись клиентов через сайт'});
  assert.deepEqual(result.matches,[]);
  result=await client.turn('edit','',{...result.brief,problem:'Нужна запись клиентов по телефону'});
  assert.equal(result.matches[0].id,'m3');
  assert.equal((await client.read()).matches[0].id,'m3');
});

test('Редактирование бюджета не возвращает 1С, упомянутую до отказа',async t=>{
  const client=await localApp(t);
  await client.turn('say','Нужно переносить накладные в 1С');
  await client.turn('say','Без 1С');
  const initial=await client.turn('match');
  assert.match(initial.brief.problem,/1С/u);
  assert.deepEqual(initial.matches,[]);
  const result=await client.turn('edit','',{...initial.brief,budget:'Бюджет на 1С не предусмотрен'});
  assert.deepEqual(result.matches,[]);
  assert.deepEqual((await client.read()).matches,[]);
});

test('Уточнение потерянных писем не наследует WhatsApp и YCLIENTS от предыдущей задачи',()=>{
  for (const refine of [beginRevision, state=>{state.stage='intake';state.field='refine';}]) {
    const state=newInterview();
    const task='Клиенты пишут в WhatsApp. Нужна запись в YCLIENTS.';
    applyAnswer(state,task,validateExtraction(extraction({facts:{problem:'Клиенты пишут'}}),task));
    assert.match(state.matchContext.problem,/WhatsApp.+YCLIENTS/);
    showMatches(state);
    refine(state);
    if (refine===beginRevision) assert.equal(state.matchContext,undefined);
    assert.ok(tryLocalIntake(state,'Письма теряются'));
    assert.equal(state.matchContext,undefined);
    assert.ok(tryLocalIntake(state,'Не можем найти'));
    assert.deepEqual(state.needs,['mail']);
    showMatches(state);
    assert.equal(findMatches(state)[0].id,'m10');
    assert.doesNotMatch(JSON.stringify(findMatches(state)),/WhatsApp|YCLIENTS/);
  }
});

test('Запрос настройки АТС без голосового бота не подбирает голосового помощника',()=>{
  const task='Нужна настройка АТС без голосового бота';
  assert.deepEqual(detectTopics(task),['pbx']);
  assert.deepEqual(rankCompanies({problem:task}),[]);
});

test('Отказ от WhatsApp оставляет запрошенного бота в Telegram',()=>{
  const task='Не нужен бот в WhatsApp, нужен бот в Telegram';
  assert.deepEqual(detectTopics(task),['messages']);
  assert.deepEqual(excludedSystems(task),['WhatsApp']);
  const state=newInterview();
  applyAnswer(state,task);
  assert.deepEqual(state.needs,['messages']);
  assert.deepEqual(state.refusedSystems,['WhatsApp']);
  const cards=findMatches(state);
  assert.ok(cards.length);
  assert.ok(cards[0].criteria.some(c=>c.system==='Telegram'));
  assert.ok(cards.every(c=>!c.criteria.some(k=>k.system==='WhatsApp')));
});

test('Бот распознаётся в повелительных запросах и не выделяется внутри ботинок',()=>{
  assert.deepEqual(detectTopics('Мне нужны ботинки'),[]);
  assert.deepEqual(rankCompanies({problem:'Мне нужны ботинки'}),[]);
  for (const task of ['Сделайте бота для цветочного магазина','Сделай бота','Настройте бота','Настрой бота','Подключите бота','Подключи бота']) {
    assert.deepEqual(detectTopics(task),['knowledge'],task);
    assert.equal(rankCompanies({problem:task})[0].id,'m11',task);
  }
});

test('Ручной перенос, запись пациентов и доставка счетов по почте распознаются в обоих порядках слов',()=>{
  const manual='Не хочу переносить счета в 1С вручную';
  assert.deepEqual(detectTopics(manual),['documentData']);
  assert.deepEqual(excludedSystems(manual),[]);
  assert.equal(rankCompanies({problem:manual})[0].id,'m10');
  assert.deepEqual(detectTopics('В клинике нужна запись пациентов через сайт'),['booking']);
  assert.deepEqual(detectTopics('Нужен бот в Telegram для записи пациентов'),['messages','booking']);
  const documents='Счета приходят на электронную почту, хотим обрабатывать PDF и заносить их в 1С';
  assert.deepEqual(detectTopics(documents),['documentData']);
  assert.deepEqual(rankCompanies({problem:documents}).map(c=>c.id),['m10']);
  assert.deepEqual(detectTopics('Счета не приходят на электронную почту'),['mailServer']);
});

test('Очистка отказа при уточнении сохраняет регистр старого текста инструментов',()=>{
  for (const tools of ['Работаем в Excel. Без 1С.','Работаем в Excel без 1C']) {
    const state=resultState('Ищем письма',['mail']);
    state.brief.tools=tools;
    state.refusedSystems=['1С'];
    beginRevision(state);
    applyAnswer(state,'Передумали, нужна настройка 1С');
    assert.equal(state.brief.tools,'Работаем в Excel');
    assert.equal(findMatches(state)[0].id,'m10');
  }
});

test('Главная запрашивает каждый статический ассет с его версией',()=>{
  const markup=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  const versioned=[...markup.matchAll(/(["'])([^"'\s]+\?v=[^"'\s]+)\1/gu)].map(match=>match[2]);
  // The flow theme publishes a shared content version for app.js and decision.css.
  const flow=markup.match(/"\/app\.js\?v=(flow-[0-9a-f]{10})"/)?.[1];
  assert.deepEqual(versioned.sort(),[
    '/brand.css?v=2','/style.css?v=interview5','/account.css?v=42','/account.js?v=deals1','/dictation.js?v=11','/app.js?v='+(flow||'manager1'),
    '/deals.css?v=conversation2','/deals.js?v=med1','/decision.css?v='+(flow||'1'),
    '/mediator.js?v=med1','/mediator.css?v=med1',
  ].sort());
  const application=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  assert.ok(application.includes("turn('company','',{companyId:c.id})"));
});

test('Админка запрашивает актуальные версии скриптов',()=>{
  const markup=readFileSync(new URL('../public/admin.html',import.meta.url),'utf8');
  assert.ok(markup.includes('"/admin.js?v=manager2"'));
  assert.ok(markup.includes('"/admin-mail.js?v=17"'));
  assert.ok(markup.includes('"/brand.css?v=16"'));
  assert.doesNotMatch(markup,/<script\b[^>]*\?v=(?!17"|manager2")[^"]+/);
});
