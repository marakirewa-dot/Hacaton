import {fold} from './language.mjs';
import {cleanMessage,labels} from './interview.mjs';
import {workScope} from './work-scope.mjs';
import {vague,category,publicFact,networkFault,unresolvedTicket,ticketFlow,slotBooking,documentTitle,proposalHeading} from './task-context.mjs';
import {trialText} from '../public/practice.js';
import {handoff} from './handoff.mjs';

const norm=s=>fold(s).replace(/[.!?;]+$/u,'');
const clean=s=>publicFact(cleanMessage(String(s||''))).replace(/^(?:[Дд]ругая задача|[Нн]овая задача|[Уу]точню)\s*[,.:—-]\s*/u,'')
  .replace(/[,;]?\s*(?:что делать|как быть|кого посоветуете|подберите (?:нам |мне )?(?:исполнителя|компанию))\s*[.?!]*$/iu,'').trim();
const measured=/^(?:около |до |примерно |в среднем |в день |в месяц )?\d+ |^(?:сразу |только )?(?:на всех|на одном|по кабелю|по wi.fi|вручную|скан|текстов[а-я]* pdf)|^.*(?:больше|меньше), чем в уч[её]те/iu;
const known=(s,lines)=>lines.some(line=>norm(line).includes(norm(s)));

function factsFor(state,brief){
  const facts=Object.fromEntries(Object.keys(labels).map(k=>[k,clean(brief[k])]).filter(([,v])=>v));
  if(vague(facts.problem)&&!vague(facts.goal)){
    facts.problem=facts.goal;
    delete facts.goal;
  }
  if(category(facts.goal)||known(facts.goal,[facts.problem]))delete facts.goal;
  // A quoted fragment can omit the unit or impact. Only retain additional
  // evidence scoped to this task. An edited/replaced brief resets this set.
  const seen=Object.values(facts);
  const extra=[];
  for(const entry of Object.values(state.taskDetails||{})){
    const line=clean(entry);
    if(!line||known(line,seen))continue;
    const key=['problem','goal'].find(k=>facts[k]&&norm(line).includes(norm(facts[k])));
    if(key){
      facts[key]=line;
    }else extra.push(line);
    seen.push(line);
  }
  if(extra.length)facts.details=extra.join(' ');
  return facts;
}

export function specification(state,brief,analysis,interview){
  if(state.dossier?.facts.problem)return handoff(state,brief,analysis,interview);
  const facts=factsFor(state,brief);
  const text=[facts.problem,facts.goal,facts.details].filter(Boolean).join(' ');
  if(vague(facts.problem)||unresolvedTicket(text)){
    return {text:'',copy:'',rows:[],questions:[['Задача',unresolvedTicket(text)?'Когда и как клиент получает талон?':'Опишите один рабочий случай и что должно получиться вместо этого.']]};
  }
  const plan=workScope(state,facts,analysis);
  const rows=[];
  const add=(label,value)=>{if(value)rows.push([label,value])};
  let title=facts.problem;
  if(unresolvedTicket(title)&&ticketFlow(text)){
    title=slotBooking(text)?'Организовать выдачу талонов по предварительной записи':'Организовать выдачу талонов в очереди';
  }
  add('Задача',title);
  add(labels.business,facts.business);
  const detail=measured.test(facts.goal)||networkFault(facts.problem)&&!/хот|нуж|долж|чтобы|устран|восстанов/iu.test(facts.goal);
  add(detail?'Подробности':labels.goal,facts.goal);
  add('Дополнительно',facts.details);
  if(facts.tools&&!known(facts.tools,[text]))add('Системы и процесс',facts.tools);
  add(labels.budget,facts.budget);
  add(labels.timing,facts.timing);
  const lines=rows.map(([k,v])=>k+' — '+v);
  const proposed=[];
  if(plan.result&&!known(plan.result,lines))proposed.push('Результат — '+plan.result);
  proposed.push('Что сделать — '+plan.action);
  const trial=trialText(interview);
  if(!trial||!analysis.gap)proposed.push('Как проверить — '+plan.check);
  if(trial)proposed.push(trial);
  const body=lines.join('\n')+'\n\n'+proposalHeading+'\n'+proposed.join('\n\n');
  return {rows,text:body,copy:documentTitle+'\n\n'+body,questions:plan.questions||[],
    analysis:{...analysis,situation:analysis.gap?analysis.situation:title,goal:detail?undefined:facts.goal,
      action:plan.action,check:plan.check}};
}

// Narrow compatibility for old, unsubmitted chats where the last quick reply
// displaced the actual network incident. Never infer facts from the assistant.
export function recoverIncident(state){
  if(state.language!=='ru'||!state.guided||state.privateTest||state.artwork||state.inquiry||
     !vague(state.brief.problem)||!vague(state.brief.goal)||!state.brief.problem||
     state.refusedTopics?.includes('network')||state.field==='refine')return;
  const lines=[];
  for(const m of state.messages.slice(-24).reverse()){
    if(m.role!=='user')continue;
    if(/другая задача|новая задача|передумал|вместо этого|бриф на подбор|бриф и тз|не актуальн|уже работает|починил|исправил/iu.test(m.text))break;
    const value=clean(m.text);
    if(!value||value.length>360)continue;
    if(networkFault(value)){
      state.brief.problem=value;
      delete state.brief.goal;
      if(lines.length)state.brief.goal=lines.reverse().join(' ');
      state.needs=['network'];
      delete state.matchContext;
      delete state.taskDetails;
      delete state.exploring;
      delete state.pilot;
      return;
    }
    if(/устройств|по кабел|по wi.fi|на всех компьютер/iu.test(value))lines.push(value);
    else if(!vague(value))break;
  }
}
