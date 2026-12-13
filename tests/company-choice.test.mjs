import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {members} from '../lib/matching.mjs';
import {digest} from '../lib/deal-files.mjs';
import {companyIntent} from '../lib/company-choice.mjs';
import {recoverChoice} from '../lib/selection-turn.mjs';
import {newInterview,findMatches,showMatches} from '../lib/interview.mjs';
import {advise} from '../lib/advisor.mjs';

process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const code=randomUUID();
const privateConfig={name:'Мара Хоум',address:'qa@example.invalid',digest:digest(code)};
const task='У меня магазин. Сверяем остатки вручную, и цифры часто расходятся.';
const change='Я НЕ ХОЧУ РАБОТАТЬ С "ПОРТАЛ-ЮГ", ХОЧУ С АВАНТА ТЕЛЕКОМ ОБЩАТЬСЯ';
const names=s=>s.matches.map(m=>m.id);
const answer=s=>s.messages.at(-1).text;
async function shop(t){
  const {browser,sent,admin}=await setup(t,0,privateConfig);
  const api=browser();
  let state=await api('session');
  const send=async text=>{
    const {chatId,revision,stage}=state;
    state=await api('turn',{action:stage==='results'?'consult':'say',text,language:'auto',dialogue:'guided',chatId,revision,requestId:randomUUID()});
    return state;
  };
  const start=await send(task);
  assert.equal(start.canMatch,false);
  for(const answer of ['В программе больше, чем на полке','В 1С','При пересчёте','150 позиций в день','Да, так подойдёт'])await send(answer);
  const first=await send('Пока без суммы и даты');
  assert.equal(first.canMatch,true);
  assert.equal(first.stage,'intake');
  return {api,send,sent,admin,first};
}

test('Выбор по названию для всех участников, в том числе с разными пробелами и тире',()=>{
  for(const company of members){
    for(const text of [company.name,'Дай мне компанию «'+company.name.toLowerCase()+'»','Хочу общаться с '+company.name.replace(/[ -]/g,'‑').toUpperCase()]){
      assert.equal(companyIntent(text)?.id,company.id,text);
    }
  }
  for(const text of [change,'Не Портал Юг, а Аванта-Телеком','Хочу с Авантой Телеком, а не с Портал-Юг',
    'Вместо Портал Юг выбери Аванта–Телеком','Аванта Телеком вместо Портал-Юг']){
    const intent=companyIntent(text);
    assert.equal(intent.id,'dk-avanta',text);
    assert.deepEqual(intent.refused,['m10'],text);
  }
  for(const text of ['Мы работали с Портал-Юг','Сколько стоит у Аванта-Телеком?','Сравни Портал Юг и Аванта Телеком',
    'Что предлагает Аванта-Телеком?','Нужна компания для сверки остатков','Я не хочу работать с 1С','Нужно подключить АТС'])
    assert.equal(companyIntent(text),undefined,text);
  assert.equal(companyIntent('Выбираю Портал-Юг или Аванта Телеком').ask,'multiple');
});

test('Повтор диалога магазина — чат меняет адресата, не подменяет задачу, исключает отвергнутого участника',async t=>{
  const {api,send,first,sent}=await shop(t);
  for(const line of ['дай мне компанию "мара-хоум"','Что спросить у исполнителя?','Дай мне компанию "Мара Хоум"']){
    const s=await send(line);
    assert.equal(s.selectionPrompt,'code');assert.equal(s.testPartner,null);
    assert.deepEqual(names(s),[]);assert.match(answer(s),/код/);
    assert.doesNotMatch(answer(s),/Портал-Юг/);assert.deepEqual(s.brief,first.brief);
    if(line.startsWith('Что'))assert.match(answer(s),/товар|остат/);
  }
  for(const line of ['Я не хочу с ними говорить, хочу с "Аванта-телеком"','Что ты такой глупенький друг.',change,
    'Что спросить у исполнителя?','Сколько стоит у Аванта-Телеком?']){
    const s=await send(line);
    assert.deepEqual(names(s),['dk-avanta']);assert.equal(s.preferredCompany,'dk-avanta');
    assert.match(answer(s),/Аванта Телеком/);assert.doesNotMatch(answer(s),/Портал|₽/);
    assert.deepEqual(s.brief,first.brief);assert.deepEqual(s.dealBrief,first.brief);
    assert.equal(s.matches[0].score,null);assert.equal(s.matches[0].matchMethod,'requested');
    assert.equal(s.matches[0].solution.rate,undefined);
    assert.match(s.matches[0].plainSummary,/остатков.*не подтверждена/);
    assert.equal(s.market,undefined);assert.equal(s.alternatives,undefined);
  }
  const reload=await api('session');
  assert.equal(reload.excludedCount,1);assert.deepEqual(names(reload),['dk-avanta']);
  const back=await send('Вернуться к подбору');
  assert.ok(!names(back).includes('m10'));
  assert.doesNotMatch(answer(back),/Портал/);
  assert.ok(![...back.market?.cards||[],...back.alternatives||[]].some(m=>m.name==='Портал-Юг'));
  const reconsider=await send('Передумал, верни Портал Юг');
  assert.deepEqual(names(reconsider),['m10']);assert.equal(reconsider.excludedCount,0);
  assert.ok(reconsider.matches[0].score>0);assert.equal(sent.length,0);
  const fresh=await api('new',{chatId:reconsider.chatId});
  assert.equal(fresh.excludedCount,0);assert.equal(fresh.preferredCompany,undefined);
});
test('Местоимение относится к предложенной компании, отказ действует и после правки сроков',async t=>{
  const {send,first}=await shop(t);
  assert.equal(names(await send('Покажи компании'))[0],'m10');
  const other=await send('Я не хочу с ними говорить');
  assert.deepEqual(other.brief,first.brief);assert.equal(other.excludedCount,1);
  assert.equal(names(other).includes('m10'),false);
  const later=await send('Срок за 2 недели');
  assert.ok(!names(later).includes('m10'));assert.doesNotMatch(answer(later),/Портал/);
  const q=await send('Дай компанию «Нет Такой Фирмы»');
  assert.equal(q.selectionPrompt,'unknown');assert.equal(q.preferredCompany,undefined);assert.deepEqual(names(q),[]);
});
test('Закрытая компания требует код и согласие даже после выбора по имени',async t=>{
  const {api,send,sent,first}=await shop(t);
  const prompt=await send('Хочу с Мара-Хоум');
  const order={chatId:prompt.chatId,companyId:'private-test',consent:true,partnerConsent:true,brief:task,name:'Тест'};
  await api('leads',{...order,revision:prompt.revision},409);
  const invalid=randomUUID();
  await api('turn',{action:'consult',text:invalid,chatId:first.chatId,revision:prompt.revision,requestId:randomUUID()},422);
  assert.ok(!JSON.stringify(await api('session')).includes(invalid));
  const opened=await send(code);
  assert.equal(opened.testPartner.name,privateConfig.name);assert.equal(opened.selectionPrompt,undefined);
  assert.deepEqual(opened.brief,first.brief);
  for(const secret of [code,privateConfig.address,privateConfig.digest])assert.ok(!JSON.stringify(opened).includes(secret));
  assert.equal(sent.length,0);
});
test('Справка о компании не подменяет сделанный выбор и не меняет задачу',async t=>{
  const {first,send}=await shop(t);
  const chosen=await send('Хочу работать с «Портал-Юг»');
  const info=await send('Что предлагает Аванта-Телеком?');
  assert.deepEqual(names(info),names(chosen));assert.equal(info.preferredCompany,'m10');
  assert.match(answer(info),/Аванта Телеком/);assert.match(answer(info),/Wi-Fi/);
  assert.deepEqual(info.brief,first.brief);
});
test('При смене адресата прежняя карточка не отправляется, без партнёра доступна только демонстрация',async t=>{
  const {api,send,sent,first}=await shop(t);
  const old=await send('Покажи компании');
  const current=await send(change);
  assert.match(answer(current),/деморежим/);
  const lead={chatId:first.chatId,companyId:'m10',consent:true,brief:task,name:'Тест'};
  for(const revision of [old.revision,current.revision])await api('leads',{...lead,revision},409);
  assert.equal(sent.length,0);
  const pending=await api('leads',{...lead,companyId:current.preferredCompany,revision:current.revision});
  assert.equal(pending.deal.name,'Аванта Телеком');assert.equal(sent[0].to,'sales@rtyujbvb.ru');
  const move=await send('Выбираю Портал Юг');
  assert.match(answer(move),/отзовите/);assert.equal(move.deal.id,pending.deal.id);
  assert.equal(sent.length,1);
});
test('Ранее ошибочно записанная в цель команда восстанавливает адресата и не меняет историю',async()=>{
  const s={...newInterview(),language:'ru',guided:true,brief:{problem:task,goal:change},needs:['stock']};
  s.messages.push({role:'user',text:change});showMatches(s);
  const before=structuredClone(s.messages);
  recoverChoice(s);
  assert.deepEqual(s.messages,before);assert.equal(s.brief.goal,undefined);
  assert.equal(findMatches(s)[0].id,'dk-avanta');
  const result=await advise({key:'test',folder:'test'},s,'С чего начать?',false,async()=>Response.json({output_text:'Обратитесь в Портал Юг, они идеально подходят.'}));
  assert.doesNotMatch(result.text,/Портал/);
});
