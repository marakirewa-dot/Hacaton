import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {applyAnswer,importBrief,newInterview,findMatches} from '../lib/interview.mjs';
import {specification,recoverIncident} from '../lib/specification.mjs';
import {detectTopics} from '../lib/matching.mjs';
import {analyze} from '../lib/solutions.mjs';
import {intakeTurn} from '../lib/router.mjs';
import {situations} from './role-cases.mjs';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const init=()=>({...newInterview(),language:'ru',guided:true});
const docs='Хочу брать суммы и даты из счетов и накладных в PDF и переносить их в 1С.';
const tickets='мне надо выдать талоны';
const slot='Клиент заранее выбирает время и получает талон';
const incident='В офисе постоянно пропадает интернет';
const choice='Да, подберите исполнителя';
async function prepareDocs(send,{conditions=true}={}){
  const start=await send(docs);
  assert.equal(start.canMatch,false);
  assert.equal(start.specification.text,'');
  assert.equal((await send(choice)).stage,'intake');
  for(const answer of ['Сканы или фото','Ввожу вручную','Показать бухгалтеру до записи','Оптовая торговля','350 в месяц'])await send(answer);
  if(conditions)return send('Пока без суммы и даты');
}
const skipped='Пока не знаю, как это точнее описать';
const document=s=>specification(s,s.brief,analyze(s),{});
test('Для каждого рабочего сценария есть исходная ситуация, результат, предметная работа и проверка',()=>{
  for(const [id,item] of Object.entries(situations)){
    const brief={problem:item.problems[0],goal:item.goals[0],tools:item.tools[0]};
    const s={...init(),brief,needs:detectTopics([brief.problem,brief.goal].join(' '))};
    const {text}=document(s);
    for(const fact of Object.values(brief))assert.ok(text.includes(fact),id+' '+fact);
    assert.match(text,/Результат — .+\n\nЧто сделать — .+\n\nКак проверить — .+/u,id);
    assert.doesNotMatch(text,/Уточнить|Возьмите один обезличенный пример|30 из 30/u,id);
  }
});
async function conversation(t){
  const {browser,sent,m,key}=await setup(t);
  const api=browser();
  let s=await api('session');
  async function send(text,action=s.stage==='intake'?'say':'consult',brief){
    return s=await api('turn',{action,text,brief,revision:s.revision,requestId:randomUUID(),language:'ru',dialogue:'guided',chatId:s.chatId});
  }
  return {api,send,sent,m,key};
}
test('Бриф и ТЗ для PDF. Пример, проверка, запрос условий и обратный импорт',async t=>{
  const {send}=await conversation(t);
  const first=await prepareDocs(send);
  const r=await send(choice);
  const {text,copy,questions}=r.specification;
  assert.equal(first.specification.text,text);
  assert.match(text,/сумму и дату с оригиналом после переноса в 1С/);
  assert.match(text,/счета и накладные в PDF/);
  assert.match(text,/Повторная загрузка|дубл/);
  assert.match(text,/Нечитаемое/);
  assert.doesNotMatch(copy,/Уточн|подберите|бюджет|сроки|стоимость|30 из 30/iu);
  assert.ok(questions.some(([,q])=>q.includes('конфигурация')));
  assert.match(text,/Сканы или фото/);
  assert.ok(!questions.some(([,q])=>q.includes('сканы')));
  assert.ok(copy.length<1800);
  const again=init();
  assert.ok(importBrief(again,copy.replace('Как проверить — ','Как проверить — Бюджет 500 рублей. ')));
  assert.equal(again.brief.problem,docs);
  assert.equal(again.brief.budget,undefined);
  assert.deepEqual(again.needs,['documentData']);
  assert.ok(findMatches(again).length);
});
test('Различаем живую очередь, предварительную запись и посторонние талоны',async t=>{
  const {send}=await conversation(t);
  let s=await send(tickets);
  assert.equal(s.canMatch,false);
  assert.match(s.messages.at(-1).text,/бронирует время/);
  s=await send(choice);
  assert.equal(s.stage,'intake');
  s=await send(slot);
  assert.equal(s.canMatch,false);
  for(const a of ['В сервисном центре','Записываем по телефону','На сайте','50','Пока без суммы и даты',choice])s=await send(a);
  assert.deepEqual(s.topicIds,['queue']);
  assert.equal(s.matches[0].id,'m12');
  assert.equal(s.matches[0].fitLevel,'partial');
  assert.match(s.specification.text,/свободные интервалы/);
  assert.match(s.specification.text,/Два клиента/);
  assert.match(s.specification.text,/старый талон недействителен/);
  assert.doesNotMatch(s.specification.text,/МФЦ|терминал|переписк/);
  const live=init();
  await intakeTurn({},live,tickets);
  await intakeTurn({},live,'2');
  for(const a of ['В сервисном центре','Живая очередь без записи','В терминале','50','Пока без суммы и даты'])await intakeTurn({},live,a);
  assert.match(document(live).text,/порядок вызова/);
  assert.doesNotMatch(document(live).text,/свободные интервалы/);
  assert.ok(!detectTopics('Распечатать гарантийный талон заранее').includes('queue'));
});
test('Позднее уточнение объёма попадает в ТЗ. Новый заказ не наследует сведения о документах',async t=>{
  const {send,api}=await conversation(t);
  await prepareDocs(send);
  await send(choice);
  const updated=await send('В месяц обрабатываем 350 счетов.');
  assert.match(updated.specification.text,/350 счетов/);
  assert.equal((await api('session')).specification.text,updated.specification.text);
  const changed=await send('Новая задача. Нужен голосовой бот для звонков, только не надо записи, нужны ответы по ассортименту.');
  assert.equal(changed.canMatch,false);
  let final=changed;
  for(const a of ['Отвечать на вопросы','Звоним в ответ позже','Магазин','20 в день','Пока без суммы и даты',choice])final=await send(a);
  assert.doesNotMatch(changed.specification.text,/350|расписани|PDF/u);
  assert.doesNotMatch(final.specification.text,/350|расписани|PDF/u);
  assert.match(final.specification.text,/источники ответов/);
});
test('Выбранная проверка не заменяет описание задачи, бюджет и условия приёмки',async t=>{
  const {send,api}=await conversation(t);
  await prepareDocs(send,{conditions:false});
  const s=await send('Бюджет до 25 000 рублей, срок 2 недели. Покажите варианты.');
  const trial=await api('turn',{action:'assessment',kind:s.assessment.kind,plan:'docs',inputs:{},revision:s.revision,requestId:randomUUID(),language:'ru',dialogue:'guided',chatId:s.chatId});
  assert.match(trial.specification.text,/25 000/);
  assert.match(trial.specification.text,/2 недели/);
  assert.match(trial.specification.text,/сумму и дату/);
  assert.match(trial.specification.text,/30 из 30/);
});
test('Сетевой сбой важнее общей категории, подробности не становятся желаемым результатом',async t=>{
  const {send}=await conversation(t);
  for(const s of [await send(skipped),await send('Переписка с клиентами')])assert.equal(s.canMatch,false);
  const prompt=await send(incident);
  assert.deepEqual(prompt.topicIds,['network']);
  let s=await send('Сразу на всех устройствах, в том числе по кабелю');
  assert.equal(s.canMatch,false);
  for(const a of ['Несколько раз за день','Касса и терминал','Перезагружаем роутер','Стройматериалы','Да, так подойдёт','Пока без суммы и даты',choice])s=await send(a);
  assert.ok(s.matches.length);
  assert.ok(s.matches.every(m=>!['m11','m15'].includes(m.id)&&m.fitLevel==='partial'));
  assert.match(s.specification.text,/Где пропадает связь — Сразу на всех устройствах/);
  assert.match(s.specification.text,/журнал замеров/);
  assert.doesNotMatch(s.specification.text,/переписка|не знаю|заменить|Желаемый результат — Сразу/iu);
  assert.deepEqual((await send('Сколько стоит?')).specification,s.specification);
  assert.deepEqual(detectTopics('Интернет работает стабильно. Нужна CRM для заявок'),['crm']);
  assert.ok(!detectTopics('Наш интернет-магазин плохо обрабатывает сообщения').includes('network'));
});
test('Старый пустой бриф восстанавливается лишь из слов клиента в рамках этой задачи',()=>{
  const s={...init(),stage:'results',needs:['messages'],brief:{problem:skipped,goal:'Переписка с клиентами'}};
  s.messages=[{role:'assistant',text:incident}];
  recoverIncident(s);
  assert.equal(document(s).text,'');
  s.messages=[{role:'user',text:incident},{role:'user',text:'Другая задача'},{role:'user',text:skipped}];
  recoverIncident(s);
  assert.equal(document(s).text,'');
  s.messages=[{role:'user',text:incident},{role:'assistant',text:'Замените роутер за 9999 рублей.'},{role:'user',text:'На всех устройствах'},{role:'user',text:choice}];
  recoverIncident(s);
  assert.deepEqual(s.needs,['network']);
  assert.match(document(s).text,/На всех устройствах/);
  assert.doesNotMatch(document(s).text,/9999/);
});
test('Короткая цитата модели сохраняет объём работ, но смена задачи и правки очищают лишнее',async()=>{
  const s=init();
  applyAnswer(s,'Вручную переносим суммы из счетов в 1С. 450 счетов в месяц. Только для тебя, пароль очень секретный.',
    {facts:{problem:'переносим суммы из счетов в 1С'},field:'goal',question:'Какие данные нужны?',needs:[]});
  assert.match(document(s).text,/450 счетов в месяц/);
  assert.doesNotMatch(document(s).text,/пароль|секретный/);
  await intakeTurn({},s,'Другая задача. Нужно настроить Wi-Fi для гостей.');
  assert.doesNotMatch(document(s).text,/450|счетов/);
});
test('К менеджеру, в письмо и вложение попадает только подтверждённое ТЗ. Пустую отписку отправить нельзя',async t=>{
  const {api,send,m,key,sent}=await conversation(t);
  await prepareDocs(send);
  const s=await send(choice);
  const payload={chatId:s.chatId,companyId:s.matches[0].id,revision:s.revision,consent:true,name:'Тест'};
  for(const brief of [skipped,'Задача — '+skipped+'\nЖелаемый результат — Переписка с клиентами','Да, подберите исполнителя',tickets]){
    await api('leads',{...payload,brief},422);
  }
  assert.equal(sent.length,0);
  const brief=s.specification.text.replace('Хочу брать','Нужно брать')+'\nВ месяц 450 документов.';
  const client=await api('leads',{...payload,brief});
  assert.equal(sent.length,1);
  assert.ok(sent[0].text.includes(brief));
  const {deal}=await m('deals',{actor:'manager',action:'enter',access:key()});
  assert.equal(deal.brief,brief);
  assert.ok(!JSON.stringify(deal).includes('Хочу брать'));
  assert.ok(!JSON.stringify(deal).includes(choice));
  const file=await m('deals',{actor:'manager',id:deal.id,action:'download',file:client.deal.files[0].id});
  assert.equal(file.toString(),brief);
});
