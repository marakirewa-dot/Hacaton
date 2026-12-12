import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {createApp} from '../server.mjs';

const market=JSON.parse(readFileSync(new URL('../public/ai-market.json', import.meta.url),'utf8'));
const ids=new Set(market.companies.map(c=>c.id));

function taxDigit(id, factors) {
  return factors.reduce((sum,n,i)=>sum+n*Number(id[i]),0)%11%10;
}

test('В каталоге ИИ уникальные коммерческие юрлица и ИП с источниками и корректными реквизитами',()=>{
  const {companies,meta}=market;
  assert.equal(companies.length,meta.published_offers);
  assert.equal(ids.size,companies.length);
  assert.equal(new Set(companies.map(c=>c.inn)).size,companies.length);
  for (const c of companies) {
    const ip=c.entity_type==='ИП';
    assert.match(c.entity,ip?/^ИП /:/^(?:АО|ООО|ПАО) /);
    assert.match(c.inn,ip?/^\d{12}$/:/^\d{10}$/);
    if(ip) assert.equal(taxDigit(c.inn,[7,2,4,10,3,5,9,4,6,8]),+c.inn[10],c.name);
    assert.equal(taxDigit(c.inn,ip?[3,7,2,4,10,3,5,9,4,6,8]:[2,4,10,3,5,9,4,6,8]),+c.inn.at(-1),c.name);
    assert.match(c.ogrn,ip?/^\d{15}$/:/^\d{13}$/);
    assert.equal(Number(c.ogrn.slice(0,-1))%(ip?13:11)%10,+c.ogrn.at(-1),c.name);
    assert.ok(c.contact && c.offer && c.legal_sources.length && c.topics.length && market.geo[c.geo] && market.kinds[c.kind]);
    for (const topic of c.topics) assert.ok(market.topics[topic]);
    for (const url of [c.offer_url,c.contact_url,c.registry_url,...c.legal_sources,...c.examples.map(v=>v.url)]) {
      const u=new URL(url);
      assert.equal(u.protocol,'https:');
      assert.doesNotMatch(u.hostname,/(^|\.)(avito\.ru|hh\.ru|profi\.ru|freelance\.ru|kwork\.ru|youdo\.com)$/);
    }
    assert.equal(c.checked_on,meta.as_of);
  }
  for(const [g,n] of Object.entries(meta.counts.by_area)) assert.equal(companies.filter(c=>c.geo===g).length,n);
});
test('В сценариях и прайсах есть только опубликованные поставщики, гипотезы не порождают рекомендаций',()=>{
  for (const s of market.scenarios) for(const id of s.candidates) assert.ok(ids.has(id));
  for (const r of market.pricing) assert.ok(ids.has(r.company) && r.url.startsWith('https://'));
  assert.equal(market.hypotheses.length,8);
  for(const s of market.hypotheses) {
    assert.equal(s.evidence_level,'hypothesis');
    assert.deepEqual(s.candidates,[]);
    assert.ok(s.root_cause_checks.length && s.non_ai_alternatives.length && s.pilot_metrics.length);
  }
});
test('Самостоятельный справочник доступен отдельно от участников ассоциации',async t=>{
  const server=createApp({env:{},dbPath:':memory:'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  for (const path of ['/ai-market','/ai-market.js','/ai-market.css','/ai-market.json']) {
    const r=await fetch(base+path);assert.equal(r.status,200,path);
    if(path.endsWith('.json')) assert.deepEqual(await r.json(),market);
    else assert.ok((await r.text()).length>100);
  }
  const members=await (await fetch(base+'/api/catalog')).json();
  assert.ok(members.companies.length);
  assert.ok(members.companies.every(c=>!ids.has(c.id)));
});
