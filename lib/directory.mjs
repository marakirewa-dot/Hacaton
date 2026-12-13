import {directoryInfo,provider,providerIds,providerProfile,registration,publishedServices,searchKey} from './providers.mjs';
import {directoryRelevance,publicDirections} from './regional-matching.mjs';
import {companyServices} from './solutions.mjs';
import {members} from './matching.mjs';
import {requestedActivity} from './requirements.mjs';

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
  const result={item:card,scope,text,sector,name:searchKey(card.name),
    priority:scope==='association'?3:publishedServices(card.id).length?2:0};
  cache.set(card,result);
  return result;
}
const number=(s,otherwise)=>s!==null&&/^\d{1,6}$/u.test(s)?Number(s):otherwise;
const scopeNames=['association','office','registry'];
// Cache only public search fields. Profiles, contact visibility and proof
// history are resolved again for each page. publishProfile replaces member
// objects even when an edit does not change the number of companies.
let directory;
function searchIndex(){
  if(directory&&directory.members.length===members.length&&
      members.every((card,i)=>card===directory.members[i]))return directory;
  const entries=providerIds().map(id=>searchable(provider(id)));
  const sectors=new Set(),byInn=new Map(),byCode=new Map();
  const counts={association:0,office:0,registry:0};
  entries.sort((a,b)=>b.priority-a.priority);
  for(const entry of entries){
    sectors.add(entry.sector);
    counts[entry.scope]++;
    const row=registration(entry.item.id);
    if(row?.inn)byInn.set(row.inn,entry);
    if(row?.code){
      if(!byCode.has(row.code))byCode.set(row.code,[]);
      byCode.get(row.code).push(entry);
    }
  }
  directory={members:[...members],entries,counts,byInn,byCode,
    sectors:[...sectors].sort((a,b)=>a.localeCompare(b,'ru'))};
  return directory;
}
export function catalogPage(params,history){
  if(params.get('view')==='directions')return {directions:publicDirections};
  const raw=(params.get('q')||'').trim().slice(0,160);
  const query=searchKey(raw);
  const tokens=query.split(' ').filter(Boolean);
  const offset=number(params.get('offset'),0);
  const limit=Math.min(60,Math.max(1,number(params.get('limit'),30)));
  const scope=params.get('scope');
  const sector=params.get('sector');
  const {entries,counts,sectors,byInn,byCode}=searchIndex();
  const inn=query.match(/^(?:инн )?(\d{10})$/u)?.[1];
  const code=requestedActivity(raw)||raw.match(/^\d{2}\.\d{1,2}(?:\.\d{1,2})?$/u)?.[0];
  const scoped=scopeNames.includes(scope);
  const accepts=entry=>(!sector||sector===entry.sector)&&(!scoped||entry.scope===scope);
  let data=entries;
  if(inn||code){
    data=inn?(byInn.has(inn)?[byInn.get(inn)]:[]):byCode.get(code)||[];
    if(sector||scoped)data=data.filter(accepts);
  }else if(!query){
    if(sector||scoped)data=entries.filter(accepts);
  }else{
    const relevant=query.length>=3?directoryRelevance(raw):new Set();
    data=[];
    for(const entry of entries){
      if(!accepts(entry))continue;
      const direct=tokens.every(token=>entry.text.includes(token));
      const inferred=relevant.has(entry.item.id);
      if(!direct&&!inferred)continue;
      const priority=entry.priority+(entry.name.includes(query)?60:0)+(direct?20:0)+(inferred?12:0);
      data.push({item:entry.item,priority});
    }
    data.sort((a,b)=>b.priority-a.priority);
  }
  const companies=data.slice(offset,offset+limit).map(({item})=>{
    const profile=providerProfile(item);
    if(!history)return profile;
    return {...profile,email:null,profileUrl:null,hasWebsite:false,proofs:history[item.id]||[],services:companyServices(item.id)};
  });
  return {info:directoryInfo(),sectors:[...sectors],counts:{...counts},
    total:data.length,offset,limit,companies};
}
