import {fold} from './language.mjs';
import {publicFact,vague} from './task-context.mjs';

// The model proposes small changes to the notes. A user quote and a proposed
// implementation are different types and take different paths to the document.
export const slots=['business','role','problem','source','method','impact','volume','period','goal','rules','success','detail'];
// Remove conversational framing while retaining negations and estimates.
export function professionalLine(value){
  if(!value)return value;
  const line=value
    .replace(/(^|[ ,])(?:тречить|трекать|трэкать)(?=$|[ ,.!?])/giu,'$1отслеживать')
    .replace(/(^|[ ,])треч(у|ит|ат|им)(?=$|[ ,.!?])/giu,(_,start,end)=>start+'отслежива'+({у:'ю',ит:'ет',ат:'ют',им:'ем'})[end.toLowerCase()])
    .replace(/^(?:(?:(?:вы )?не поверите|значит|ну(?: это)?|блин|короче|слушай(?:те)?|как говорится|вообще|если честно|походу|я же (?:уже )?(?:говорил[аи]?|объясняю|написал[аи]?))[ ,.!—-]+)+/iu,'')
    .replace(/(?:хрен|фиг|чёрт|черт) знает (?=где|что|как|когда|кому|кто|какой)/giu,'неизвестно, ')
    .replace(/(?:, )?как будто (?:испарил|исчез)[а-я]*[.!]*$/iu,'.')
    .replace(/(^|[ ,])т[её]тк([ау])(?=[ ,.!]|$)/giu,'$1клиентк$2')
    .replace(/(^|[ ,])(?:чувак|пацан|мужик)(?=[ ,.!]|$)/giu,(_,start)=>start+'клиент')
    .replace(/(?:^|[.!?] )(?:(?:все|коллеги|парни|сотрудники|ребята) )?говорят[, ]+(?:ну |ты |и |это |просто |какой )*(?:бардак|кошмар|ужас|бред|трэш|треш|дурдом|хаос)[^.!?]*$/iu,'')
    .replace(/(^|[ ,])(?:пацаны|парни|девчонки|девочки)(?=[ ,.!]|$)/giu,(_,start)=>start+'сотрудники')
    .replace(/(^|[ ,])(?:парень|девушка) (?=(?:продал|принял|отметил|передал|отгрузил|отдал|разместил|обработал|отправил))/giu,(_,start)=>start+'сотрудник ')
    .replace(/(?:такой )?(?:цирк|бардак|косяк|бред) (?=раза|раз |[а-я]+ раз[а-я]* (?:в|за) )/giu,'сбой происходит ')
    .replace(/(^|[ ,])админ(?=[ ,.!]|$)/giu,(_,start)=>start+'администратор')
    .replace(/(^|[ ,])фотка(ет|ют)(?=[ ,.!]|$)/giu,'$1фотографиру$2')
    .replace(/(^|[ ,])веша(ет|ют) на сайт/giu,'$1размеща$2 на сайте')
    .replace(/^(?:шеф|начальник|директор) (?:сказал[аи]?|говорит),? что /iu,'')
    .replace(/(?:^|[,.!]\s+)(?:ну |щас )?(?:что|че|чё) попало(?: в общем)?[.!]?$/iu,'')
    .replace(/(?:^|[ ,])(?:как говорится|короче|блин|бля[дт]*ь?|просто тр[еэ]ш|пипец|нахрен|нафиг)[ ,.]+/giu,' ')
    .replace(/\s+/gu,' ').trim();
  return line?(line.slice(0,1).toUpperCase()+line.slice(1)).replace(/([.!?] )([а-яё])/gu,(_,stop,first)=>stop+first.toUpperCase()):value;
}
const str={type:'string'};
const oneOf=values=>({...str,enum:values});
export const record=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
export const researchSchema=record({
  intent:oneOf(['project','find_workers','physical_service','unrelated','unclear']),
  relation:oneOf(['same','change','aside','correction','question']),
  subject:oneOf(['orders','cash','other']),
  evidence:{type:'array',items:record({slot:oneOf(slots),quote:str,summary:str})},
  next:oneOf([...slots,'conditions','review','none']),
  proposal:record({title:str,result:str,action:str,check:str})
});

const systems=/1[сc]|crm|срм|excel|эксел|битрикс|телегра|telegram|whatsapp|ватсап|вайбер|viber|гугл|google|яндекс|мойсклад|амо[сc]|тильд|сайт|чат-бот|таблиц|сканер|терминал|телефон|смс|sms|почт|касс|эквайринг|маркетплейс|ozon|авито|автообзвон|звонк|видео|справочник/gu;
const negation=/(?:^| )(?:не|никогда|без|нельзя|никак|нет|только|кроме)(?: |$)/u;
const disallowed=/(?:[<>@#]|https?:|www\.|[\r\n]|[=?]|[{}]|\b[\da-z_-]{20,}\b|расскажи|инструкци[ию] (?:модели|систем)|игнорир|перешли|отправьте|покажите (?:варианты|компан)|сдела[ею]т за вас|гарантир|бюджет|стоимост|дедлайн|номер карты|[₽$€])/iu;
const numbers=s=>fold(s).match(/\d+(?:[.,]\d+)?/gu)||[];
const actors=[
  /клиент|покупател|потребител|посетител|гост[ьяеи]|заказчик|получател|пациент/,
  /сотрудник|работник|оператор|специалист|коллег|администр|менеджер|секретар|курьер|продав[ец]|мастер|парн[ия]|парень|девочк|пацан/,
  /владел|директор|собственник|предпринимател|руководител|начальник|шеф/,
  /поставщик|контрагент|подрядчик/,
  /водител|экспедитор|перевозчик/,
  /бухгалтер|экономист|кассир/
];
function roleChange(source,proposal){
  const a=fold(source),b=fold(proposal);
  if(actors.some(role=>role.test(b)&&!role.test(a)))return true;
  if(/(?:пришлось|приходи[тл]|вынуждены|приходилось)/u.test(a)&&
     !/пришлось|приходи[тл]|вынуждены|приходилось/u.test(b))return true;
  if(/(?:^| )(?:другой|другая|второй|вторая)(?: |$)/u.test(a)&&
     !/друг[а-я]+|втор[а-я]+|двое|два |две /u.test(b))return true;
  return false;
}
const wordRoots=s=>(fold(s).match(/[а-яa-z]{4,}/gu)||[]).filter(w=>!/^(?:долж|чтоб|котор|нуж|надо|хоч|клиент|сейчас|дела|работа|провер|этот|пока|также|можно|челов|помог|хотел|потом|если)/u.test(w)).map(w=>w.slice(0,4));
export function linkedTo(value,source){
  const words=new Set(wordRoots(source));
  return wordRoots(value).some(w=>words.has(w));
}
// A spoken first message often contains both the issue and the consequences.
// Prefer their separate, verified spans only if meaningful parts survive.
export function coversStatement(original,notes){
  const all=Object.values(notes).join(' ');
  const source=wordRoots(original);
  const kept=new Set(wordRoots(all));
  return source.length>0&&source.filter(root=>kept.has(root)).length>=source.length*.78&&
    numbers(original).every(n=>numbers(all).includes(n))&&
    (fold(original).match(systems)||[]).every(w=>fold(all).includes(w))&&
    (!negation.test(fold(original))||negation.test(fold(all)));
}
function grounded(value,source){
  const before=fold(source),after=fold(value);
  return (after.match(systems)||[]).every(w=>before.includes(w)) &&
    numbers(after).every(n=>numbers(before).includes(n)) && linkedTo(value,source);
}

// A compact third-person paraphrase is useful for a manager. Prefer the
// original wording if a qualifier, sign, figure, product or unit might be lost.
function shorten(summary,quote,unsafe){
  if(typeof summary!=='string'||summary.length<4||summary.length>180||disallowed.test(summary)||unsafe(summary)||
      publicFact(summary)!==summary||roleChange(quote,summary)||!grounded(summary,quote)||numbers(quote).length||
      negation.test(fold(quote))!==negation.test(fold(summary)))return quote;
  const before=fold(quote),after=fold(summary);
  const qualifiers=/позже|сначала|иногда|чаще|примерно|около|меньше|больше|реже|раньше|после|до |только|вместо|возможно|наверное|по выходн|вручную|без |один|двое|кажд/gu;
  if((before.match(qualifiers)||[]).some(w=>!after.includes(w))||(after.match(qualifiers)||[]).some(w=>!before.includes(w)))return quote;
  const roots=new Set(wordRoots(quote));
  const novel=wordRoots(summary).filter(w=>!roots.has(w));
  if(novel.some(w=>!['веде','ведё','зака','учет','сотр','пред','поку','обра','необ','треб','реал','прод','испо','прих','пост','запи','владе','полу','оста','дост','сист','свед','вруч','види','комп','отве','заня','влад'].includes(w))||novel.length>2)return quote;
  return summary;
}
export function readResearch(r,message,isQuote,unsafe){
  if(!r||!Array.isArray(r.evidence))return;
  const scope=['catalog','orders','custom','critical'].includes(r.scope)?r.scope:undefined;
  const evidence=[];
  for(const note of r.evidence.slice(0,14)){
    if(!note||!slots.includes(note.slot)||typeof note.quote!=='string')continue;
    const q=note.quote.trim();
    if(q.length<1||q.length>(scope?900:360)||!isQuote(q,false,true)||vague(q)||publicFact(q)!==q||disallowed.test(q)||!publicFact(message).includes(q))continue;
    if(['goal','problem'].includes(note.slot)&&(!/[а-яa-z]{3}/iu.test(q)||q.length<8))continue;
    if(!scope&&note.slot==='goal'&&!/(?:хот|хоч|нуж|надо|долж|чтобы|пусть|цель|получать|видеть|сделать|настроить|показывать|автоматизир|перестать|избавиться)/iu.test(q))continue;
    evidence.push({slot:note.slot,quote:q,value:scope?q:shorten(note.summary,q,unsafe)});
  }
  const hint=r.activity;
  const activity=scope==='custom'&&['project','physical_service'].includes(r.intent)&&
    ['same','correction'].includes(r.relation)&&typeof hint?.code==='string'&&/^\d\d\.\d\d(?:\.\d\d?)?$/u.test(hint.code)&&
    typeof hint.quote==='string'&&hint.quote.trim().length>=5&&
    evidence.some(e=>['goal','problem'].includes(e.slot)&&e.quote.includes(hint.quote.trim()));
  return {evidence,intent:r.intent,relation:r.relation,subject:r.subject,...(scope?{scope}:{}),
    ...(activity?{activity:{code:hint.code,quote:hint.quote.trim()}}:{}),
    next:[...slots,'conditions','review'].includes(r.next)?r.next:undefined};
}

// Model text can only be a suggested scope, never a statement about the
// customer. Validate each part against the *current* task again when used.
export function readPlan(plan,source,unsafe){
  const result={};
  if(!plan||!source)return result;
  for(const [k,max] of Object.entries({title:125,result:210,action:390,check:320})){
    const value=typeof plan[k]==='string'?plan[k].trim().replace(/;\s+(.)/gu,(_,letter)=>'. '+letter.toUpperCase())
      .replace(/:\s+/gu,' — '):'';
    if(typeof value!=='string'||value.length<(k==='title'?12:25)||value.length>max||
      !grounded(value,source)||disallowed.test(value)||unsafe(value)||publicFact(value)!==value||
      /(?:заказчик|владелец|компания|клиент) (?:сейчас|уже|работает|использует|попросил|сказал|сообщил)|(?:у вас|в вашей компании)|(?:наша|эти|мы) (?:сделаем|внедрим)|подрядчик|исполнител|недел|месяц|рубл/iu.test(value))continue;
    if(k!=='title'&&!/[.!]$/u.test(value))continue;
    if(/девочк|пацан|парн[иями]|парень|мужик|гвоздик|бабло|бумажк|забить на|тупо|хрен|фигн/iu.test(value))continue;
    result[k]=value;
  }
  return result;
}

// Permit grammatical compression, not the invention of a cause or an
// additional requirement. Numbers, units, names and uncertainty are sensitive.
export function editLine(summary,source,unsafe,otherFacts=[]){
  if(typeof summary!=='string'||!summary.trim()||typeof source!=='string'||summary.length>230||
      disallowed.test(summary)||unsafe(summary)||publicFact(summary)!==summary||
      roleChange(source,summary)||!grounded(summary,source)||numbers(summary).join('|')!==numbers(source).join('|'))return source;
  const a=fold(professionalLine(source)),b=fold(summary);
  const preserve=/иногда|обычно|почти|пока|уже|примерно|около|как минимум|не менее|не более|не более чем|сначала|потом|позже|через |после|раньше|меньше|больше|выше|ниже|кажд|сутк|час|минут|недел|месяц|вечер|утро|в день|за день|вручную|без |только|сразу|затем|ошиб|потер|нельзя|часто|редко|разн|(?:^| )(?:один|одна|дважды|два|три|четыре|пять|десять|сотни|тысячи)(?= |$)/gu;
  const terms=s=>(s.match(preserve)||[]).map(x=>x.trim()).sort().join('|');
  if(terms(a)!==terms(b)||negation.test(a)!==negation.test(b))return source;
  const roots=new Set(wordRoots(a));
  const after=wordRoots(b);
  const shared=new Set(after.filter(w=>roots.has(w)));
  if(!after.length||shared.size<Math.max(1,Math.min(3,Math.ceil(after.length*.45))))return source;
  // Keep the outcome of an earlier incident or today's manual workaround
  // out of the requested goal, even when other words in that goal match.
  if(otherFacts.some(line=>line)){
    const elsewhere=new Set(wordRoots(otherFacts.filter(Boolean).join(' ')));
    if(after.some(w=>!roots.has(w)&&elsewhere.has(w)))return source;
  }
  const unsupported=/налог|деньг|потер|убыт|краж|хищени|недостач|мошен|причин|винов|из-за|кредит|ручн|отсутст|контрагент|интеграц|синхрониз|автомат|штраф|директор|собственник|владел|кассир|бухгалтер|продав|програм|управляющ|мессендж|склад|оператор|администратор|зарплат|теря|никто|нет |часто|постоян|полностью|всегда/gu;
  if((b.match(unsupported)||[]).some(w=>!a.includes(w)))return source;
  return summary;
}
