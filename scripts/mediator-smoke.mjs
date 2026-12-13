// Explicit, opt-in AI Studio smoke test. Uses only synthetic practice data.
// No mail and no persistent database. Can also check a deployed /mediator.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {createApp} from '../server.mjs';
import {withLocalAI} from '../lib/windows-ai.mjs';
const live=process.argv.includes('--live');
const env=withLocalAI(process.env);
if(!live&&(!env.YANDEX_API_KEY||!env.YANDEX_FOLDER_ID))throw Error('Для облачной проверки настройте AI Studio.');
const server=live?null:createApp({dbPath:':memory:',smtp:null,env:{DEAL_DEMO:'1',DEAL_AI_MANAGER:'1',
  MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex'),
  YANDEX_FOLDER_ID:env.YANDEX_FOLDER_ID,YANDEX_API_KEY:env.YANDEX_API_KEY}});
if(server){server.listen(0,'127.0.0.1');await once(server,'listening')}
const base=live?'https://rtyujbvb.ru':'http://127.0.0.1:'+server.address().port;
let key,r;
async function act(op,side='client',other={}){
  const t=Date.now();
  const response=await fetch(base+'/api/mediator/practice',{method:'POST',redirect:'error',
    headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({op,key,serial:r?.serial,side,...other}),signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200);
  const result=await response.json();
  if(op==='private'){
    assert.equal(result.source,'yandex');assert.match(result.answer,/SIP|распозна|реч/iu);
    console.log('Private reply ·',result.source,Date.now()-t,'ms');return;
  }
  key=result.key;r=result.deal.mediation;
  console.log(op,side,r.source,'version',r.version,'votes',r.votes.length,'ms',Date.now()-t);
}
try{
  const page=await fetch(base+'/mediator');
  assert.equal(page.status,200);assert.match(await page.text(),/Разобрать диалог/);
  await act('start');
  assert.equal(r.source,'yandex');assert.equal(r.terms.price.ref,1);
  assert.match(r.terms.duration.text,/примерно/iu);assert.equal(r.terms.scope.response.ref,3);
  assert.match(r.notes[0].text,/150 тысяч рублей.*интеграцию с CRM.*примерно за три недели/u);
  assert.equal(r.votes.length,0);assert.ok(r.checks.length);
  await act('vote');await act('vote','manager');
  assert.equal(r.history.length,1);
  await act('message','manager',{text:'Теперь за интеграцию с CRM доплата 30 тысяч рублей.'});
  assert.equal(r.source,'yandex');assert.match(r.terms.price.text,/150/);assert.match(r.terms.extra.text,/30/);
  assert.equal(r.notes.at(-1).kind,'conflict');assert.deepEqual(r.votes,[]);
  await act('message','manager',{text:'Итоговая стоимость 180 тысяч рублей. Для звонков нужны SIP-транк, STT и TTS.'});
  assert.match(r.terms.price.text,/180/);assert.match(r.history[0].terms.price.text,/150/);
  await act('private','client',{task:'explain',ref:5});
  await act('message','client',{text:'@Связка, что мы решили?'});
  assert.equal(r.notes.at(-1).kind,'answer');assert.match(r.notes.at(-1).text,/180/);
  console.log('OK · no real order created');
}finally{if(server)await new Promise(r=>server.close(r))}
