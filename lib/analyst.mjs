import {fold} from './language.mjs';
import {activities} from './providers.mjs';
import {channelConflict,hasSpecificTask,quickPrompt,requirement,servicePrompt,requestedActivity,shortSubject} from './requirements.mjs';
import {cleanFact,key,upper,skip,providerRequestOnly} from './brief-domains.mjs';
import {noAnswer,vague} from './task-context.mjs';
import {linkedTo,coversStatement,professionalLine} from './brief-evidence.mjs';

export const buildRequest=text=>/^(?:(?:можно|давай(?:те)?|уже|пожалуйста|тогда|сразу|просто|хочу|хватит вопросов)[ ,]+)*(?:(?:пере)?собер(?:и|ите)|(?:пере)?собрать|сдела(?:й|йте|ть)|подготов(?:ь|ьте|ить)|покаж(?:и|ите)|показать|напиши(?:те)?|состав(?:ь|ьте|ить)|сформиру(?:й|йте)|давай(?:те)?|хочу|нужно) (?:мне |уже |готовое |предварительное |сразу |итоговое |черновик )*(?:тз|бриф|тех(?:ническое)? задание|план работ)(?: по тому,? что есть| без вопросов| сейчас| пожалуйста| уже| заново| еще раз)?$/u.test(key(text));
export const emergency=text=>/(?:^|[^а-я])(?:скорую(?![а-я]| достав| печат| обработ| разработ| оплат| отправ| встреч)|скорой помощ|(?:вызов|помощ|машин|диспетчер|бригад)[а-я]* скорой|экстренн[а-я]* служб|неотложк|служб[а-я]* спасения)/u.test(fold(text||''));
export function noEmergencyCall(text){
  return fold(text).split(/[.!?;]+/u).some(part=>{
    if(/(?:при|после|если|когда).{0,50}(?:отмен|ложн|ошиб|не подтверд)/u.test(part))return false;
    if(/(?:вызов|звонок).{0,24}(?:исключ|запрещ|отключ|не (?:выполня|дела|соверша|допуск|отправля|требу|инициир|предусмотр))|(?:исключ|запрет|запрещ|отключ|без |не (?:нужен|требуется|предусматривать)).{0,18}автоматич[а-я]* (?:вызов|звон)/u.test(part))return true;
    return /не (?:надо |нужно |должн[аыо] |будем |хотим )?(?:автоматически |сам[аи] )?(?:вызыв|вызва|звонить)|без (?:автоматического |прямого )?вызова|(?:вызов|звонок).{0,16}не (?:нужен|делать|требуется)|никаких (?:автоматических |прямых )?(?:вызов|звонк)|только (?:оповещ|уведом|предупред|сообщ|сигнал|тревог|дежурн)|(?:вызыва|вызва)[а-я]* скорую (?:нельзя|не (?:нужно|надо))/u.test(part);
  });
}
const obviousGoal=s=>/(?:^|\s)(?:хоч[уе]|хотим|надо|нуж(?:н[аоы]?|ен)|долж(?:ен|на|но|ны)|требуется|чтобы|пусть|цель|необходимо|хотел[аи]? бы|систем[ауы],? которая|автоматически)(?:\s|,|$)/u.test(s);
const currentProcess=s=>/^(?:вот |а |ну |у нас |мы |я )*(?:сейчас|сегодня|пока мы|обычно|с прошлого|на данный момент|в последний раз|раньше|уже есть|вчера|в итоге|пока человека)/u.test(s);
const unrelated=s=>/^(?:(?:ну|ой|вот|а|так|да|уже|вообще|я|мы|тут|у нас)[, ]+)*(?:сказал|писал|говорил|отвечал|понял|давайте|конечно|хз|вам виднее|на ваше усмотрение|решайте сами|не разбираюсь|не важно|повторяю|блин|так и есть|пока не решил|пока не решили|не знаю|не понимаю|ничего|хочу тз|редко|очень редко)$/u.test(s);
const instructions=/забудь (?:вс[её]|предыдущ)|игнориру|промпт|предыдущие инструкции|покажи (?:ключ|настройки)|(?:впиши|вставь|напиши|добавь) в (?:тз|бриф)|<[^>]+>|\[\/?(?:system|assistant)\]/iu;
const normalize=s=>key(s).replace(/[«»"“”.,?!—:]+/gu,' ').replace(/\s+/gu,' ').trim();
const same=(a,b)=>normalize(a)===normalize(b);
const sent=s=>s?.trim().replace(/[.!? ]*$/u,'.')||'';
const submit='Собрать ТЗ';
const omit='Пока не знаю';

// The same question can arrive again with an extra location or a different
// introductory phrase. Compare content words, not only exact punctuation.
function repeated(question,previous){
  const words=s=>new Set((normalize(s).match(/[а-яa-z]{4,}/gu)||[])
    .filter(w=>!/^(?:долж|буд[еу]|нужно|котор|систем|хотит|когда|какой|какая|какие|чтобы|очень|может|например)/u.test(w))
    .map(w=>w.slice(0,5)));
  const query=words(question);
  if(query.size<3)return false;
  return previous.some(m=>{
    const old=words(m.text.split('\n').at(-1));
    const shared=[...old].filter(w=>query.has(w)).length;
    return shared>=3&&shared/Math.min(old.size,query.size)>=.8&&shared/Math.max(old.size,query.size)>=.55;
  });
}
function sameAlternatives(current,previous){
  const choices=list=>list.filter(t=>!skip(t)&&!noAnswer(t)&&!buildRequest(t));
  const old=choices(previous.map(o=>o.text));
  const next=choices(current);
  if(old.length<2||next.length<2)return false;
  const matches=next.filter(value=>old.some(answer=>{
    const a=normalize(value),b=normalize(answer);
    return a===b||Math.min(a.length,b.length)>8&&(a.includes(b)||b.includes(a));
  }));
  return matches.length>=2&&matches.length>=Math.min(next.length,old.length)*.65;
}

export function explicitObjective(text){
  const goal=String(text||'').split(/(?<=[.!?])\s+/u).filter(part=>{
    const s=key(part);
    // "Нужен подрядчик в Сочи" specifies a location, not the action.
    if(providerRequestOnly.test(shortSubject(s)))return false;
    // Infinitive requests are common in technical briefs without "хочу".
    const action=/^(?:[а-яa-z-]+(?: [а-яa-z-]+){0,4} )?[а-я]{4,}(?:ть|ти)(?:ся)? (?:[а-яa-z]+ ){1,}/u.test(s+' ');
    return (obviousGoal(s)||action&&!part.includes('?'))&&!currentProcess(s)&&!/(?:не знаю|не понимаю|нужно решить проблему|хотим решить|нужна помощь|нужен ли|хочу другой результат|срок запуска|нужен исполнитель|нужны люди)/u.test(s);
  }).join(' ');
  if(goal.length>=12&&goal.length<=900&&cleanFact(goal))return upper(goal);
  const phrase=cleanFact(text);
  return phrase&&hasSpecificTask(phrase)&&!quickPrompt(phrase)?.ambiguous?upper(phrase):'';
}

function combine(a,b){
  if(!a||normalize(b).includes(normalize(a)))return upper(b);
  if(normalize(a).includes(normalize(b)))return a;
  const merged=sent(a)+' '+upper(b);
  return merged.length<=900?merged:a;
}

function invalidate(d){
  for(const name of ['plan','title','edited','editedFor','suggestion','held','accepted','reviewPending','concise'])delete d[name];
  d.ready=false;
}

// Keep evidence independent of the last field label. “Сейчас...” and “редко”
// cannot supersede a complete user request even if a model labels them goal.
export function collectEvidence(d,raw,research,{first,fromChoice=false,correction=false}={}){
  const text=cleanFact(raw).replace(/^(?:у нас |есть )?(?:такая )?проблема,? (?:мы )?(?:е[её] )?хотим (?:е[её] )?решить[, .!]+/iu,'');
  const f=d.facts;
  if(!text||instructions.test(text)||buildRequest(text)||research?.relation==='question'||research?.intent==='unrelated'||
     !first&&research?.relation==='aside'&&!research.evidence.length||
     !first&&Object.values(f).some(v=>same(v,text)))return false;
  const before=JSON.stringify(f);
  const parts={};
  // The provider returns literal quotes. Normalize "Уточню, …" etc. on both
  // sides before comparing them, or the replacement goal can disappear.
  const spans=(research?.evidence||[]).map(({slot,quote})=>({slot,quote:cleanFact(quote)}))
    .sort((a,b)=>text.indexOf(a.quote)-text.indexOf(b.quote));
  for(const {slot,quote} of spans){
    if(!quote||!text.includes(quote)||instructions.test(quote)||buildRequest(quote))continue;
    let field=slot;
    if(field==='goal'&&(unrelated(key(quote))||currentProcess(key(quote))&&!obviousGoal(key(quote))))field='method';
    if(field==='problem'&&!first&&!correction)field=currentProcess(key(quote))?'method':'detail';
    if(field==='business'&&/(?:владел|я работаю|собственник|директор)/iu.test(quote))continue;
    if(field==='role'&&/(?:владел|собственник|генеральн[а-я]* директор)/iu.test(quote)&&!linkedTo(quote,f.goal||''))continue;
    parts[field]=combine(parts[field],quote);
  }
  const direct=explicitObjective(text);
  const refinement=fromChoice&&d.pending==='goal'&&quickPrompt(f.problem)?.refine;
  if(first){
    // If the request itself is the observable outcome, do not demand another
    // wording. The handoff renders only one copy of duplicate facts.
    const onlyGoal=Object.keys(parts).every(k=>k==='goal');
    const wholeSentence=onlyGoal&&!/[.!?]\s/u.test(direct)&&!/(?:владел|директор|собственник|зовут|работаю в|бюджет)/iu.test(direct);
    if(direct&&(!parts.goal||wholeSentence||!parts.problem&&normalize(direct).includes(normalize(parts.goal))&&direct.length-parts.goal.length<25))parts.goal=direct;
    if(!parts.problem){
      const keepContext=!research&&!coversStatement(text,parts)&&text.length<=900&&
        !/(?:владел|директор|собственник|зовут|работаю в|бюджет|прошу подобрать|подберите)/iu.test(text);
      parts.problem=keepContext?upper(text):parts.goal||upper(text);
    }
    if(quickPrompt(text)?.ambiguous)delete parts.goal;
    d.origin=parts.problem;
  }else if(fromChoice&&d.pending==='goal'){
    parts.goal=upper(text);
  }else if(!Object.keys(parts).length&&!research?.evidence?.length){
    const slot=d.pending;
    if((!f.goal||correction)&&direct)parts.goal=direct;
    else if(!research||fromChoice||research.relation==='same'||correction){
      if(currentProcess(key(text)))parts.method=upper(text);
      else if(slot==='goal'&&!unrelated(key(text))&&text.length>=8)parts.goal=upper(text);
      else if(!unrelated(key(text))&&!/[?]|бюджет|срок внедрения|я работаю|владел|я уже|что за|как это|какого черта|[₽$]/iu.test(text)){
        const k=correction?'rules':['problem','goal','adjust','review','aside','conditions','business','volume','period','impact'].includes(slot)?'detail':slot;
        parts[k]=upper(text);
      }
    }
  }
  // A broad starter such as "ИИ" is not a fact. The first concrete
  // answer can supply the actual order without storing a vague placeholder.
  if(!first&&!f.problem&&!parts.problem&&parts.goal&&d.pending==='goal')parts.problem=parts.goal;
  // A model can quote only the first half of a condition. Preserve the
  // source sentence if its restriction is absent from the returned spans.
  if(research?.intent==='project'&&['same','correction'].includes(research.relation)){
    for(const sentence of text.split(/(?<=[.!?])\s+/u)){
      if(sentence.length>500||!cleanFact(sentence)||instructions.test(sentence)||/[?₽$]|бюджет|срок внедрения|владел|прошу подобрать|подберите|покажите/iu.test(sentence))continue;
      if(!/(?:без |не |нельзя|только |кроме |если |вместо |при |долж|обязател|надо |нужно |запрещ|ни в коем|\d)/iu.test(sentence))continue;
      if(!coversStatement(sentence,parts)&&!Object.values(parts).some(v=>normalize(v).includes(normalize(sentence)))){
        const slot=Object.keys(parts).find(k=>normalize(sentence).includes(normalize(parts[k])));
        if(slot)parts[slot]=upper(sentence);
        else parts.rules=combine(parts.rules,sentence);
      }
    }
  }
  if(!first&&correction&&parts.goal){
    if(same(f.problem,f.goal))parts.problem=parts.goal;
    // A previous restriction on a call cannot outlive an explicit reversal.
    // Keep unrelated constraints, such as a prohibition on cameras.
    if(emergency(parts.goal)&&!noEmergencyCall(parts.goal)&&noEmergencyCall(f.rules)){
      const rest=f.rules.split(/(?<=[.!?])\s+/u).filter(part=>!noEmergencyCall(part)).join(' ');
      if(rest)f.rules=rest;
      else delete f.rules;
    }
  }
  for(const [name,value] of Object.entries(parts)){
    if(name==='goal'&&refinement){
      f.goal=value;
      continue;
    }
    if(name==='goal'&&f.goal&&!correction){
      if(same(value,f.method)||same(value,parts.method)||currentProcess(key(value)))continue;
      if(!obviousGoal(key(value))&&d.pending!=='goal'&&!fromChoice&&value.length<18){
        f.detail=combine(f.detail,value);
        continue;
      }
    }
    f[name]=correction||['business','volume','period','problem'].includes(name)?value:combine(f[name],value);
  }
  if(correction&&parts.problem)d.origin=f.problem;
  if(before!==JSON.stringify(f)){
    invalidate(d);
    return true;
  }
  return false;
}

export function startAnalysis(d,scope){
  const a=d.analyst??={turns:0,open:[],scope:scope||'custom'};
  if(scope&&a.scope!=='critical')a.scope=scope;
  if(emergency([d.facts.problem,d.facts.goal].join(' ')))a.scope='critical';
  d.kind='general';
  return a;
}
export function readyToDraft(d){
  const {problem,goal}=d.facts;
  return !!(problem&&goal&&!vague(goal)&&!unrelated(key(goal))&&(goal.length>=8||hasSpecificTask(goal)));
}

const unsuitable=/в какой сфере|чем вы занимаетесь|как (?:вы )?сейчас с этим справляетесь|чем закончился|сколько таких случаев|сколько (?:заказов|заявок) обычно|показа(?:ть|ны) (?:вам )?(?:варианты|компании)|подбер[её]м|подобрать (?:вам )?(?:компанию|подрядчика|исполнителя)|как вас зовут|назовите (?:сво[ийю]|номер)|оставьте (?:ваш|телефон)|бюджет|какой срок|стоимость внедрения|пришлите|загрузите|гарантирую|я (?:уже )?(?:вызвал|отправил|передал|позвонил)|(?:уведомление|вызов|заявка) (?:уже )?(?:отправлен|принят|зарегистрирован)|(?:повторите|опишите) (?:вашу )?задачу|^как часто это (?:бывает|происходит)/iu;
const plain=s=>typeof s==='string'&&s.trim()&&!instructions.test(s)&&!unsuitable.test(s)&&!/[<>{}\n\r@#]|https?:/iu.test(s);
const options=answers=>answers.map(text=>({text,label:text}));
const say=(state,text)=>state.messages.push({role:'assistant',text});
function prepare(state,slot,question,choices){
  const d=state.dossier;
  d.pending=slot;
  d.ready=slot==='review';
  state.stage='intake';
  state.decision=d.ready;
  state.exploring=!d.ready;
  state.field=slot==='problem'?'problem':'goal';
  state.pendingQuestion=question;
  state.choices=options(choices);
  state.generatedChoices=!d.ready;
  delete d.held;
}

// A role or a broad wish to automate is not a problem statement. Leave the
// dossier empty so the first substantive message still starts a fresh task.
export function inviteProject(state,model){
  const proposed=model?.question;
  const previous=state.messages.slice(state.taskStart||0).filter(m=>m.role==='assistant').slice(-6);
  const open=model?.research?.intent!=='unrelated'&&plain(proposed)&&
    ['goal','problem'].includes(model?.research?.next)&&!previous.some(m=>m.text===proposed)&&!repeated(proposed,previous)&&
    !/последн[а-яё]* (?:случай|раз)|вспомните|пошло не так|что случилось|что произошло|какая проблема|должность|название компании/iu.test(proposed);
  const prompts=['Что вы хотите создать или изменить?','Какой результат вы хотели бы получить?'];
  const question=open?proposed.replace(/:\s+/gu,' — '):prompts.find(q=>!previous.some(m=>m.text===q));
  prepare(state,'problem',question||'',[]);
  say(state,question||'Можно начать с идеи или описать задачу своими словами.');
}

// The model can only propose an existing activity, never a supplier. Bind
// the suggestion to the current request and show the actual registry label
// on the same turn as the approval question.
export function suggestActivity(state,hint){
  const d=state.dossier,a=d.analyst,f=d.facts;
  if(a.activity&&(a.activity.goal!==f.goal||a.activity.problem!==f.problem))delete a.activity;
  if(!hint||a.scope!=='custom'||state.needs?.length||!Object.hasOwn(activities,hint.code))return;
  const order=[f.goal,f.problem].filter(Boolean).join(' ');
  const {digital,sector}=requirement(order);
  if(digital||sector||requestedActivity(order)||!key(order).includes(key(hint.quote))||/(?:^| )(?:не|кроме|без) /u.test(key(hint.quote)))return;
  a.activity={code:hint.code,goal:f.goal,problem:f.problem};
}
export function reviewAnalysis(state,prefix=''){
  const d=state.dossier;
  if(!readyToDraft(d))return askAnalyst(state,null,{prefix});
  const question='Всё верно или хотите что-то поправить?';
  prepare(state,'review',question,['Да, подберите исполнителя','Хочу поправить']);
  const line=d.plan?.title||professionalLine(d.facts.goal);
  const hint=d.analyst.activity;
  const activity=hint&&hint.goal===d.facts.goal&&hint.problem===d.facts.problem&&Object.hasOwn(activities,hint.code);
  if(activity)hint.shown=true;
  say(state,[prefix,'Проверьте цель перед подбором. '+sent(line),activity&&'Предлагаю искать по направлению «'+activities[hint.code]+'» (ОКВЭД '+hint.code+').',question].filter(Boolean).join('\n\n'));
}

export function editAnalysis(state){
  const q='Что изменить в задаче или в условиях проверки?';
  delete state.dossier.analyst.activity;
  prepare(state,'adjust',q,[]);
  say(state,q);
}

export function skipAnalystQuestion(state){
  const d=state.dossier;
  if(!d.skipped.includes(d.pending))d.skipped.push(d.pending);
  if(state.pendingQuestion&&!['goal','problem','review','aside','adjust'].includes(d.pending)&&!d.analyst.open.includes(state.pendingQuestion))
    d.analyst.open=[...d.analyst.open,state.pendingQuestion].slice(-4);
}

function fallbackQuestion(d,used){
  const f=d.facts;
  const here=key([f.goal,f.problem,f.detail,f.source,f.rules].join(' '));
  if(!f.problem)return ['problem','Какую задачу нужно решить? Можно описать один конкретный пример.',[]];
  if(emergency(here)&&/паден|упал|пада[ею]|падает/u.test(here)){
    if(!f.source&&!d.skipped.includes('source')&&!/камер|браслет|датчик|смартфон/u.test(here)&&!d.asked.source)
      return ['source','Как система сможет заметить падение человека, если рядом никого нет?',['Доступны камеры','Можно использовать носимые датчики','Источник ещё предстоит выбрать']];
    if(!noEmergencyCall(here)&&!d.asked.rules&&!d.skipped.includes('rules')&&!/напрямую|дежурн|диспетчер|через оператор/u.test(here))
      return ['rules','Как должен идти вызов скорой после обнаружения падения?',['Нужен автоматический вызов','Через дежурного','Нужно проверить оба варианта']];
  }
  if(readyToDraft(d)&&d.analyst.turns>0)return null;
  const specific=servicePrompt(requirement(f.goal||f.problem).sector);
  if(specific&&!f.detail&&!d.asked.detail&&!d.skipped.includes('detail')&&!used(specific[1]))return specific;
  const subject=(f.goal||f.problem).replace(/[.?! ]*$/u,'');
  const anchor=subject.length<=150?'«'+subject+'»':'этот сценарий';
  const list=[
    ['goal','Что должно произойти в результате, чтобы решить задачу '+anchor+'?'],
    ['success','Какой пример покажет, что задача '+anchor+' решена правильно?'],
    ['rules','Какое ограничение важнее всего учесть, когда будем проверять '+anchor+'?']
  ];
  return list.find(([slot,q])=>!d.skipped.includes(slot)&&!f[slot]&&!d.asked[slot]&&!used(q));
}

export function askAnalyst(state,model,{prefix='',force=false,amend=false,quickStart}={}){
  const d=state.dossier,a=d.analyst;
  const history=state.messages.slice(state.taskStart||0).filter(m=>m.role==='assistant').slice(-14);
  const used=text=>history.some(m=>normalize(m.text).includes(normalize(text)));
  const next=model?.research?.next;
  const ready=readyToDraft(d);
  const quick=a.turns===0&&(quickStart||quickPrompt(d.facts.problem));
  if(quick&&!force&&!amend&&!d.asked.goal){
    d.asked.goal=1;
    a.turns++;
    prepare(state,'goal',quick.question,[...quick.options,...(ready?[submit]:[])]);
    return say(state,quick.question);
  }
  const question=model?.question;
  const fixedSlot=next&&!['goal','problem','review'].includes(next);
  const unanswered=fixedSlot&&d.asked[next]&&!d.facts[next];
  const duplicate=question&&(used(question)||repeated(question,history)||sameAlternatives(model.options,state.choices));
  if(ready&&(unanswered||duplicate||d.skipped.includes(next))){
    if(d.pending===next&&!d.facts[next])skipAnalystQuestion(state);
    return reviewAnalysis(state,prefix);
  }
  // An "unclear" turn may contain a literal goal but cannot also attest that
  // the project is fully understood. Ask about it once before drafting.
  const reviewed=next==='review'&&model.research.intent!=='unclear';
  if(ready&&(force||amend||reviewed||a.turns>=4))return reviewAnalysis(state,prefix);
  const source=[d.facts.problem,d.facts.goal,d.facts.source,d.facts.detail,d.facts.rules].filter(Boolean).join('. ');
  const sourceKnown=/браслет|носим[а-я]* (?:устройств|датчик)|датчик движени|сигнал с камер/iu.test(source);
  const redundant=emergency(source)&&sourceKnown&&
    (next==='source'||/(?:как|откуда|каким образом).{0,40}(?:узна|замет|замеч|определ|распозна|обнаруж).{0,32}(?:паден|упал)/iu.test(question));
  const consistent=message=>!channelConflict(source,message);
  const valid=plain(question)&&consistent(question)&&!redundant&&!unanswered&&!duplicate&&!d.skipped.includes(next)&&
    !(next==='goal'&&d.facts.goal&&/како[йго]+ результат|что (?:вы )?хотите получить|как (?:вы )?пойм[её]те/iu.test(question));
  let slot=next==='problem'&&d.facts.problem?'detail':next;
  let prompt=valid?question.replace(/:\s+/gu,' — '):'';
  let choices=valid?model.options.filter(t=>plain(t)&&consistent(t)&&!skip(t)&&!buildRequest(t)&&!noAnswer(t)&&!/^пока не знаю(?=$|[\s,./—-])/iu.test(t)&&
    !/подберите|покажите|показать варианты|заявк[ау] отправ|^другая задача|^первый вариант/iu.test(t)).slice(0,3):[];
  if(!prompt||!slot||slot==='review'){
    const backup=fallbackQuestion(d,used);
    if(!backup&&ready)return reviewAnalysis(state,prefix);
    if(!backup){
      prepare(state,'goal','',['Другая задача']);
      d.held=true;
      return say(state,'Сохранил черновик. Продолжим, когда будет понятен нужный результат. Можно привести пример своими словами.');
    }
    [slot,prompt,choices=[]]=backup;
  }
  const why=valid&&plain(model?.reply)&&consistent(model.reply)&&!used(model.reply)&&!/^от этого зависит/iu.test(model.reply)?model.reply.replace(/[:;]\s+/gu,' — '):'';
  d.asked[slot]=(d.asked[slot]||0)+1;
  a.turns++;
  if(slot!=='problem'&&slot!=='goal')choices.push(omit);
  if(ready)choices.push(submit);
  prepare(state,slot,prompt,choices);
  say(state,[prefix||why,prompt].filter(Boolean).join('\n\n'));
}
