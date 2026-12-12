import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {advise} from '../lib/advisor.mjs';
import {applyAnswer, findMatches, labels, newInterview} from '../lib/interview.mjs';
import {detectTopics} from '../lib/matching.mjs';
import {validateExtraction} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

function extraction(problem, needs) {
  const facts = Object.fromEntries(Object.keys(labels).map(field=>[field,field==='problem'?problem:'']));
  return {facts, needs:needs.map(([id,quote])=>({id,quote})), field:'business', question:'', options:[], reply:''};
}

const cases = [
  ['ru','Сайт работает нормально. Нужно отзывать доступ к папкам у бывших сотрудников. Перенос базы знаний отложили.',
    ['security','отзывать доступ к папкам у бывших сотрудников'], ['knowledge','Перенос базы знаний'], ['web','Сайт']],
  ['en','We share an Outlook inbox. Each incoming request needs a named owner and a nudge before the reply deadline. Leave the mail server alone.',
    ['mailRouting','Each incoming request needs a named owner and a nudge before the reply deadline'], ['mailServer','mail server']],
  ['de','Wir möchten die Ausschussmengen je Charge protokollieren. Die Produktionslinie gehört nicht zu diesem Auftrag.',
    ['mes','die Ausschussmengen je Charge protokollieren'], ['factory','Die Produktionslinie']],
  ['fr','Il faut comparer les devis puis préparer les bons de commande. On garde le suivi du stock actuel.',
    ['procurement','comparer les devis puis préparer les bons de commande'], ['stock','suivi du stock']],
  ['es','Necesitamos automatizar la iluminación del pasillo. Nada de sitio web, automatización industrial ni cámaras de seguridad.',
    ['building','automatizar la iluminación del pasillo'], ['web','sitio web'],
    ['factory','automatización industrial'], ['video','cámaras de seguridad']],
];

for (const [language,message,primary,...refused] of cases) {
  test('Цитата подтверждает услугу, фон и отказ не попадают в карточки · '+language,()=>{
    const [id,quote]=primary;
    const model=extraction(quote,[primary,...refused,['network',quote]]);
    const verified=validateExtraction(model,message,language);
    assert.deepEqual(verified.needs,[id]);
    const state=newInterview();
    state.language=language;
    applyAnswer(state,message,verified);
    assert.deepEqual(state.needs,[id]);
    const forbidden=refused.map(([topic])=>topic);
    assert.ok(findMatches(state).every(card=>card.criteria.every(criterion=>!forbidden.includes(criterion.id))));
  });
}

test('Подтверждённое назначение писем не требует повторного распознавания названия услуги в цитате',()=>{
  const [,message,[id,quote]]=cases[1];
  assert.ok(!detectTopics(quote).includes(id));
  assert.deepEqual(validateExtraction(extraction(quote,[[id,quote]]),message,'en').needs,[id]);
  assert.deepEqual(validateExtraction(extraction('',[[id,quote]]),quote,'en').needs,[]);
});

test('Второе направление из уточнения сохраняется в подборе и после чтения сессии',async t=>{
  const first='Nous devons contrôler les stocks en fin de journée.';
  const second='Il faut aussi comparer les devis et préparer les bons de commande.';
  const app=createApp({env:{YANDEX_API_KEY:'synthetic',YANDEX_FOLDER_ID:'synthetic'},
    dbPath:':memory:',smtp:null,cloudFetch:async(_url,options)=>{
      const {message}=JSON.parse(JSON.parse(options.body).input);
      assert.equal(message,second);
      const answer=extraction(message,[['procurement','comparer les devis et préparer les bons de commande']]);
      return Response.json({status:'completed',output:[{type:'message',role:'assistant',
        content:[{type:'output_text',text:JSON.stringify(answer)}]}]});
    }});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const origin='http://127.0.0.1:'+app.address().port;
  const initial=await fetch(origin+'/api/session');
  const cookie=initial.headers.get('set-cookie').split(';',1)[0];
  const headers={origin,cookie,'content-type':'application/json'};
  let state=await initial.json();
  async function turn(action,text='') {
    const response=await fetch(origin+'/api/turn',{method:'POST',headers,body:JSON.stringify({
      chatId:state.chatId,revision:state.revision,requestId:randomUUID(),language:'fr',action,text,
    })});
    assert.equal(response.status,200);
    state=await response.json();
    assert.deepEqual(state.receipts,[]);
  }
  await turn('say',first);
  assert.deepEqual(state.topicIds,['stock']);
  await turn('say',second);
  assert.deepEqual(state.topicIds,['stock','procurement']);
  assert.equal(state.mode,'yandex');
  await turn('match');
  const saved=await (await fetch(origin+'/api/session',{headers})).json();
  assert.deepEqual(saved.topicIds,state.topicIds);
  assert.deepEqual(saved.matches.map(card=>card.id),state.matches.map(card=>card.id));
});

const settings={key:'synthetic',folder:'synthetic',model:'deepseek-v4.1-flash'};
async function pilotFallback(message, reply) {
  const state=newInterview();
  applyAnswer(state,message);
  let body;
  const result=await advise(settings,state,'Как проверить?',true,async(_url,options)=>{
    body=JSON.parse(options.body);
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',
      content:[{type:'output_text',text:reply}]}]});
  });
  assert.equal(result.mode,'fallback');
  assert.deepEqual(Object.keys(JSON.parse(body.input)),['industry','directions','examples']);
  return {text:result.text, input:JSON.parse(body.input), instructions:body.instructions};
}

test('План исходящего звонка проверяет статус существующего заказа',async()=>{
  const result=await pilotFallback('Требуется исходящим звонком подтвердить уже принятый заказ. Входящие звонки не трогаем.',
    '1. Подготовьте тестовый заказ.\n2. Проверьте, как назначается запись на время.\n3. Сравните с расписанием.');
  assert.match(result.text,/подтвердит заказ/iu);
  assert.match(result.text,/статусом каждого существующего заказа/iu);
  assert.doesNotMatch(result.text,/запис[ьи]|расписани/iu);
  assert.doesNotMatch(result.instructions,/направление звонка|изготовител|накладн|оформленн[а-я]* заказ/iu);
});

test('При изготовлении платы проверяются предприятие и пробный образец',async()=>{
  const result=await pilotFallback('Нужно контрактное производство плат по документации.',
    '1. Подготовьте запрос.\n2. Проверьте передачу контакта.\n3. Сравните список заявок.');
  assert.match(result.text,/предприятие изготовит образец/iu);
  assert.doesNotMatch(result.text,/контакт/iu);
});

test('План по документам проверяет источник и перенос только в согласованную систему',async()=>{
  const invalid='1. Подготовьте документ.\n2. Проверьте передачу контакта.\n3. Сравните результат с оригиналом.';
  const withOneC=await pilotFallback('Нужно переносить накладные из электронной почты в 1С.',invalid);
  assert.match(withOneC.text,/обычную накладную из тестового письма/u);
  assert.match(withOneC.text,/перенос в тестовую 1С/u);
  const withoutOneC=await pilotFallback('Нужно разбирать PDF из электронной почты. Перенос в учёт исключён. Без 1С.', '');
  assert.match(withoutOneC.text,/обычный входящий документ из тестового письма/u);
  assert.doesNotMatch(withoutOneC.text,/перенос|в уч[её]т|1С/iu);
});
