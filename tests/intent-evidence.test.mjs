import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server.mjs';
import {applyAnswer, findMatches, labels, newInterview} from '../lib/interview.mjs';
import {rankCompanies} from '../lib/matching.mjs';
import {validateExtraction} from '../lib/yandex.mjs';

const french={
  language:'fr',
  message:'Pour le prêt de matériel, il nous faut un assistant vocal pour les appels clients et transmettre les demandes dans notre CRM. Le site internet fonctionne déjà correctement. Sa refonte sera pour plus tard. Le standard téléphonique nous convient et l’équipe restera disponible pour les demandes complexes.',
  needs:[['voice','assistant vocal pour les appels clients'],['crm','transmettre les demandes dans notre CRM']],
  background:[['web','site internet'],['pbx','standard téléphonique']],
  systems:['CRM'],
};

const firstTurns=[
  {
    language:'ru',
    message:'В пункте проката костюмов нужны электронная очередь с талонами и онлайн-запись на примерку через сайт. Телефонная АТС исправна и остаётся в работе.',
    needs:[['queue','электронная очередь с талонами'],['booking','онлайн-запись на примерку через сайт']],
    background:[['pbx','Телефонная АТС'],['voice','Телефонная АТС'],['web','через сайт']],
    systems:['Сайт'],
  },
  {
    language:'en',
    message:"At the equipment hire counter we want online appointment booking and an inventory count. We won't be commissioning a mobile app. The existing CRM is already in place.",
    needs:[['booking','online appointment booking'],['stock','an inventory count']],
    background:[['mobile','mobile app'],['crm','existing CRM']],
    systems:[],
  },
  {
    language:'de',
    message:'Beim Wasserrettungsverein brauchen wir eine Online-Schulung für neue Mitglieder. Das WLAN funktioniert problemlos. Die Entwicklung einer Handy-App ist für später vorgesehen und die Personalbeschaffung gehört nicht dazu.',
    needs:[['learning','Online-Schulung für neue Mitglieder']],
    background:[['network','WLAN'],['mobile','Entwicklung einer Handy-App'],['hiring','Personalbeschaffung']],
    systems:[],
  },
  french,
  {
    language:'es',
    message:'En la asociación vecinal queremos localizar un justificante en el buzón por el asunto. Seguiremos asignando un responsable a los correos de forma manual. La aplicación móvil no se incluye en el encargo.',
    needs:[['mail','localizar un justificante en el buzón por el asunto']],
    background:[['mailRouting','asignando un responsable a los correos'],['mobile','aplicación móvil']],
    systems:[],
  },
  {
    language:'es',
    message:'Queremos encargar a un fabricante el montaje de placas electrónicas por contrato según nuestros planos. Ya tenemos preparados los contratos y queda fuera del encargo un gestor documental.',
    needs:[['hardware','encargar a un fabricante el montaje de placas electrónicas por contrato según nuestros planos']],
    background:[['documents','los contratos'],['documents','por contrato']],
    systems:[],
  },
];

const distinct = values => [...new Set(values)].sort();
const systemsIn = cards => distinct(cards.flatMap(card=>card.criteria.map(c=>c.system).filter(Boolean)));
const wanted = entry => distinct(entry.needs.map(([id])=>id));

function extraction(entry) {
  const {message,needs,background=[]}=entry;
  const facts=Object.fromEntries(Object.keys(labels).map(field=>[field,field==='problem'?message:'']));
  return {facts,needs:[...needs,...background].map(([id,quote])=>({id,quote})),field:'business',question:'',options:[],reply:''};
}

for (const [index,entry] of firstTurns.entries()) {
  test('Активные объекты, контекст и границы цитаты · '+entry.language+' '+(index+1),()=>{
    const checked=validateExtraction(extraction(entry),entry.message,entry.language);
    for (const model of [checked,null]) {
      const state=newInterview();
      state.language=entry.language;
      applyAnswer(state,entry.message,model);
      assert.deepEqual(distinct(state.needs),wanted(entry),model?'validated turn':'local fallback');
      const cards=findMatches(state);
      assert.deepEqual(systemsIn(cards),entry.systems);
      assert.ok(cards.every(card=>card.criteria.every(c=>!c.id || wanted(entry).includes(c.id))));
    }
    assert.deepEqual(distinct(checked.needs),wanted(entry));
  });
}

test('Назначение ответственных в почте остаётся самостоятельной задачей',()=>{
  const entry={language:'es',message:'Necesitamos repartir los mensajes del buzón entre responsables y recordar quién tiene que contestar.',
    needs:[['mailRouting','repartir los mensajes del buzón entre responsables']]};
  const model=validateExtraction(extraction(entry),entry.message,entry.language);
  assert.deepEqual(model.needs,['mailRouting']);
  const state=newInterview();
  state.language=entry.language;
  applyAnswer(state,entry.message,model);
  assert.deepEqual(state.needs,['mailRouting']);
});

test('Совместимость относится к переносу накладных даже перед независимой задачей о звонках',()=>{
  for (const separator of ['. Также ', ', а также ']) {
    const problem='Нужно переносить накладные без CRM, 1С менять не будем'+separator+'пропускаем входящие звонки.';
    const state=newInterview();
    applyAnswer(state,problem);
    assert.deepEqual(distinct(state.needs),['documentData','voice']);
    assert.deepEqual(systemsIn(findMatches(state)),['1С']);
    assert.deepEqual(systemsIn(rankCompanies({problem})),['1С']);
  }
  const excluded='Нужно переносить накладные без CRM и без 1С, а также пропускаем входящие звонки.';
  assert.deepEqual(systemsIn(rankCompanies({problem:excluded})),[]);
  const withSecondIntegration='Нужно переносить накладные без CRM, 1С менять не будем. Также хотим синхронизировать заявки с Telegram.';
  assert.deepEqual(systemsIn(rankCompanies({problem:withSecondIntegration})),['1С','Telegram']);
});

test('Подтверждённые цели и запрошенная CRM сохраняются после уточнения и пересчёта HTTP',async t=>{
  const followup={
    language:'fr',
    message:'Il faut aussi suivre les stocks de consommables. Le site internet reste en service tel quel et le développement d’une application mobile est prévu pour plus tard.',
    needs:[['stock','suivre les stocks de consommables']],
    background:[['web','site internet'],['mobile','application mobile']],
  };
  const replies=new Map([french,followup].map(entry=>[entry.message,extraction(entry)]));
  const seen=[];
  const app=createApp({env:{YANDEX_API_KEY:'synthetic',YANDEX_FOLDER_ID:'synthetic'},
    dbPath:':memory:',smtp:null,cloudFetch:async(_url,options)=>{
      const input=JSON.parse(JSON.parse(options.body).input);
      seen.push(input.message);
      const draft=replies.get(input.message);
      if (!draft) return new Response(null,{status:503});
      return Response.json({status:'completed',output:[{type:'message',role:'assistant',
        content:[{type:'output_text',text:JSON.stringify(draft)}]}]});
    }});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const origin='http://127.0.0.1:'+app.address().port;
  const initial=await fetch(origin+'/api/session');
  const cookie=initial.headers.get('set-cookie').split(';',1)[0];
  const headers={origin,cookie,'content-type':'application/json'};
  let state=await initial.json();
  async function turn(action,text='',extra={}) {
    const reply=await fetch(origin+'/api/turn',{method:'POST',headers,body:JSON.stringify({
      chatId:state.chatId,revision:state.revision,requestId:randomUUID(),language:'fr',action,text,...extra,
    })});
    assert.equal(reply.status,200);
    state=await reply.json();
    assert.deepEqual(state.receipts,[]);
  }
  await turn('say',french.message);
  assert.ok(seen.includes(french.message));
  assert.deepEqual(distinct(state.topicIds),wanted(french));
  await turn('say','Location de matériel');
  assert.equal(state.field,'goal');
  await turn('say',followup.message);
  assert.ok(seen.includes(followup.message));
  assert.deepEqual(distinct(state.topicIds),['crm','stock','voice']);
  assert.equal(state.brief.problem,french.message);
  assert.match(state.brief.goal,/suivre les stocks/iu);
  await turn('match');
  const before=state.matches;
  assert.deepEqual(systemsIn(before),['CRM']);
  await turn('edit','',{brief:{...state.brief,budget:'À définir'}});
  const reopened=await (await fetch(origin+'/api/session',{headers})).json();
  assert.deepEqual(reopened.topicIds,state.topicIds);
  assert.deepEqual(reopened.matches,before);
});
