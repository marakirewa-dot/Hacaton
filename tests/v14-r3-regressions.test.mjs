import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {say} from '../lib/dialogue.mjs';
import {applyAnswer, findMatches, newInterview} from '../lib/interview.mjs';
import {localizeMatch} from '../public/match-copy.js';
import {createApp} from '../server.mjs';

const withoutTransfer='Нужно разбирать PDF из электронной почты. Перенос в учёт исключён. Без 1С.';
const withTransfer='Нужно переносить накладные из электронной почты в 1С.';
const pilotConfig={
  YANDEX_FOLDER_ID:'test',
  YANDEX_API_KEY:'synthetic',
  YANDEX_SKILLS:JSON.stringify(Object.fromEntries(
    ['brief-interview','service-routing','acrkk-match','pilot-brief']
      .map((name,i)=>[name,{id:'skill_'+i,version:'1'}]))),
};

async function pilot(t, message, draft) {
  let pilotCalls=0;
  const app=createApp({
    env:pilotConfig, dbPath:':memory:', smtp:null,
    cloudFetch:async(_url,options)=>{
      if (!JSON.parse(options.body).tools) return new Response(null,{status:503});
      pilotCalls++;
      if (!draft) return new Response(null,{status:503});
      return Response.json({status:'completed',output:[{
        type:'message',role:'assistant',content:[{type:'output_text',text:draft}],
      }]});
    },
  });
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const origin='http://127.0.0.1:'+app.address().port;
  const initial=await fetch(origin+'/api/session');
  const cookie=initial.headers.get('set-cookie').split(';',1)[0];
  const headers={origin,cookie,'content-type':'application/json'};
  let state=await initial.json();
  async function turn(action,text='') {
    const reply=await fetch(origin+'/api/turn',{method:'POST',headers,body:JSON.stringify({
      chatId:state.chatId,revision:state.revision,requestId:randomUUID(),language:'ru',action,text,
    })});
    assert.equal(reply.status,200);
    state=await reply.json();
    assert.deepEqual(state.receipts,[]);
  }
  await turn('say',message);
  assert.deepEqual(state.topicIds,['documentData']);
  await turn('match');
  assert.equal(state.stage,'results');
  await turn('pilot');
  assert.equal(pilotCalls,1);
  return {mode:state.mode,text:state.messages.at(-1).text};
}

for (const step of [
  'передачу данных из документа в учётную систему',
  'передачу данных из документа в 1С',
  'выгрузку полей в тестовую 1С',
  'извлечение полей без переноса в учёт и передачу итога в 1С',
  'передачу данных без задержки в 1С',
]) {
  test('План заменяется резервом при отклонённом назначении · '+step,async t=>{
    const draft='1. Подготовьте тестовое письмо с вложением.\n2. Проверьте '+step+
      '.\n3. Бухгалтер сверит данные с оригиналом.';
    const answer=await pilot(t,withoutTransfer,draft);
    assert.equal(answer.mode,'fallback');
    assert.match(answer.text,/извлечение полей/u);
    assert.doesNotMatch(answer.text,/перенос|уч[её]т|1[СC]/iu);
  });
}

test('План сохраняет явно исключённый перенос как условие извлечения',async t=>{
  const draft='1. Подготовьте тестовое письмо с вложением.\n2. Проверьте извлечение полей из документа без переноса в учёт.\n3. Бухгалтер сверит данные с оригиналом.';
  assert.deepEqual(await pilot(t,withoutTransfer,draft),{mode:'yandex',text:draft});
});

test('План учитывает прямой отказ от назначения с другим действием',async t=>{
  const message='Нужно разбирать PDF из электронной почты. Не передавать в 1С.';
  const draft='1. Подготовьте тестовое письмо с вложением.\n2. Проверьте обновление полей в 1С.\n3. Бухгалтер сверит данные с оригиналом.';
  const answer=await pilot(t,message,draft);
  assert.equal(answer.mode,'fallback');
  assert.doesNotMatch(answer.text,/1С/u);
});

test('План сохраняет заказанный перенос в 1С',async t=>{
  const draft='1. Подготовьте накладную из тестового письма.\n2. Проверьте перенос полей из накладной в 1С.\n3. Сравните результат с оригиналом.';
  assert.deepEqual(await pilot(t,withTransfer,draft),{mode:'yandex',text:draft});
});

test('План сохраняет локальный резерв при недоступности модели',async t=>{
  const answer=await pilot(t,withoutTransfer,null);
  assert.equal(answer.mode,'fallback');
  assert.match(answer.text,/извлечение полей/u);
  assert.doesNotMatch(answer.text,/перенос|уч[её]т|1[СC]/iu);
});

test('Чип явно исходящего обзвона локализуется и возвращается на русский',()=>{
  const state=newInterview();
  applyAnswer(state,'Нужен исходящий обзвон клиентов.');
  const original=findMatches(state)[0];
  let card=original;
  for (const [locale,label] of Object.entries({
    en:'Outgoing calls',de:'Ausgehende Anrufe',fr:'Appels sortants',es:'Llamadas salientes',ru:'Исходящий обзвон',
  })) {
    card=localizeMatch(card,locale,key=>say(locale,key));
    assert.deepEqual(card.whyList,[label]);
    const voice=card.criteria.find(criterion=>criterion.id==='voice');
    assert.equal(voice.label,label);
    assert.deepEqual(voice.source,original.criteria.find(criterion=>criterion.id==='voice').source);
    assert.equal(card.score,original.score);
  }
});
