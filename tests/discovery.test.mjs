import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {currentCase} from '../lib/discovery.mjs';
import {beginRevision,newInterview,showMatches,publicInterview} from '../lib/interview.mjs';
import {intakeTurn,amendResults} from '../lib/router.mjs';

const market=JSON.parse(readFileSync(new URL('../public/ai-market.json',import.meta.url),'utf8'));
async function chat(...lines){
  const state={...newInterview(),language:'ru'};
  for(const text of lines)await intakeTurn({},state,text);
  return state;
}
function results(state){
  if(state.stage==='intake')showMatches(state,true);
  return publicInterview(state);
}

for(const scenario of market.scenarios){
  test('Исследование рынка · '+scenario.name,async()=>{
    const s=await chat(scenario.example);
    assert.equal(currentCase(s)?.id,scenario.id);
    assert.ok(s.pendingQuestion?.endsWith('?'));
    const v=results(s);
    if(!scenario.candidates.length){
      assert.ok(v.messages.at(-1).text.includes('?'));
      assert.equal(v.market,undefined);
      return;
    }
    if(scenario.id==='S03'){
      assert.equal(v.matches[0].id,'m3');
      assert.equal(v.market,undefined);
      return;
    }
    assert.equal(v.market?.id,scenario.id);
    assert.ok(v.market.cards.length>=1 && v.market.cards.length<=3);
    assert.ok(v.market.cards.some(c=>scenario.candidates.includes(c.id)));
    assert.equal(v.market.caveat,scenario.caveat);
    for(const card of v.market.cards){
      const source=market.companies.find(c=>c.id===card.id);
      assert.equal(card.source,source.offer_url);
      assert.match(card.source,/^https:\/\//);
      assert.equal(card.offer,source.offer);
      assert.equal(card.score,undefined);
      assert.ok(!v.matches.some(m=>m.id===card.id || m.name===card.name));
    }
  });
}

test('Гипотезы без подтверждённых поставщиков ведут к проверке причины',async()=>{
  for(const h of market.hypotheses){
    const state=await chat(h.problem);
    assert.equal(state.pendingQuestion,h.root_cause_checks[0]);
    const v=results(state);
    assert.equal(v.market,undefined);
    assert.deepEqual(v.matches,[]);
    assert.ok(v.messages.at(-1).text.includes(h.non_ai_alternatives[0]));
  }
});

test('Уточнение меняет направление подбора и снимает прежний пример',async()=>{
  for(const [id,index,topic,company] of [
    ['S01',1,'crm','m15'],['S04',0,'voice','m3'],['S04',1,'booking'],
    ['S07',1,'voice','m3'],['S10',1,'stock','m10'],['S12',1,'voice','m3'],
  ]){
    const state=await chat(market.scenarios.find(c=>c.id===id).example);
    await intakeTurn({},state,state.choices[index].text);
    const v=results(state);
    assert.deepEqual(v.topicIds,[topic],id);
    assert.ok(v.matches.length>0,id);
    if(company)assert.equal(v.matches[0].id,company,id);
    assert.equal(v.market,undefined,id);
  }
});

test('Интернет-магазин и работающий сайт задают контекст для переписки',async()=>{
  const text='В интернет-магазине покупатели до оплаты по три раза спрашивают одно и то же в переписке. Сайт нас устраивает. Как с этим быть?';
  const s=await chat(text);
  assert.match(s.pendingQuestion,/переписк/);
  const v=results(s);
  assert.deepEqual(v.topicIds,['messages']);
  assert.equal(v.matches[0].id,'m11');
});

test('При смене приоритета остаётся только исходящий обзвон',async()=>{
  const s=await chat('Пропускаем звонки','Клиника','А зачем вам это знать?','Пока не знаю','Всё делаем вручную','Пока не знаю',
    'Стоп, входящие звонки у нас уже наладились. Теперь надо по вечерам обзванивать записанных на завтра пациентов и подтверждать визиты. Кого можете предложить?');
  assert.equal(s.stage,'results');
  assert.equal(s.brief.business,'Клиника');
  assert.equal(publicInterview(s).matches[0].criteria[0].label,'Исходящий обзвон');
  assert.doesNotMatch(s.messages.at(-1).text,/горячей линии|оба направления/);
});

test('Коррекция под карточками, снятое направление, бюджет и пересмотр срока',async()=>{
  const s=await chat('Нужен прогноз спроса');
  assert.equal(results(s).market.id,'S10');
  assert.equal(await amendResults({},s,'Прогноз спроса больше не нужен, нужна сверка остатков на складе'),true);
  assert.equal(publicInterview(s).matches[0].id,'m10');
  assert.equal(publicInterview(s).market,undefined);
  assert.equal(await amendResults({},s,'Как проверить исполнителя?'),false);
  assert.equal(await amendResults({},s,'Бюджет до 150 000 рублей'),true);
  assert.match(s.brief.budget,/150/);
  beginRevision(s);
  await intakeTurn({},s,'Срок до конца месяца');
  assert.match(s.brief.timing,/конца месяца/);
  assert.match(s.brief.budget,/150/);
  assert.equal(publicInterview(s).matches[0].id,'m10');
  assert.equal(publicInterview(s).market,undefined);
});

test('Можно продолжить подбор в чате под пустым результатом',async()=>{
  const s=await chat('Трудно вести дела');
  assert.deepEqual(results(s).matches,[]);
  assert.equal(await amendResults({},s,'Клиенты не могут дозвониться'),true);
  assert.equal(publicInterview(s).matches[0].id,'m3');
});

test('Для неявок уточняем способ напоминания, включая свободный ответ под подбором',async()=>{
  const s=await chat('Клиенты записываются, а потом не приходят');
  assert.match(s.pendingQuestion,/визит/);
  assert.deepEqual(results(s).matches,[]);
  assert.equal(await amendResults({},s,'Хотим напоминать по телефону'),true);
  assert.deepEqual(s.needs,['voice']);
  assert.equal(publicInterview(s).matches[0].criteria[0].label,'Исходящий обзвон');
});

test('Извлечение полей из изображений ведёт к подтверждённому предложению по этой операции',async()=>{
  const s=await chat('Нужно извлекать поля из изображений документов');
  const v=results(s);
  assert.equal(v.market.priority,true);
  assert.equal(v.market.cards[0].id,'R33');
  assert.match(v.messages.at(-1).text,/изображений/);
});

test('Номер предложенного варианта обрабатывается локально с сохранением реплики',async()=>{
  const s=await chat('Я не знаю с чего начать','1');
  assert.equal(s.messages.filter(m=>m.role==='user').at(-1).text,'1');
  assert.ok(s.needs.includes('messages'));
});
