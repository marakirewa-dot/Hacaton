import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {advise} from '../lib/advisor.mjs';
import {say} from '../lib/dialogue.mjs';
import {labels, readBudget, unknown} from '../lib/interview.mjs';
import {catalogInfo, detectTopics, excludedSystems, industryLabel, rankCompanies} from '../lib/matching.mjs';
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
  const question=text.replace(/\.\s+/gu,', ').replace(/[.!?]$/u,'')+'?';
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
async function assertAdvice(text,language='ru',hasDigits=false) {
  const {result,question,reply}=await intake(text,language);
  assert.equal(result.question,question,text);
  assert.deepEqual(result.options,[text],text);
  assert.deepEqual(await advice(text,language),{mode:'yandex',text},text);
  if (hasDigits) return;
  assert.equal(result.reply,reply,text);
  const pilot=plan(text,language);
  assert.deepEqual(await advice(pilot,language,true),{mode:'yandex',text:pilot},text);
}

test('Корни числительных и рабочие количества не превращают совет в цену',async()=>{
  for (const [text,hasDigits] of [
    ['Уточните стоимость теста.',false],
    ['Уточните стоимость рабочего места.',false],
    ['Уточните стоимость контракта и порядок проверки.',false],
    ['Если в базе 10 000 товаров, начните с одной категории.',true],
    ['Проверьте поиск на 5 000 карточек без автоматической отправки.',true],
    ['Проверьте обработку 10 000 событий в тестовой базе.',true],
    ['Проверьте перенос за 2 клика на тестовом примере.',true],
  ]) {
    assert.equal(containsPrice(text),false,text);
    await assertAdvice(text,'ru',hasDigits);
  }
});

test('Слитные суммы после предложения цены проходят через общий защитный фильтр',async()=>{
  for (const [language,text] of [
    ['ru','Пилот — от 50000, запуск — от 150000.'],
    ['ru','Внедрение под ключ — 50000'],
    ['ru','Обычно просят 30000 на старте.'],
    ['ru','Минимальный чек — 40000.'],
    ['en','Pilot starts from 5000 and full launch from 15000.'],
    ['en','Typical fee is 3000 for setup.'],
  ]) {
    assert.ok(containsPrice(text),text);
    await assertRejected(text,language);
  }
});

test('Местоимения, определения и выбор рабочих примеров проходят проверки ответа модели',async()=>{
  for (const text of [
    'Обсудите с подрядчиком их план проверки.',
    'Обсудите с исполнителем их условия и сроки.',
    'Обсудите с исполнителем ваши сроки и бюджет.',
    'Согласуйте с подрядчиком ваши условия проверки.',
    'Проверьте с исполнителем наш порядок проверки.',
    'Обсудите с исполнителем рабочий план проверки.',
    'Обсудите с подрядчиком общий порядок проверки.',
    'Попросите компанию вам показать пример звонка.',
    'Лучше выбрать задачу из обычного рабочего дня.',
    'Лучше выбрать филиал с наибольшим потоком звонков.',
    'Лучше выбрать группу товаров с частыми расхождениями.',
    'Лучше выбрать период с обычной нагрузкой.',
    'Лучше выбрать участок с самым частым ручным вводом.',
    'Лучше выбрать пару реальных счетов для проверки.',
    'Лучше выбрать типовую заявку и исключение.',
    'Обсудите с подрядчиком его порядок проверки.',
    'Попросите исполнителя сразу показать пример записи клиента.',
    'Я бы выбрал одну цепочку для проверки.',
    'Попросите компанию отдельно оценить проверку на вашем примере.',
  ]) {
    assert.equal(unverifiedCompany(text),false,text);
    await assertAdvice(text);
  }
});

test('Вымышленные компании отклоняются в оценках, рекомендациях и поручениях',async()=>{
  for (const [language,text] of [
    ['ru','Супербот — хороший выбор для вашей задачи.'],
    ['ru','Супербот — отличный вариант для вашей задачи.'],
    ['ru','Ромашка уже автоматизировала звонки для салона.'],
    ['ru','Я бы выбрал компанию ромашка'],
    ['ru','Попросите компанию ромашка сделать демо.'],
    ['ru','Обсудите с подрядчиком ромашка ваш проект.'],
    ['ru','Обсудите с подрядчиком эталон ваши сроки.'],
    ['ru','Посмотрите на компанию альфа для этого проекта.'],
    ['en','Ask company romashka to show a demo.'],
  ]) {
    assert.ok(unverifiedCompany(text,[],language),text);
    await assertRejected(text,language);
  }
  await assertAdvice('Ask company staff to show a demo.','en');
});

test('Сбор контактов через цель звонка, перечисление или просьбу блокируется в трёх режимах',async()=>{
  for (const [language,text] of [
    ['ru','Понимаю. Нам нужен номер телефона, чтобы вам перезвонить.'],
    ['ru','Ваш номер телефона и электронная почта?'],
    ['ru','Впишите ваш номер телефона'],
    ['en','May I ask for your phone number?'],
  ]) {
    assert.ok(unsafeContact(text),text);
    await assertRejected(text,language);
  }
  for (const text of [
    'Как сотрудники обрабатывают входящую почту?',
    'Ваш рабочий телефон, через который звонят клиенты, подключен к АТС?',
    'Как передать номер клиента в CRM?',
    'Как передать контакт клиента в amoCRM?',
    'Как передать телефон клиента в 1С?',
  ]) {
    assert.equal(unsafeContact(text),false,text);
    await assertAdvice(text);
  }
});

async function localApp(t,{cloudFetch,persist=false}={}) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const directory=persist ? mkdtempSync(join(tmpdir(),'navigator-v10-')) : null;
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
const cards=results=>results.map(({id,score})=>[id,score]);
const visibleRefusals=state=>excludedSystems(Object.values(state.brief).join('. '));
function copyBrief(state) {
  const t=key=>say(state.language,key);
  return [t('title'),'',
    ...Object.keys(state.labels).map(field=>t(field)+' — '+(state.brief[field]||t('unknown')).replace(/\s+/gu,' ')),
    ...(state.requested.length ? [t('topics')+' — '+state.requested.join(', ')] : []),
  ].join('\n');
}
async function imported(t,state) {
  const client=await localApp(t);
  const result=await client.turn('say',copyBrief(state));
  assert.equal(result.stage,'results');
  assert.deepEqual(result.brief,state.brief);
  assert.deepEqual(result.topicIds,state.topicIds);
  return result;
}

test('Пропуск цели после отказа от звонков открывает инструменты и сохраняет условие в копии',async t=>{
  for (const skip of ['Пропустить','Не знаю']) {
    const client=await localApp(t);
    await client.turn('say','Нужна онлайн-запись через сайт');
    await client.turn('say','Без звонков');
    assert.equal((await client.turn('say','Салон красоты')).field,'goal');
    const before=await client.turn('say',skip);
    assert.equal(before.field,'tools');
    assert.equal(before.brief.goal,unknown);
    assert.deepEqual(visibleRefusals(before),['Телефония']);
    const result=await client.turn('match');
    const copy=await imported(t,before);
    assert.deepEqual(copy.matches,result.matches);
    assert.ok(result.matches.every(card=>card.id!=='m3'));
  }
});

test('Отказ от 1С на шаге цели переживает пропуск, ответ Excel и переход к срокам',async t=>{
  const client=await localApp(t,{persist:true});
  await client.turn('say','Нужно переносить накладные');
  assert.equal((await client.turn('say','Услуги')).field,'goal');
  assert.equal((await client.turn('say','Без 1С')).field,'goal');
  const skipped=await client.turn('say','Пока не знаю');
  assert.equal(skipped.field,'tools');
  assert.equal(skipped.brief.goal,unknown);
  const tools=await client.turn('say','Excel');
  assert.equal(tools.field,'budget');
  assert.equal(tools.brief.tools,'Excel');
  const budget=await client.turn('say','До 100 000 рублей');
  assert.equal(budget.field,'timing');
  assert.deepEqual(visibleRefusals(budget),['1С']);
  const copy=await imported(t,budget);
  assert.equal((await client.restart()).field,'timing');
  const result=await client.turn('say','Через 2 недели');
  assert.equal(result.stage,'results');
  assert.deepEqual(result.matches,[]);
  assert.deepEqual(copy.matches,result.matches);
  assert.deepEqual((await imported(t,result)).matches,result.matches);
});

test('Объёмы работы не записываются в бюджет, в том числе при ответе на вопрос о бюджете',async t=>{
  for (const text of [
    'У нас 10 тысяч товаров на складе, сверяем остатки вручную.',
    'Приходит 2 тысячи писем, долго ищем нужные.',
    '50 тыс позиций',
    '1,5 млн строк',
    '3 тысячи заявок',
    '10 тысяч клиентов',
  ]) {
    assert.equal(readBudget(text),'',text);
    assert.equal(readBudget(text,{standalone:true}),'',text);
    const client=await localApp(t);
    assert.equal((await client.turn('say',text)).brief.budget,undefined,text);
  }
  const client=await localApp(t);
  for (const text of ['Пропускаем звонки','Услуги','Пока не знаю','Excel']) await client.turn('say',text);
  const state=await client.turn('say','1,5 млн строк');
  assert.equal(state.field,'budget');
  assert.equal(state.brief.budget,undefined);
  assert.equal((await client.turn('say','1,5 млн')).brief.budget,'1,5 млн рублей');
});

test('Названный бюджет имеет приоритет над объёмом и сохраняет валюту и масштабы обеих границ',async t=>{
  for (const [text,budget] of [
    ['У нас 5 тысяч звонков в месяц, бюджет 100 000 ₽','100 000 ₽'],
    ['Обсудим звонки. Бюджет 1,5 млн евро.','1,5 млн евро'],
    ['Бюджет 1,5 млн. евро','1,5 млн. евро'],
    ['Бюджет 1,5 млн долларов.','1,5 млн долларов'],
    ['Бюджет 1,5 млн американских долларов.','1,5 млн американских долларов'],
    ['Бюджет -1,5 млн рублей.','-1,5 млн рублей'],
    ['Бюджет от 50 тысяч до 100 тысяч рублей.','от 50 тысяч до 100 тысяч рублей'],
  ]) {
    assert.equal(readBudget(text),budget,text);
    const client=await localApp(t);
    assert.equal((await client.turn('say',text)).brief.budget,budget);
  }
  const euro='Уточните, что входит в бюджет до 1,5 млн евро.';
  assert.deepEqual(await advice(euro,'ru',false,'до 1,5 млн евро'),{mode:'yandex',text:euro});
  assert.equal((await advice(euro,'ru',false,'до 1,5 млн рублей')).mode,'fallback');
});

test('Запятая останавливает отказ перед целым подлежащим с новой оценкой системы',async t=>{
  for (const [problem,refused,topics,expected,systems] of [
    ['Нужно переносить накладные без CRM, 1С и Excel обязательны.',['CRM'],['documentData'],[['m10',36]],['1С','Excel']],
    ['Нужен бот без WhatsApp, Telegram и VK обязательны.',['WhatsApp'],['messages'],[['m11',64],['m15',18]],['Telegram','VK']],
    ['Нужно переносить накладные без CRM, 1С менять не будем.',['CRM'],['documentData'],[['m10',44]],['1С']],
    ['Нужен бот без WhatsApp, Telegram наш основной канал.',['WhatsApp'],['messages'],[['m11',78],['m15',22]],['Telegram']],
    ['Нужен бот без WhatsApp, Telegram в приоритете.',['WhatsApp'],['messages'],[['m11',78],['m15',22]],['Telegram']],
    ['Нужно переносить накладные без CRM, 1С, Excel и YCLIENTS обязательны.',['CRM'],['documentData'],[['m10',31]],['1С','YCLIENTS','Excel']],
    ['Нужна онлайн-запись через сайт без 1С, звонков и CRM',['1С','CRM','Телефония'],['booking'],[],[]],
  ]) {
    assert.deepEqual(excludedSystems(problem),refused,problem);
    assert.deepEqual(detectTopics(problem),topics,problem);
    assert.deepEqual(cards(rankCompanies({problem})),expected,problem);
    const client=await localApp(t);
    await client.turn('say',problem);
    const result=await client.turn('match');
    assert.deepEqual(cards(result.matches),expected);
    for (const card of result.matches) assert.deepEqual(card.criteria.flatMap(c=>c.system ? [c.system] : []),systems);
    assert.deepEqual((await imported(t,result)).matches,result.matches);
  }
});

test('Парное «ни» исключает обе системы и остаётся в копируемом брифе',async t=>{
  const refusal='Не хотим ни 1С, ни звонков';
  assert.deepEqual(excludedSystems(refusal),['1С','Телефония']);
  const client=await localApp(t);
  await client.turn('say','Нужна онлайн-запись через сайт');
  const before=await client.turn('say',refusal);
  assert.equal(before.field,'business');
  assert.equal(before.brief.business,undefined);
  assert.deepEqual(visibleRefusals(before),['1С','Телефония']);
  const match=await client.turn('match');
  assert.deepEqual(match.matches,[]);
  assert.deepEqual((await imported(t,before)).matches,match.matches);
  assert.deepEqual((await imported(t,match)).matches,match.matches);
});

test('Цель с «чтобы» сохраняет отказ, а прежний отменённый план не восстанавливает 1С',async t=>{
  const purpose='Нужно переносить накладные, чтобы сотрудники работали без 1С.';
  assert.deepEqual(excludedSystems(purpose),['1С']);
  assert.deepEqual(rankCompanies({problem:purpose}),[]);
  const client=await localApp(t);
  await client.turn('say',purpose);
  const result=await client.turn('match');
  assert.deepEqual(result.matches,[]);
  assert.deepEqual((await imported(t,result)).matches,[]);

  const cancelled='Планировали внедрить 1С, но отказались.';
  assert.deepEqual(detectTopics(cancelled),[]);
  const history=await localApp(t);
  await history.turn('say','Нужно переносить накладные без 1С');
  await history.turn('say','Услуги');
  const before=await history.turn('say',cancelled);
  assert.equal(before.field,'goal');
  assert.deepEqual(visibleRefusals(before),['1С']);
  const matched=await history.turn('match');
  assert.deepEqual(matched.matches,[]);
  assert.deepEqual((await imported(t,before)).matches,matched.matches);
});

test('Сокращённые моделью задача и инструменты сохраняют направления и баллы в копиях',async t=>{
  for (const [problem,facts,topics,expected,hasSchedule] of [
    ['Нужен бот без WhatsApp, Telegram нужен обязательно.',{problem:'Нужен бот без WhatsApp',tools:'Telegram'},
      ['messages'],[['m11',78],['m15',22]],false],
    ['Нужен ИИ-ассистент для поддержки 24/7 в Telegram.',{problem:'Нужен ИИ-ассистент для поддержки'},
      ['knowledge'],[['m11',64]],true],
  ]) {
    const client=await localApp(t,{persist:true,cloudFetch:async()=>completed(JSON.stringify(extraction({facts})))});
    const before=await client.turn('say',problem);
    assert.equal(before.mode,'yandex');
    assert.equal(before.stage,'intake');
    assert.match(before.brief.problem,/Telegram/u);
    if (hasSchedule) assert.match(before.brief.problem,/24\/7/u);
    const earlyCopy=await imported(t,before);
    const result=await client.turn('match');
    assert.deepEqual(result.topicIds,topics);
    assert.deepEqual(cards(result.matches),expected);
    assert.deepEqual(earlyCopy.matches,result.matches);
    const restored=await client.restart();
    assert.deepEqual(restored.matches,result.matches);
    assert.deepEqual((await imported(t,restored)).matches,result.matches);
    assert.ok(result.matches.every(card=>card.criteria.some(c=>c.system==='Telegram')));
    assert.ok(result.matches.every(card=>card.criteria.some(c=>c.feature==='alwaysOn')===hasSchedule));
  }
});

test('Упоминание исправного Wi-Fi при жалобе на АТС не добавляет сетевой подбор',async t=>{
  for (const [problem,quote] of [
    ['У нас Wi-Fi работает, а АТС не работает.','АТС не работает'],
    ['Wi-Fi работает без проблем, но не работает АТС.','не работает АТС'],
    ['Wi-Fi работает отлично, но не работает АТС.','не работает АТС'],
    ['У нас Wi-Fi работает по-прежнему, но не работает АТС.','не работает АТС'],
  ]) {
    assert.deepEqual(detectTopics(problem),['pbx']);
    assert.deepEqual(rankCompanies({problem}),[]);
    const client=await localApp(t,{cloudFetch:async()=>completed(JSON.stringify(extraction({
      facts:{problem},needs:[{id:'pbx',quote}],
    })))});
    assert.equal((await client.turn('say','Сохранить интеграции. '+problem)).mode,'yandex');
    const result=await client.turn('match');
    assert.deepEqual(result.topicIds,['pbx']);
    assert.deepEqual(result.matches,[]);
  }
  assert.deepEqual(detectTopics('У нас есть Wi-Fi, но он не работает.'),['network']);
  assert.deepEqual(detectTopics('Wi-Fi работает с перебоями.'),['network']);
});

test('Отрасль распознаётся с начала слова, а не внутри глагола «хотели»',async t=>{
  const problem='Хотели бы внедрить 1С';
  assert.equal(industryLabel(problem),'');
  assert.equal(industryLabel('В отеле нужна автоматизация'),'Гостиницы');
  const client=await localApp(t);
  const before=await client.turn('say',problem);
  assert.equal(before.brief.business,undefined);
  const result=await client.turn('match');
  assert.deepEqual(cards(result.matches),[['m10',78]]);
  assert.equal(catalogInfo.memberCount,22);
  assert.equal(catalogInfo.profileCount,24);
});

test('В цитате сохраняется масштаб числа и каждая масштабированная граница диапазона',()=>{
  for (const [budget,partial] of [
    ['100 тысяч рублей',['100']],
    ['1,5 млн рублей',['1,5','5 млн рублей']],
    ['от 50 тысяч до 100 тысяч рублей',['50','50 тысяч','100','100 тысяч рублей','до 100 тысяч рублей']],
    ['50 тыс. евро',['50']],
  ]) {
    const text='Бюджет '+budget;
    assert.equal(validateExtraction(extraction({facts:{budget}}),text).facts.budget,budget);
    for (const value of partial) assert.deepEqual(validateExtraction(extraction({facts:{budget:value}}),text).facts,{},text+' → '+value);
  }
});
