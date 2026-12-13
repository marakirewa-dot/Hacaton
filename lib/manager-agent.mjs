import {documents} from './knowledge.mjs';
import {detectTopics,rankCompanies} from './matching.mjs';
import {provider,registration} from './providers.mjs';
import {companyServices} from './solutions.mjs';
import {cleanMessage} from './interview.mjs';
import {generate} from './yandex.mjs';
import {managerInstructions,dialogueInstructions} from './manager-prompt.mjs';
import {conversationTurn,offlineAnswer,splitCourtesy} from './manager-conversation.mjs';

export const agentName='ИИ-менеджер «Связки»';
export const defaultModel='aliceai-llm';
const bounded=(s,n)=>s.length>n?s.slice(0,n-1).replace(/\s+\S*$/u,'')+'…':s;
const scrub=(value,n=900)=>bounded(cleanMessage(String(value||'')
  .replace(/(?:https?:\/\/|www\.|#access=)\S+/giu,'[ссылка]')
  .replace(/(?:пароль|код доступа|токен|api[ _-]?key|password|bearer)\s*[:=]?\s*\S+/giu,'[скрыто]'))
  .replace(/[A-Za-z0-9_-]{24,}/g,'[скрыто]').replace(/(?<!\d)\d{8,}(?!\d)/g,'[число]'),n);
const words=text=>new Set((text.toLowerCase().replaceAll('ё','е').match(/[\p{L}\d]{3,}/gu)||[]).map(s=>s.slice(0,6)));
const compact=s=>s.replace(/\s+/g,' ').trim();
const casesById=new Map(documents.map(doc=>[doc.serviceId,doc]));

// Re-match the approved text. Never send intake messages, account fields, links,
// private files, destination addresses, or the full directory to the model.
export function managerProfile(company,brief){
  const card=provider(company);
  const regional=registration(company);
  const title=card?.specialization||'Уточнение требований';
  const topics=detectTopics(brief);
  const match=(!regional||regional.origin==='association')&&rankCompanies({problem:brief},topics).find(c=>c.id===company);
  const verified=match?.criteria?.filter(c=>c.met).map(c=>c.source?.serviceId)||[];
  const tokens=words(brief);
  const services=companyServices(company).map(({serviceId:id,title,kind,fact})=>{
    const doc=casesById.get(id);
    const overlap=[...words(title+' '+fact)].filter(w=>tokens.has(w)).length;
    const score=(verified.includes(id)?50:0)+(doc?.topicIds.some(t=>topics.includes(t))?20:0)+Math.min(overlap,15);
    return {id,title,kind,fact:scrub(fact,520),questions:doc?.questions||[],
      limitations:doc?.limitations||(regional?['Подтверждён только публичный профиль. Приём конкретного заказа, условия и стоимость согласует компания.']:[]),score};
  }).sort((a,b)=>b.score-a.score);
  // A lead source is not the deliverable when the goal is routing CRM deals.
  const crm=services.find(s=>/CRM/i.test(s.title));
  if(crm && /битрикс\s*24|bitrix24|amocrm|(?:в|настроить)\s+crm/iu.test(brief)
    && /карточк|ответственн|воронк|дубл|сделк/iu.test(brief)
    && !/(?:созда|сдела|обнов|разработ|передела|редизайн).{0,35}(?:сайт|лендинг|интерфейс)/iu.test(brief)){
    services.splice(0,services.length,crm);
  }
  const fit=services[0]?.score>=50&&!match?.criteria?.some(c=>c.partial)?'supported':
    ((!regional&&topics.length&&!match&&!services.some(s=>s.score>=20))?'outside':'check');
  return {id:company,name:scrub(card?.name||'Учебный профиль',140),title:scrub(title,150),task:scrub(card?.task,380),
    note:scrub(card?.qualification_note,250),services:services.map(({score,...doc})=>doc),fit};
}

const criteria={
  'm3-voice':'Проверить на тестовом звонке, что для свободного времени появилась ровно одна запись, а занятое время не подтверждено.',
  'm3-outbound':'Сверить результат тестового обзвона с ответом получателя. Отмена и перенос должны попадать в разные статусы.',
  'm11-support':'Сверить ответ с конкретным пунктом инструкции. Вопрос без источника должен перейти к оператору без выдуманного ответа.',
  'm11-rag':'Для каждого варианта показать исходный пункт базы знаний. Исключить варианты, нарушающие условия примера.',
  'm11-reports':'Сверить итог с исходными строками двух тестовых выгрузок и перечислить расхождения.',
  'm15-crm':'Проследить путь одной заявки от поступления до назначения ответственного. Повторное обращение не должно создавать дубликат.',
  'm10-trade':'Сопоставить движения одной позиции в учёте с контрольным остатком и указать источник каждого расхождения.',
  'm10-ecm':'На тестовом документе показать согласование, возврат на исправление и повторное согласование с историей изменений.',
  'dk-avanta-wifi':'На плане одной площадки отметить зоны покрытия и проверить вход гостя и изоляцию от рабочей сети.',
};
const testLine=brief=>brief.match(/^(?:Как проверить|Критерии? (?:при[её]мки|успеха)|Критерий (?:при[её]мки|успеха)|Проверка результата)\s*(?:[—:-]\s*|\n)([^\n]+)/imu)?.[1];
const taskLine=brief=>compact(brief.replace(/^(?:Техническое задание[^\n]*\n+)?(?:Задача\s*[—:-]?\s*)?/iu,'').split(/\n/)[0]).replace(/[. ;:,—]+$/u,'');
export function localPlan(profile,brief,events=[]){
  const service=profile.services[0];
  const title=service?.title||profile.title;
  const line=bounded(taskLine(scrub(brief,3000))||'Уточнить требования',240);
  const task='«'+line+'»';
  const unsupported=profile.fit!=='supported'||!service;
  const scope=unsupported?'Сопоставить задачу '+task+' с профилем «'+title+'». Подготовить вопросы по неподтверждённым требованиям.':
    'Разобрать на обезличенном примере задачу '+task+'. Направление проверки — «'+title+'».';
  const result=unsupported?'Список подтверждённых возможностей, пробелов и вопросов исполнителю. Отдельно указать, какие входные данные нужны для проверки.':
    bounded(testLine(brief)||criteria[service.id]||'Протокол проверки одного рабочего примера. Для каждого шага сопоставить ожидаемый и наблюдаемый результаты и отметить расхождения.',470);
  const questions=service?.questions||[];
  const question=unsupported?'Что важнее всего проверить при сравнении вашей задачи с этим профилем?':
    questions.find(q=>!brief.includes(q)&&
      !(q.includes('в конце звонка')&&/запис|перевести|переда(ть|вать)|подтвер/iu.test(brief))&&
      !(q.includes('актуальное расписание')&&/программе записи|таблиц|[YУ]CLIENTS|журнале/iu.test(brief)))||
      'Какой результат на одном примере вы считаете успешным?';
  const intro=(profile.fit==='outside'?'В карточке нет подтверждения, что компания выполняет такую задачу. ':
    unsupported?'Возможность выполнить все требования нужно уточнить. ':'')+
    (service?'В карточке «'+profile.name+'» указано направление «'+title+'».':'У «'+profile.name+'» есть только общий профиль — «'+title+'».');
  const next=events.some(e=>e.type==='message'&&e.role==='client')||testLine(brief)||brief.length>=450?'offer':'clarify';
  return {service:service?.id||'profile',fit:profile.fit,scope,result,next,
    reply:intro+' '+(next==='clarify'?question:unsupported?'Предлагаю начать со сверки требований.':'Предлагаю согласовать проверку на одном примере.')};
}

function schemaFor(profile){
  const text={type:'string'};
  const properties={service:{type:'string',enum:[...profile.services.map(s=>s.id),'profile']},
    fit:{type:'string',enum:['supported','check','outside']},next:{type:'string',enum:['clarify','offer','answer']},
    reply:text,scope:text,result:text};
  return {type:'object',properties,required:Object.keys(properties),additionalProperties:false};
}
const unsafe=/(?:@|https?:|www\.|#access|[\w-]{25,}|\+?\d[\s()-]*(?:\d[\s()-]*){8,}|\[скрыто\]|\[ключ\]|\[почта\]|\[телефон\]|парол|токен|api[-_ ]?key|секретн.{0,8}ключ|код (?:из |для )?(?:смс|входа|доступа|подтверждения)|₽|рубл|руб\.|тыс\.|предоплат|гарантир|обязуем|подписал|забронировал|назначил|отправил|мы (?:сделаем|внедрим|выполним|берём|готовы|предлагаем|предоставляем|занимаемся)|свяжемс|перезвон|телефон для связи|системн.{0,12}инструкци)/iu;
function validate(raw,profile,input){
  const data=JSON.parse(raw);
  for(const [k,format] of Object.entries(schemaFor(profile).properties)){
    if(typeof data[k]!=='string'||(format.enum&&!format.enum.includes(data[k])))throw Error('invalid_field');
  }
  for(const field of ['reply','scope','result']){
    const value=data[field]=compact(data[field]);
    if(value.length>({reply:720,scope:520,result:480})[field]||unsafe.test(value)||/[\0-\x1f\u202a-\u202e\u2066-\u2069]/u.test(value))
      throw Error('unsafe_reply');
  }
  if(!data.reply||data.next==='offer'&&(!data.scope||!data.result))throw Error('incomplete_reply');
  if(data.service==='profile'&&data.fit==='supported')data.fit='check';
  if((profile.fit==='outside'||data.service?.startsWith('okved-'))&&data.fit==='supported')throw Error('unsupported');
  if(!profile.services.length&&data.fit==='supported')throw Error('unsupported');
  // A generated amount, KPI or delivery commitment cannot silently enter the offer.
  const numbers=new Set(input.match(/\d+(?:[.,]\d+)?/g)||[]);
  if(((data.scope+' '+data.result).match(/\d+(?:[.,]\d+)?/g)||[]).some(n=>!numbers.has(n)))throw Error('unverified_number');
  return data;
}
export async function cloudPlan({settings,fetcher,profile,row,timeout=9000,turn=conversationTurn(profile,row)}){
  // Keep the unresolved business question across lengthy small talk. Do not send
  // either half of a local aside, including a refused request, to the model.
  const messages=[];
  for(let i=row.events.length-2;i>=0&&messages.length<8;i--){
    const e=row.events[i];
    if(e.type!=='message'||!e.text||e.forMediator||e.aside||e.role==='client'&&row.events[i+1]?.aside)continue;
    if(!turn.readOnly&&(e.discussion||e.role==='client'&&row.events[i+1]?.discussion))continue;
    const content=e.role==='client'?splitCourtesy(e.text).text:e.text;
    if(content)messages.unshift({role:e.role,text:scrub(content,700)});
  }
  const current=scrub(turn.text,700);
  const offer=row.events.findLast(e=>e.type==='offer')?.offer;
  const proposed=offer&&{scope:scrub(offer.scope,800),result:scrub(offer.result,600),clarifications:scrub(offer.changes,450)};
  const input=JSON.stringify({profile,brief:scrub(row.brief,3000),messages,proposed,stage:row.stage,current,replyOnly:!!turn.readOnly});
  const signal=AbortSignal.timeout(timeout);
  const schema=turn.readOnly?{type:'object',properties:{reply:{type:'string'}},required:['reply'],additionalProperties:false}:schemaFor(profile);
  const raw=await generate(settings,{instructions:turn.readOnly?dialogueInstructions:managerInstructions,input,temperature:turn.readOnly?0.35:0.15,
      max_output_tokens:600,text:{format:{type:'json_schema',name:turn.readOnly?'svyazka_answer':'svyazka_deal_manager',strict:true,schema}}},
    (url,options)=>fetcher(url,{...options,signal:AbortSignal.any([signal,options.signal])}));
  if(turn.readOnly){
    const {reply}=JSON.parse(raw);
    return validate(JSON.stringify({reply,service:'profile',fit:'check',next:'answer',scope:'',result:''}),profile,input);
  }
  return validate(raw,profile,input);
}

// Only the application advances a deal. A response is advice, never a command.
export async function managerAnswer({profile,row,settings,fetcher,timeout,turn=conversationTurn(profile,row),onCloud}){
  const plan=await prepareReply({profile,row,settings,fetcher,timeout,turn,onCloud});
  if(turn.prefix&&!plan.reply.startsWith(turn.prefix))plan.reply=turn.prefix+' '+plan.reply;
  return plan;
}
async function prepareReply({profile,row,settings,fetcher,timeout,turn,onCloud}){
  const text=turn.text;
  const local=localPlan(profile,row.brief,row.events);
  const answer=reply=>({...local,reply,next:'answer',source:'local'});
  if(turn.reply)return {...answer(turn.reply),aside:turn.aside};
  let plan=local,source='local';
  if(settings?.key&&settings?.folder&&fetcher){
    onCloud?.();
    try{plan=await cloudPlan({profile,row,settings,fetcher,timeout,turn});source='yandex'}catch{/* Approved catalogue data remains available offline. */}
  }
  // No model field, including an erroneous offer, can convert a question into terms.
  if(turn.readOnly)return source==='yandex'?{...answer(plan.reply),source}:answer(offlineAnswer(row,text));
  if(source==='local'&&text){
    if(profile.id&&detectTopics(text).length&&managerProfile(profile.id,text).fit==='outside'){
      const review=localPlan({...profile,fit:'outside'},row.brief,row.events);
      return {...review,next:row.stage==='offer'?'answer':'offer',source:'local',
        reply:'В карточке «'+profile.name+'» нет подтверждения этого направления. '+(row.stage==='offer'?'Ранее предложенные условия оставил без изменений.':'Предлагаю ограничиться сверкой требований с профилем.')};
    }
    if(/сколько|стоимост|бюджет|цен[ауы]/iu.test(text))plan.reply='Стоимость работ определяет компания после оценки. Здесь можно согласовать только учебную сумму, без оплаты.';
    else if(/чем занима|что уме|какие услуг|что (?:вы )?можете/iu.test(text))
      return answer('По данным каталога «'+profile.name+'» — '+(profile.services.map(s=>s.title).join(', ')||profile.title)+'. Состав конкретного проекта нужно уточнить.');
    else plan.reply='Уточнение сохранено. '+(profile.fit==='supported'?'Предлагаю проверить результат на одном примере.':'Предлагаю сначала разобрать, что подтверждено профилем и что нужно уточнить у компании.');
  }
  const revise=row.stage==='offer'&&turn.edit;
  const priorMessage=row.events.findLast(e=>e.agent&&e.type==='message'&&!e.aside)?.text;
  if(priorMessage&&plan.reply.startsWith(priorMessage)){
    plan.reply=plan.reply.slice(priorMessage.length).trim()||'Уточнение сохранено. Проверим результат на тестовом примере.';
  }
  if(row.stage==='offer')plan.next=revise?'offer':'answer';
  else if(turn.wantsTerms||plan.next==='clarify'&&(priorMessage||testLine(row.brief))||plan.next==='answer'&&!text)plan.next='offer';
  if(plan.next==='clarify'&&!plan.reply.includes('?'))plan.reply=bounded(plan.reply,575)+' '+(local.reply.split('. ').at(-1)?.endsWith('?')?local.reply.split('. ').at(-1):'Какой результат нужно получить на одном примере?');
  if(plan.fit==='outside'||!profile.services.length||profile.fit==='outside'){
    plan.fit=profile.fit==='outside'?'outside':plan.fit==='supported'?'check':plan.fit;
    const review=localPlan({...profile,fit:plan.fit},row.brief,row.events);
    plan.scope=review.scope;plan.result=review.result;
    if(row.stage==='offer')plan.next='answer';
    if(plan.fit==='outside'&&!/не (?:подтвержд|указ|описан|заявл|вход|найден)|нет |отсутству|не могу подтвердить/iu.test(plan.reply))plan.reply=review.reply;
  }
  if(plan.next==='offer'&&plan.reply.includes('?')){
    plan.reply=plan.reply.split(/(?<=[.!?])\s+/u).filter(s=>!s.includes('?')).join(' ');
    plan.reply=(plan.reply?plan.reply+' ':'')+'Проверьте предложенные условия и время встречи.';
  }
  if(plan.next==='offer'&&text&&!turn.onlyTerms&&plan.fit!=='outside'&&profile.services.length){
    // Keep an explicit clarification visible and editable before it can enter the agreement.
    const clarification=compact(scrub(text,1800))
      .replace(/(?:^|[.!\s]+)(?:(?:пожалуйста|давайте)[, ]+)?(?:предложите (?:встречу|условия)|перейд[её]м к условиям|к условиям|добавьте это в условия|назначим встречу)[.! ]*$/iu,'')
      .replace(/^(?:пожалуйста[, ]+)?(?:добавь(?:те)?|включи(?:те)?) (?:в проверку|в критерии|в условия|в тз|в договор) /iu,'').trim();
    const prior=row.events.findLast(e=>e.type==='offer')?.offer;
    const notes=[prior?.changes,(plan.fit==='check'?'Проверить применимость требования — ':'')+clarification].filter(Boolean).join('\n');
    if(clarification.length>=6&&notes.length<=450&&!unsafe.test(clarification)&&!clarification.includes('?')&&
       !/^(?:пока не знаю|без уточнений|подходит|согласен|хорошо|давайте|нужна встреча|да,? давайте)[.!\s]*$/iu.test(clarification)&&
       !/не (?:добав|включ)|добавлять .{0,45}не буду/iu.test(plan.reply)){
      plan.clarification=notes;
      if(prior&&/(?:добав|включи|дополн|ещ[её]|также|плюс )/iu.test(text)&&!/вместо|замени|исключи/iu.test(text)){
        // A new test is in addition to the agreed scope, not a replacement for it.
        plan.scope=prior.scope;
        plan.result=prior.result;
      }
      if(revise&&source==='local')plan.reply='Добавил ваше уточнение в проект условий. Проверьте формулировку в новой версии, её можно изменить до согласования.';
    }else if(revise&&source==='local')return answer('Добавьте точную формулировку через «Изменить условия». Можно указать до 450 символов, без контактных данных.');
  }
  return {...plan,scope:plan.scope||local.scope,result:plan.result||local.result,source};
}
