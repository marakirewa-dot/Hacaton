// Intentionally no target URL, production secrets, email transport or billable provider.
import {once} from 'node:events';
import {mkdtempSync, rmSync, writeFileSync, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server.mjs';
import {languages} from '../lib/language.mjs';
import {say} from '../lib/dialogue.mjs';
import {cases} from './multilingual-cases.mjs';
import assert from 'node:assert/strict';

const concurrency=Number(process.argv[2]||24);
assert(Number.isInteger(concurrency)&&concurrency>0&&concurrency<=100);
const overloaded=process.argv[3]==='--overload';
assert(process.argv.length<=4&&(!process.argv[3]||overloaded),'Usage: npm run stress -- 24 [--overload]');
const jobs=[], inputs=new Set();
for (const [i,[expected,...lines]] of cases.entries()) {
  assert.equal(lines.length,5);
  for(const [j,language] of languages.entries()) {
    const line=lines[j], [topic,company]=expected.split(',');
    const transcript=line.toLowerCase().replace(/[,!.?…]/g,'').replace(/[‐‑-]/g,' ').replace(/[à-ž]/gu,c=>c.normalize('NFD').replace(/\p{M}/gu,''));
    const filler=['ну вот','um','ähm','euh','eh'][j];
    const variants=[line,'  '+line.toUpperCase()+'?!  ','💬 '+line+' …',transcript+'  ',filler+' '+transcript];
    for(let n=0;n<5;n++) {
      const voice=n>2 || (n===2&&i%2===0);
      const text=topic==='noise'?line+'‼'.repeat(n+1):variants[n];
      inputs.add(text);
      jobs.push({index:i+1,topic,company,language,voice,text,explicit:voice||topic==='noise',variant:n+1});
    }
  }
}
assert.equal(jobs.length,1000);
const temp=mkdtempSync(join(tmpdir(),'navigator-stress-'));
let external=0, simulated429=0, inflight=0, peak=0, fallback=0;
const env=overloaded?{YANDEX_API_KEY:'mock',YANDEX_FOLDER_ID:'mock'}:{AI_OFFLINE:'1'};
const server=createApp({env,dbPath:join(temp,'stress.sqlite'),smtp:null,
  cloudFetch:async()=>{
    if(!overloaded){external++;throw Error('Network disabled');}
    simulated429++;
    peak=Math.max(peak,++inflight);
    await new Promise(resolve=>setTimeout(resolve,280));
    inflight--;
    return new Response(null,{status:429});
  }});
const times=[],sessions=new Set(),problems=[],latency=[],byLanguage={},channels={text:0,transcript:0};
let cursor=0,passed=0,turns=0;
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const start=performance.now();
async function run(job) {
  let cookie='',state;
  async function req(body) {
    const time=performance.now();
    const res=await fetch(origin+(body?'/api/turn':'/api/session'),{signal:AbortSignal.timeout(20000),
      ...(body?{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)}:cookie?{headers:{cookie}}:{})});
    if(!body&&!cookie)cookie=res.headers.get('set-cookie').split(';')[0];
    const data=await res.json();
    times.push(performance.now()-time);
    if(body)turns++;
    assert.equal(res.status,200,'HTTP '+res.status);
    return data;
  }
  const {topic,company,language,voice,text,explicit}=job;
  state=await req();
  assert(!sessions.has(state.chatId));sessions.add(state.chatId);
  const post=async(action,text='')=>{
    const params={action,text,requestId:randomUUID(),revision:state.revision,chatId:state.chatId,
      ...(explicit?{language}:{}),channel:voice?'voice':'text'};
    const next=await req(params);
    assert.equal(next.chatId,state.chatId);
    assert.equal(next.revision,state.revision+1);
    assert.equal(next.receipts.length,0);
    if(job.variant===1 && job.index%4===0)assert.deepEqual(await req(params),next);
    state=next;
  };
  await post('say',text);
  if(state.mode==='fallback')fallback++;
  assert.equal(state.language,language,'language '+state.language);
  assert(state.messages.at(-1).text?.length>2);
  if(topic==='noise') {
    assert.equal(state.canMatch,false);assert.equal(state.messages.at(-1).text,say(language,'noise'));return;
  }
  if(topic==='clarify') {
    assert.equal(state.canMatch,false);assert.equal(state.messages.at(-1).text,say(language,'lost'));
    await post('say',state.choices[1].text);
  }
  if(state.stage!=='results' && state.canMatch) await post('match');
  assert.equal(state.stage,'results','unresolved '+state.field);
  const expected=topic==='clarify'?'mail':topic;
  const ids=state.matches.map(m=>m.id);
  const debug='needs '+state.requested.join(',')+' / '+ids.join(',');
  assert.deepEqual(state.topicIds,[expected],debug);
  if(topic==='clarify') assert.equal(ids[0],'m10',debug);
  else if(company==='-')assert(!ids.length,debug);
  else if(company==='*')assert(ids.length,debug);
  else assert.equal(ids[0],company,debug);
  assert(!ids.some(id=>id==='m12'&&expected.startsWith('mail')),debug);
  assert.equal(ids.length,new Set(ids).size);
  assert(state.matches.every(m=>m.score>=0&&m.score<=100&&m.criteria.some(c=>c.id&&(c.met||c.partial))));
  if(job.variant===2&&job.index%5===0) {
    const restored=await req();
    assert.equal(restored.language,language);
    assert.equal(restored.chatId,state.chatId);
    assert.deepEqual(restored.matches,state.matches);
  }
}
async function worker() {
  while(cursor<jobs.length) {
    const job=jobs[cursor++];
    const at=performance.now();
    try {await run(job);passed++;}
    catch (e) {problems.push({...job,reason:e.message.slice(0,200)});}
    latency.push(performance.now()-at);
    byLanguage[job.language]=(byLanguage[job.language]||0)+1;
    channels[job.voice?'transcript':'text']++;
  }
}
try {
  await Promise.all(Array.from({length:concurrency},worker));
  const elapsed=(performance.now()-start)/1000;
  function stats(list) {
    list.sort((a,b)=>a-b);
    const p=f=>Math.round(list[Math.ceil(f*list.length)-1]);
    return {p50:p(.5),p95:p(.95),p99:p(.99),max:p(1)};
  }
  const result={mode:'local HTTP, SQLite WAL, no audio decoding, '+(overloaded?'simulated HTTP 429':'offline'),node:process.version,
    simulated429,peakConcurrentProviderCalls:peak,fallback,
    concurrency,scenarios:jobs.length,uniqueInputs:inputs.size,passed,failed:problems.length,byLanguage,channels,
    sessions:sessions.size,requests:times.length,turns,external,seconds:+elapsed.toFixed(2),requestsPerSecond:+(times.length/elapsed).toFixed(1),
    requestMs:stats(times),dialogMs:stats(latency)};
  console.log(JSON.stringify(result));
  mkdirSync(resolve('outputs'),{recursive:true});
  writeFileSync(resolve(overloaded?'outputs/stress-simulated-429.json':'outputs/stress.json'),JSON.stringify({...result,problems},null,2)+'\n');
  if(overloaded) {
    assert(simulated429>0&&fallback>=simulated429,'Check that the fallback handled simulated failures');
    assert(peak<=6,'Provider concurrency limit exceeded');
  }
  if(problems.length||external||sessions.size!==1000) {
    console.error(problems.slice(0,4));process.exitCode=1;
  }
} finally {
  await new Promise(done=>server.close(done));
  rmSync(temp,{recursive:true,force:true,maxRetries:3});
}
