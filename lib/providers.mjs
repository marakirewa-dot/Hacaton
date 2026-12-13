import {readFileSync} from 'node:fs';
import {catalogInfo, companySite, members, publicProfile} from './matching.mjs';
import {fold} from './language.mjs';

const data=name=>JSON.parse(readFileSync(new URL('../data/'+name+'.json',import.meta.url),'utf8'));
const region=data('regional');
const coverage=data('regional-services');
export const activities={...region.activities};
const registrations=new Map();
const regional=new Map();
const offers=new Map();
const recordIds=new Set();
const providerByInn=new Map();
const groupFor=code=>{
  const n=Number(code.slice(0,2));
  if(n<=3)return 'Сельское хозяйство и рыболовство';
  if(n<=9)return 'Добыча сырья';
  if(n<=11)return 'Продукты питания и напитки';
  if(n<=33)return 'Производство и ремонт';
  if(n<=39)return 'Энергетика, ЖКХ и отходы';
  if(n<=43)return 'Строительство и монтаж';
  if(n===45)return 'Автомобили и сервис';
  if(n<=47)return 'Торговля и поставки';
  if(n<=53)return 'Транспорт и логистика';
  if(n<=56)return 'Гостиницы и питание';
  if(n<=63)return 'ИТ, связь и медиа';
  if(n<=66)return 'Финансы и страхование';
  if(n===68)return 'Недвижимость';
  if(n===71||n===72)return 'Проектирование и исследования';
  if(n<=82)return 'Услуги для бизнеса';
  if(n===85)return 'Образование';
  if(n===86)return 'Медицина и санатории';
  return 'Досуг и бытовые услуги';
};
const checked=url=>{
  const value=companySite(url);
  if(!value?.startsWith('https://'))throw Error('Проверьте ссылку в региональном каталоге');
  return value;
};
function scaleLabel(row){
  if(row.size==='medium')return 'Среднее предприятие по реестру МСП';
  const unit={staff:'Численность от 101 сотрудника',income:'Доход свыше 800 млн ₽',revenue:'Выручка свыше 800 млн ₽'};
  if(!Object.hasOwn(unit,row.size)||!Number.isSafeInteger(row.basis)||row.basis<=(row.size==='staff'?100:800000000))
    throw Error('Нет подтверждения масштаба '+row.inn);
  return unit[row.size]+' за '+region.reportYear+' год';
}
function register(id,name,details,member=false){
  if(!name||!id||registrations.has(id)||(!member&&members.some(c=>c.id===id)))
    throw Error('Повтор компании '+id);
  if(details.inn){
    const inn=details.inn;
    const sum=[2,4,10,3,5,9,4,6,8].reduce((s,w,i)=>s+w*Number(inn[i]),0);
    if(!/^\d{10}$/u.test(inn)||sum%11%10!==Number(inn[9])||providerByInn.has(inn))
      throw Error('Проверьте ИНН '+inn);
    providerByInn.set(inn,id);
    details.registryUrl='https://pb.nalog.ru/search.html#mode=search-ul&queryUl='+inn;
  }
  registrations.set(id,details);
  if(member){
    if(!members.some(c=>c.id===id))throw Error('Нет профиля в каталоге '+id);
    return;
  }
  regional.set(id,{id,name,specialization:details.activity,task:details.activity,
    primary_group:details.sector,metrics:[],industries:[details.sector],skills:[],
    qualification_note:'Проверьте, работает ли компания с внешними заказчиками в вашем городе и берётся ли за этот объём.'});
}
for(const row of region.companies){
  const {inn,name,city,code,memberId}=row;
  const activity=activities[code];
  if(typeof activity!=='string')throw Error('Нет расшифровки ОКВЭД '+code);
  register(memberId||'kr-'+inn,name,{inn,city,code,activity,approximate:row.approximate,
    sector:groupFor(code),scale:scaleLabel(row),scaleSource:checked(region.sources[row.size==='medium'?'msp':row.size]),
    origin:memberId?'association':'registry'},Boolean(memberId));
}
for(const entry of coverage.offices){
  const {id,inn,name,city,code,scale,activity,sector,localSource,scaleSource}=entry;
  if(code&&activity&&!activities[code])activities[code]=activity;
  register(id,name,{inn,city,code,presence:entry.presence,sector:sector||groupFor(code),activity:activity||activities[code],
    scale,scaleSource:checked(scaleSource),localSource:checked(localSource),origin:inn?'registry':'office'});
}
for(const record of coverage.offers){
  const {id,title,source,topics,scope}=record;
  const summary=record.summary||(record.kind==='Промышленный портал края'&&'На краевом портале предприятие указывает это направление. Состав заказа и возможность поставки уточните у компании.');
  const companyId=providerByInn.get(record.provider)||record.provider;
  if(!registrations.has(companyId)||recordIds.has(id)||!summary||!title||!topics.length)
    throw Error('Проверьте источник услуги '+id);
  recordIds.add(id);
  const items=offers.get(companyId)||[];
  items.push({serviceId:id,companyId,title,kind:record.kind||'На сайте компании',fact:summary,source:checked(source),topics,
    scope:scope||'Согласуйте условия, доступность в вашем городе и стоимость напрямую с исполнителем.'});
  offers.set(companyId,items);
}
for(const [id,card] of regional){
  const items=offers.get(id)||[];
  const row=registrations.get(id);
  card.skills=items.length?items.map(item=>item.title):[row.activity];
  if(items.length){
    const official=items.find(item=>item.kind==='На сайте компании');
    if(official)card.website_url=official.source;
    card.task=items.map(item=>item.title).join(' · ');
    card.qualification_note='Профиль составлен по открытым источникам. Объём и условия работ нужно согласовать.';
  }else if(!row.code)throw Error('Нет основания для подбора '+id);
}
export const provider=id=>regional.get(id)||members.find(c=>c.id===id);
export const providerIds=()=>[...members.map(c=>c.id),...regional.keys()];
export const registration=id=>registrations.get(id);
export const regionalRecords=()=>registrations.entries();
export const publishedServices=id=>offers.get(id)||[];
export function registryService(id){
  const row=registrations.get(id);
  if(!row?.code)return;
  return {serviceId:'okved-'+id,companyId:id,title:row.activity,kind:'Основной ОКВЭД '+row.code,
    fact:'В реестре указан вид деятельности «'+row.activity+'».',
    source:row.registryUrl,scope:'ОКВЭД не подтверждает приём заказов. Уточните конкретную услугу, выезд и стоимость.'};
}
export function regionalServices(id){
  const items=publishedServices(id);
  if(items.length)return items;
  const item=registryService(id);
  return item&&regional.has(id)?[item]:[];
}
export function providerProfile(card){
  const item=publicProfile(card);
  const details=registration(card.id);
  if(details)item.region=details;
  return item;
}
// Registry rows are loaded once. Administrator edits can still change
// the number of association members without rebuilding these aggregates.
const local=[...registrations.values()].filter(r=>r.inn);
const regionStats={regionalCount:local.length,addedCount:regional.size,
  officeCount:registrations.size-local.length,regionalAsOf:region.asOf,
  activityCount:new Set(local.map(row=>row.code).filter(Boolean)).size};
export function directoryInfo(){
  return {...catalogInfo,...regionStats,companyCount:members.length+regional.size};
}

// Keep name lookups independent of ranking. An ordinary word such as «союз»
// must not silently route a brief to a company. Repeated names need an INN.
export const searchKey=value=>fold(value).replace(/[^\p{L}\d]+/gu,' ').trim();
const aliasIndex=new Map();
for(const card of regional.values()){
  const full=searchKey(card.name);
  const keys=[full,registration(card.id).inn];
  const short=full.replace(/^(?:[зонп]?ао|ооо|муп|гуп|спк|кфх) /u,'');
  if(short!==full&&short.length>=6)keys.push(short);
  for(const key of keys.filter(Boolean)){
    const list=aliasIndex.get(key)||[];
    list.push({id:card.id,short:key===short&&key!==full});
    aliasIndex.set(key,list);
  }
}
for(const [inn,id]of providerByInn)if(!aliasIndex.has(inn))aliasIndex.set(inn,[{id,short:false}]);
const maxWords=Math.max(...[...aliasIndex.keys()].map(k=>k.split(' ').length));
export function regionalMentions(text){
  const hits=[];
  const words=[...text.matchAll(/\S+/gu)];
  for(let i=0;i<words.length;i++){
    const start=words[i].index;
    for(let n=Math.min(words.length-i,maxWords);n>0;n--){
      const end=words[i+n-1].index+words[i+n-1][0].length;
      const aliases=aliasIndex.get(text.slice(start,end));
      if(!aliases)continue;
      const before=text.slice(0,start);
      const explicit=/(?:^| )(?:компани[яиюей]+|выбираю|уберите|исключи(?:те)?|без|кроме|исполнител[ьяю]|отказ от|не предлагайте|отправьте в|выбрать|передать в) $/u.test(before);
      const after=text.slice(end);
      if(aliases[0].short&&!explicit&&!/^ (?:не подходит|не устраивает)/u.test(after))continue;
      // Preserve ambiguity for the explicit name-selection path.
      hits.push({id:aliases[0].id,ambiguous:aliases.length>1,start,end});
      i+=n-1;
      break;
    }
  }
  return hits;
}
