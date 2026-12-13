import {members} from './matching.mjs';
import {provider,providerProfile,regionalMentions} from './providers.mjs';
import {fold} from './language.mjs';

// Names are looked up in the current catalogue, never accepted as a destination
// supplied by the browser or by the model. Keep word boundaries for short brands.
const normalized=text=>fold(text).replace(/[^\p{L}\d]+/gu,' ').trim();
const variants={
  'dk-avanta':['аванта','аванту телеком','авантой телеком','аванты телеком','аванта телекомом','avanta telecom'],
  m10:['портал югом','портал юга','портал югу','порталом юг'],
  m11:['пятым элементом','пятого элемента','пятому элементу','5 элемент'],
  m15:['convert me','конверт ми','конвертми'],m3:['айти спектром','it спектр'],
  m1:['академию топ','академией топ'],m8:['мвс'],
};
function mentions(text,trialName){
  const names=trialName?[...members,{id:'private',name:trialName}]:members;
  const hits=regionalMentions(text);
  for(const {id,name} of names){
    for(const alias of [name,...(variants[id]||[])]){
      const words=normalized(alias);
      if(!words)continue;
      const pattern=new RegExp('(?<![\\p{L}\\d])'+words.replaceAll(' ',' ?')+'(?![\\p{L}\\d])','gu');
      for(const match of text.matchAll(pattern))hits.push({id,start:match.index,end:match.index+match[0].length});
    }
  }
  hits.sort((a,b)=>a.start-b.start||b.end-a.end);
  return hits.filter((h,i)=>!hits.slice(0,i).some(prev=>prev.end>h.start));
}
export const mentionedIds=text=>[...new Set(mentions(normalized(text)).filter(h=>!h.ambiguous).map(h=>h.id))];

// Remove only the connecting words directly in front of the name. The last
// relevant verb governs that name. Do not treat questions about price or use
// of a supplier in the past as a choice.
const connectors=new Set(('бы все таки пожалуйста мне меня нам нас именно только еще уже напрямую вообще точно '+
  'больше лучше через с со в к от у на для про эту этой другую компанию компании компанией менеджера менеджером '+
  'исполнителя исполнителю заявку тз бриф контакты чат диалог представителя представителем ооо ао каталога из по инн').split(' '));
const negative=/(?:^| )(?:не|не (?:хочу|хотим|буду|будем|нужно|надо|нужен|нужна|предлагай(?:те)?|показывай(?:те)?|выбираю|подходит|рассматриваю|собираюсь)|исключи(?:те|ть)?|убери(?:те)?|без|кроме|отказываюсь|вместо)$/u;
const positive=/(?:^| )(?:дай(?:те)?|давай(?:те)?|выбери(?:те)?|выбираю|выбираем|беру|берем|предпочитаю|хочу|хотим|нужн[аоы]?|нужен|интересует|покажи(?:те)?|найди(?:те)?|подбери(?:те)?|переключи(?:те)?|перейти|верни(?:те)?|вернемся|лучше|теперь|соедини(?:те)?|свяжи(?:те)?|отправь(?:те)?|передай(?:те)?|мой выбор|можно|именно|пожалуйста|да|прошу)$/u;
const action=/^(?:работать|сотрудничать|связываться|связаться|общаться|пообщаться|говорить|разговаривать|поговорить|переписываться|написать|писать|позвонить|обратиться|отправлять|отправить|выбрать|передать)$/u;
function polarity(before){
  const words=before.split(' ');
  while(connectors.has(words.at(-1))&&!['лучше','именно','пожалуйста'].includes(words.at(-1)))words.pop();
  const verb=action.test(words.at(-1));
  if(verb)words.pop();
  while(connectors.has(words.at(-1))&&words.length>1)words.pop();
  const tail=words.join(' ');
  if(negative.test(tail))return -1;
  if(/^(?:почему|зачем|как|сколько|что|какие|чем|стоит ли|можно ли узнать)(?: |$)/u.test(before))return 0;
  return verb||positive.test(tail)||/(?:^| )(?:заявк[ау]|контакты|чат)(?: в| с)?$/u.test(before)?1:0;
}
const rejectAfter=/^(?:(?:мне|нам|больше|меня|нас) )*(?:не (?:подходит|устраивает|интересует|хочу|предлагай(?:те)?|нужн[аоы]?|нужен)|исключи(?:те|ть)?|убери(?:те)?|отпадает|мимо)(?: |$)/u;
const rejectReference=/(?:^| )(?:не (?:хочу|буду|хотим|будем)(?: \p{L}+){0,4} (?:с (?:ними?|ней|этой компанией)|им|ей|эту компанию)|(?:они|она|он|эта компания) (?:мне |нам )?не (?:подход[ия]т|нужны|нужна|нужен)|(?:не предлагай(?:те)?|исключи(?:те)?|убери(?:те)?) (?:их|ее|его|эту компанию)|(?:покажи(?:те)?|предложи(?:те)?|дайте|дай|хочу|подбери(?:те)?) (?:мне |нам )?друг(?:ую компанию|ого исполнителя|ого подрядчика|ую$|ого$))(?: |$)/u;
const unknownRequest=/(?:^| )(?:дай(?:те)?|покажи(?:те)?|найди(?:те)?|выбираю|хочу|соедини(?:те)?|свяжи(?:те)?) (?:меня |мне |нам )?(?:с )?компани(?:ю|ей) (?!для |которая |по |с |из |чтобы |где |на |под |в |без |вместо |или )/u;

// Read the polarity of each name separately. In "не X, хочу Y" a refusal
// applies to X only, regardless of capitalisation, quotes or punctuation.
export function companyIntent(text,trialName){
  if(/\n.*—/u.test(text))return;
  const q=normalized(text);
  if(/^(?:верни(?:те)? меня к подбору|к подбору|вернуться к подбору|вернемся к подбору|покажи(?:те)? (?:все компании|весь подбор|снова подбор)|сбросить выбор)$/u.test(q))return {back:true};
  const hits=mentions(q,trialName);
  const rejectCurrent=rejectReference.test(q);
  const refused=new Set(),wanted=new Set();
  for(const [i,hit] of hits.entries()){
    const before=q.slice(hits[i-1]?.end||0,hit.start).trim();
    const after=q.slice(hit.end,hits[i+1]?.start).trim();
    const intent=polarity(before);
    const denied=intent<0||rejectAfter.test(after)||
      (refused.size && /^(?:и|или|ни)$/u.test(before));
    if(hit.ambiguous){
      if(denied||intent>0||!before&&!after)return {ask:'duplicate',refused:[...refused]};
      continue;
    }
    if(denied){refused.add(hit.id);continue;}
    if(intent>0||((!before||/^(?:по )?инн$/u.test(before))&&!after&&!text.includes('?'))||
      (refused.size&&/^(?:(?:а|но)(?: [св])?|[св])?$/u.test(before))||
      (!before&&/^(?:выбираю|давай(?:те)?|пожалуйста|хочу|интересует|вместо|подходит)(?: |$)/u.test(after))||
      (wanted.size&&/^(?:и|или)$/u.test(before)))wanted.add(hit.id);
  }
  if(wanted.size>1)return {ask:'multiple',refused:[...refused]};
  const [id]=wanted;
  if(id||refused.size||rejectCurrent)return {id:id==='private'?undefined:id,ask:id==='private'?'code':undefined,
    refused:[...refused].filter(key=>key!=='private'),rejectCurrent:rejectCurrent||refused.has('private')};
  if(!hits.length&&((unknownRequest.test(q)&&!/(?:для|по|чтобы|которая|кто|которая бы|которая сможет|которая делает) /u.test(q)&&!/[а-я]{4,}(?:ть|ти) /u.test(q+' '))||
     /(?:хочу (?:говорить |работать |общаться )?с|(?:свяжи|соедини)(?:те)? (?:меня )?с)\s*["«“]/iu.test(text)))
    return {ask:'unknown'};
}

export function companyAllowed(state,name){
  return !state.refusedCompanies?.length||!mentionedIds(name).some(id=>state.refusedCompanies.includes(id));
}
export function directCard(state){
  const member=provider(state.preferredCompany);
  if(!member)return;
  const stock=state.needs?.includes('stock')||/остатк|инвентаризац/iu.test(state.brief.problem);
  const question=stock?'Занимаетесь ли вы сверкой товарных остатков? Можно показать на одном товаре, где расходятся учёт и фактическое количество?':
    'Берётесь ли вы за задачу из ТЗ? Можете показать похожий пример и оценить первый этап?';
  return {...providerProfile(member),matchMethod:'requested',score:null,earned:0,total:0,
    criteria:[],whyList:[],fitLevel:'partial',fitLabel:'Ваш выбор',verifyPoints:[question],
    plainSummary:(member.skills?.length?'В профиле указаны '+member.skills.slice(0,4).join(', '):member.task)+'. '+
      (stock?'Сверка товарных остатков':'Работа по вашему ТЗ')+' в каталоге не подтверждена.'};
}
