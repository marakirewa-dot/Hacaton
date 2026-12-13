import {directoryInfo,provider,providerIds,providerProfile,registration,publishedServices,searchKey} from './providers.mjs';
import {directoryRelevance,publicDirections} from './regional-matching.mjs';
import {companyServices} from './solutions.mjs';

const cache=new WeakMap();
function searchable(card){
  const found=cache.get(card);
  if(found)return found;
  const row=registration(card.id);
  const scope=row?.origin||'association';
  const sector=row?.sector||'ИТ, связь и медиа';
  const text=searchKey([card.name,card.task,card.specialization,card.primary_group,...card.industries,...card.skills,
    row?.city,row?.inn,row?.code,row?.activity,sector,
    ...companyServices(card.id).flatMap(s=>[s.title,s.fact,...(s.rate?.items||[]).map(r=>r.label)])].join(' '));
  const result={scope,text,sector,name:searchKey(card.name),published:publishedServices(card.id).length>0};
  cache.set(card,result);
  return result;
}
const number=(s,otherwise)=>s!==null&&/^\d{1,6}$/u.test(s)?Number(s):otherwise;
const scopeNames=['association','office','registry'];
export function catalogPage(params,history){
  if(params.get('view')==='directions')return {directions:publicDirections};
  const raw=(params.get('q')||'').trim().slice(0,160);
  const query=searchKey(raw);
  const tokens=query.split(' ').filter(Boolean);
  const offset=number(params.get('offset'),0);
  const limit=Math.min(60,Math.max(1,number(params.get('limit'),30)));
  const scope=params.get('scope');
  const sector=params.get('sector');
  const relevant=query.length>=3?directoryRelevance(raw):new Set();
  const data=[];
  const sectors=new Set();
  const counts={association:0,office:0,registry:0};
  for(const id of providerIds()){
    const item=provider(id);
    const entry=searchable(item);
    sectors.add(entry.sector);
    counts[entry.scope]++;
    if(sector&&sector!==entry.sector||scopeNames.includes(scope)&&entry.scope!==scope)continue;
    const direct=tokens.every(token=>entry.text.includes(token));
    const inferred=relevant.has(id);
    if(!direct&&!inferred)continue;
    const priority=query?(entry.name.includes(query)?60:0)+(direct?20:0)+(inferred?12:0):0;
    data.push({item,priority:priority+(entry.scope==='association'?3:entry.published?2:0)});
  }
  data.sort((a,b)=>b.priority-a.priority);
  const companies=data.slice(offset,offset+limit).map(({item})=>{
    const profile=providerProfile(item);
    if(!history)return profile;
    return {...profile,email:null,profileUrl:null,hasWebsite:false,proofs:history[item.id]||[],services:companyServices(item.id)};
  });
  return {info:directoryInfo(),sectors:[...sectors].sort((a,b)=>a.localeCompare(b,'ru')),counts,
    total:data.length,offset,limit,companies};
}
