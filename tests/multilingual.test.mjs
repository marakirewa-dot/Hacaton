import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {createGateway} from '../lib/gateway.mjs';
import {detectTopics} from '../lib/matching.mjs';
import {cleanMessage} from '../lib/interview.mjs';
import {languages} from '../lib/language.mjs';
import {say} from '../lib/dialogue.mjs';
import {cases} from './multilingual-cases.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

async function session(t,fetcher=null) {
  const app=createApp({env:fetcher?{YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'test'}:{AI_OFFLINE:'1'},
    cloudFetch:fetcher||(()=>assert.fail('unexpected cloud call')),dbPath:':memory:',smtp:null});
  app.listen(0,'127.0.0.1');await once(app,'listening');
  t.after(()=>new Promise(done=>app.close(done)));
  const origin='http://127.0.0.1:'+app.address().port;
  const r=await fetch(origin+'/api/session');
  const cookie=r.headers.get('set-cookie').split(';')[0];
  let state=await r.json();
  return async (text='',action='say',extra={})=>{
    const response=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
      body:JSON.stringify({chatId:state.chatId,requestId:randomUUID(),revision:state.revision,action,text,...extra})});
    assert.equal(response.status,200);
    state=await response.json();
    assert.equal(state.receipts.length,0);
    return state;
  };
}
for(const [i,lang] of languages.entries()) {
  test('Уточнение письма, быстрый ответ и повторный подбор без облака · '+lang,async t=>{
    const turn=await session(t,async()=>assert.fail('remote request'));
    const statement=cases.find(row=>row[0].startsWith('clarify,'))[i+1];
    const start=await turn(statement);
    assert.equal(start.language,lang);
    assert.equal(start.messages.at(-1).text,say(lang,'lost'));
    const intake=await turn('2');
    assert.deepEqual(intake.topicIds,['mail']);
    assert.equal(intake.language,lang);
    assert.equal(intake.mode,'script');
    const chosen=await turn('','match');
    assert.equal(chosen.matches[0].id,'m10');
    const edited=await turn('','edit',{language:lang,brief:{problem:cases[2][i+1],business:'B2B',companyId:'m12'}});
    assert.equal(edited.language,lang);
    assert.equal(edited.stage,'results');
    assert.deepEqual(edited.topicIds,['mailRouting']);
    assert.deepEqual(edited.matches,[]);
    assert.equal(edited.messages.at(-1).text,say(lang,'routingGap'));
    assert.equal(edited.brief.companyId,undefined);
    const saved=edited.messages.at(-2).text;
    const updated=await turn(saved,'consult');
    assert.deepEqual(updated.brief,edited.brief);
  });
}
test('Детали запроса отличают почту от МФЦ и телефонию от записи клиентов',()=>{
  assert.deepEqual(detectTopics('Нужна общая очередь писем, ответственные и напоминания'),['mailRouting']);
  assert.deepEqual(detectTopics('Теряются письма на почте'),[]);
  assert.deepEqual(detectTopics('В первую очередь хотим учёт товаров'),['stock']);
  assert.deepEqual(detectTopics('Письма попадают в спам на корпоративном сервере'),['mailServer']);
  assert.deepEqual(detectTopics('Надо настроить АТС, входящие звонки прерываются'),['pbx']);
  assert.deepEqual(detectTopics('Necesitamos servicios para edificios'),[]);
  assert.deepEqual(detectTopics('Stock management with our existing database'),['stock']);
  assert.deepEqual(detectTopics('Necesitamos una aplicación móvil este mes'),['mobile']);
  assert.deepEqual(detectTopics('MES für die Fertigung'),['mes']);
  assert.deepEqual(detectTopics('Нужен джи пи эс для автопарка'),['fleet']);
});
test('Короткие ответы сохраняют язык, контакты и ключи скрыты, приветствие не заполняет бриф',async t=>{
  const turn=await session(t);
  const a=await turn('Bonjour !');
  assert.equal(a.language,'fr');assert.deepEqual(a.brief,{});
  const b=await turn('Nous avons besoin de vidéosurveillance au bureau.');
  assert.equal(b.language,'fr');assert.deepEqual(b.topicIds,['video']);
  const c=await turn('🏁🚘!?');
  assert.deepEqual(c.brief,b.brief);assert.equal(c.field,b.field);
  const d=await turn('  +49 30 12345678, abc@example.test  ');
  assert.doesNotMatch(JSON.stringify(d),/12345678|abc@example/);
  assert.equal(d.language,'fr');
  assert.equal(cleanMessage('Contact +33 1 23 45 67 89'),'Contact [телефон]');
});
test('Лимит облака, восстановление после 429 и изоляция покупателей',async()=>{
  let t=0,n=0;
  const gate=createGateway(async()=>new Response(null,{status:++n===3?429:200}),
    {now:()=>t,perClient:1,perMinute:3,limit:2});
  await gate('a')();
  await assert.rejects(gate('a')(),/budget/);
  await gate('b')();await gate('c')();
  await assert.rejects(gate('d')(),/busy/);
  t=65000;await gate('a')();assert.equal(n,4);
  let release;
  const waiting=createGateway(()=>new Promise(r=>{release=r;}),{limit:1});
  const p=waiting('a')();
  await assert.rejects(waiting('b')(),/busy/);
  release(new Response(null));await p;
});
test('При сбое модели сложный запрос сохраняется и доходит до исполнителя по правилам',async t=>{
  let calls=0;
  const turn=await session(t,async()=>{calls++;throw Error('timeout');});
  const state=await turn('У нас салон, пропускаем звонки клиентов. Хотим, чтобы помощник записывал на свободное время и отправлял запись в действующую систему.');
  assert.equal(state.mode,'fallback');
  const answer=await turn('','match');
  assert.equal(answer.matches[0].id,'m3');
  assert.equal(calls,1);
});
test('Распознавание в браузере выбирает язык, не дублирует текст, позднее событие не меняет другой диалог',()=>{
  const code=readFileSync(new URL('../public/dictation.js',import.meta.url),'utf8');
  for(const [language,region] of Object.entries({ru:'ru-RU',en:'en-US',fr:'fr-FR',de:'de-DE',es:'es-ES'})){
    let speech;
    class Recognition {
      constructor(){speech=this;}
      start(){} stop(){} abort(){}
    }
    const el=()=>({setAttribute(){},addEventListener(e,cb){this[e]=cb;},classList:{remove(){}}});
    const mic=el(),messages=[];
    const context={window:{SpeechRecognition:Recognition,addEventListener(){}},navigator:{},setTimeout,clearTimeout};
    runInNewContext(code,context);
    const controls=context.setupDictation({mic,options:el(),offline:el(),lang:()=>language,t:x=>x,
      feedback(){},insert:(msg,lang)=>messages.push([msg,lang]),available:()=>true});
    mic.click();assert.equal(speech.lang,region);
    speech.onresult({results:[[{transcript:'First'}]]});
    speech.onresult({results:[[{transcript:'First'}],[{transcript:'part'}]]});
    assert.equal(messages.length,0);speech.onend();
    assert.deepEqual(messages,[['First part',language]]);
    mic.click();controls.abort();speech.onresult({results:[[{transcript:'stale'}]]});speech.onend();
    assert.equal(messages.length,1);
  }
});
test('Можно отменить выбор языка до старта микрофона и отклонить слишком большой файл до загрузки модели',()=>{
  const code=readFileSync(new URL('../public/dictation.js',import.meta.url),'utf8');
  let started=0,pick=null,lang='ru',status='';
  class Recognition {start(){started++;} abort(){}}
  const context={window:{SpeechRecognition:Recognition,addEventListener(){}},navigator:{},setTimeout,clearTimeout};
  runInNewContext(code,context);
  const el=()=>({setAttribute(k,v){this[k]=v;},addEventListener(k,v){this[k]=v;},classList:{remove(){}}});
  const mic=el();
  const controls=context.setupDictation({mic,options:el(),offline:el(),lang:()=>lang,t:x=>x,
    feedback:msg=>status=msg,available:()=>true,chooseSpeechLanguage:cb=>pick=cb});
  controls.file({size:6*1024*1024+1});
  assert.equal(status,'audioLimit');
  assert.equal(pick,null);
  mic.click();assert.equal(started,0);
  pick=null;mic.click();assert.equal(started,0);
  lang='es';controls.refresh();pick();
  assert.equal(mic['data-language'],'ES');assert.equal(started,1);
  controls.abort();
});
