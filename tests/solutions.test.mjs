import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {documents} from '../lib/knowledge.mjs';
import {analyze,companyServices,solution,pricing,supplierReply} from '../lib/solutions.mjs';
import {members} from '../lib/matching.mjs';
import {newInterview,findMatches,importBrief} from '../lib/interview.mjs';
import {intakeTurn} from '../lib/router.mjs';
import {fieldNames,say} from '../lib/dialogue.mjs';
import {digest} from '../lib/deal-files.mjs';
import {simulate,trialText} from '../public/practice.js';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const fixedDate=Date.parse('2026-12-12T10:00:00Z');

test('Карточки различают опубликованные услуги, проекты и профили без подтверждённых сайтов',()=>{
  const entries=members.map(c=>companyServices(c.id));
  assert.equal(entries.flat().length,46);
  assert.equal(entries.filter(list=>list.length).length,19);
  assert.equal(companyServices('private-test').length,0);
  assert.ok(entries.flat().every(e=>e.source.startsWith('https://')&&e.fact&&e.title));
  assert.match(companyServices('m12').find(s=>s.serviceId==='m12-neurodoc').scope,/разные суммы/);
  assert.equal(companyServices('m11').find(s=>s.serviceId==='m11-reports').kind,'Пример проекта');
});

function task(problem){
  const s={...newInterview(),language:'ru',guided:true};
  const text=[say('ru','title'),...Object.entries(fieldNames('ru')).map(([k,v])=>v+' — '+(k==='problem'?problem:say('ru','unknown')))].join('\n');
  assert.equal(importBrief(s,text,{editing:true}),true);
  return s;
}
test('Прайс привязан к конкретной услуге и перестаёт действовать без перепроверки',()=>{
  const keys=documents.filter(d=>pricing(d.serviceId,fixedDate)).map(d=>d.serviceId).sort();
  assert.deepEqual(keys,['dk-avanta-wifi','m1-training','m10-ecm','m10-trade','m3-outbound','m3-voice']);
  assert.equal(pricing('m3-voice',fixedDate).items[0].value,'14 990 ₽');
  assert.equal(pricing('m10-trade',fixedDate).items[0].value,'10 000 ₽');
  assert.equal(pricing('m10-trade',fixedDate).work.items[0].value,'4 050 ₽ за час без НДС');
  assert.equal(pricing('m10-ecm',fixedDate).work.items[1].value,'3 780 ₽ за час без НДС');
  assert.equal(pricing('m3-voice',fixedDate).work,null);
  assert.equal(pricing('m10-ecm',fixedDate).items[0].value,'327 100 ₽');
  assert.equal(pricing('m1-training',fixedDate).items[0].value,'от 10 000 ₽');
  assert.equal(pricing('dk-avanta-wifi',fixedDate).items[0].value,'150 ₽ в сутки');
  assert.equal(pricing('m3-voice',fixedDate+91*86400000),null);
  for(const id of ['m11-reports','m15-crm','private-test','m12-neurodoc','m10-telephony'])assert.equal(pricing(id,fixedDate),null);
});
test('Подбор использует точный источник компании и различает лицензии, связь и CRM',()=>{
  for(const [text,expected] of [
    ['Пропускаем входящие звонки, нужен голосовой помощник','m3-voice'],
    ['Хочу получать заявки с сайта в CRM','m15-crm'],
    ['Нужен Wi-Fi для гостей кафе','dk-avanta-wifi'],
    ['Настроить 1С:Документооборот для согласования договоров','m10-ecm'],
    ['Внедрить торговый учет и сверку остатков на складе в 1С','m10-trade'],
    ['Обучение сотрудников работе с Excel','m1-training'],
    ['Нам нужен ИИ помощник для подготовки отчётов','m11-reports']
  ]){
    const s=task(text),match=findMatches(s)[0];
    const result=solution(match,s,analyze(s));
    assert.equal(result.serviceId,expected,text);
    const doc=documents.find(d=>d.serviceId===expected);
    assert.equal(new URL(result.source).origin,new URL(doc.url).origin);
    assert.equal(doc.companyId,match.id);
    assert.ok(result.fact&&result.step&&result.scope);
  }
  const s=task('Нужно внедрить Битрикс24 для заявок');
  const reply=supplierReply(s,findMatches(s),'Сколько стоит внедрение у ConvertMe?');
  assert.match(reply,/ConvertMe.*нет/);
  assert.doesNotMatch(reply,/₽|тыс\.|Пятый Элемент/);
  assert.match(supplierReply(s,findMatches(s),'Какая цена у Айти Спектр?'),/нет в текущем подборе/);
});
test('Платёж в CRM и расходы на производство — разные показатели, контекст сохраняется до подбора',async()=>{
  const s={...newInterview(),language:'ru',guided:true};
  for(const line of ['Мы продаём сувениры','Не понимаю, куда уходят деньги в CRM','Клиент оплатил, а в CRM сумма меньше',
    'Чаще у заказов с печатью и упаковкой','Нужна помощь с отчётом','Да, подберите исполнителя'])await intakeTurn({},s,line);
  assert.equal(s.stage,'results');
  assert.match(s.brief.problem,/CRM сумма меньше/);
  assert.match(s.brief.problem,/печатью и упаковкой/);
  assert.match(s.brief.business,/сувенир/);
  assert.match(s.brief.goal,/фактической оплатой/);
  assert.match(analyze(s).automation,/группиров|сгруппиров/);
  assert.deepEqual(findMatches(s).map(c=>c.id),['m15','m11']);
  assert.ok(!analyze(task('Нужна CRM для заявок')).gap);
});
test('В клиентском API проверяемый ответ не меняет подбор, код теста сохраняет конкретные детали',async t=>{
  const code=randomUUID();
  const {browser,sent}=await setup(t,0,{name:'Тестовая компания',digest:digest(code),address:'test@example.invalid'});
  const api=browser(),init=await api('session');
  let revision=0;
  const ask=(action,text,brief)=>api('turn',{action,text,brief,revision:revision++,chatId:init.chatId,requestId:randomUUID(),dialogue:'guided',language:'ru'});
  const start=await ask('edit','',{problem:'Пропускаем входящие звонки, нужен голосовой помощник'});
  const follow=await ask('consult','Сколько стоит?');
  assert.deepEqual(follow.brief,start.brief);
  const entry=follow.matches[0].solution;
  assert.equal(entry.serviceId,'m3-voice');
  if(entry.rate)assert.ok(follow.messages.at(-1).text.includes(entry.rate.items[0].value));
  else assert.doesNotMatch(follow.messages.at(-1).text,/₽/);
  const next=await api('new',{chatId:init.chatId});
  init.chatId=next.chatId;revision=0;
  await ask('say','Не понимаю, куда уходят деньги в CRM');
  await ask('say','Оплата есть, но в CRM сумма меньше');
  await ask('say','Чаще там, где есть печать и упаковка');
  const order=await ask('say',code);
  assert.ok(order.analysis.gap);
  assert.equal(order.assessment.plan,'reconcile');
  assert.equal(simulate('reconcile','check').filter(row=>row.done).length,3);
  assert.match(trialText({...order,trial:true}),/Затраты на заказ учитывать отдельно/);
  assert.equal(order.testPartner.name,'Тестовая компания');
  assert.match(order.dealBrief.problem,/печатью и упаковкой/);
  assert.match(order.dealBrief.goal,/платежи с заказами/);
  assert.equal(sent.length,0);
});
