import {cleanMessage} from './interview.mjs';
import {currentCase} from './discovery.mjs';

// The browser never supplies history or a user profile. This is built from
// committed server turns. Keep the start and the complete recent turns of a
// very long chat alongside the durable brief, exclusions and pending question.
export function dialogueContext(state) {
  const clean=value=>cleanMessage(String(value??''));
  // Keep the entire customer-visible log, while excluding a previous task
  // from the model's evidence after an explicit change of subject.
  const history=(state.messages||[]).slice(state.taskStart||0).map(({role,text})=>({role,text:clean(text)}));
  const size=m=>m.text.length+32;
  let recentMessages=history, historyOmitted=0;
  let room=16000;
  if(history.reduce((sum,m)=>sum+size(m),0)>room){
    const first=history.slice(0,2);
    for(const m of first)room-=size(m);
    let at=history.length;
    while(at>first.length && size(history[at-1])<=room)room-=size(history[--at]);
    while(at<history.length && history[at].role!=='user')at++;
    recentMessages=first.concat(history.slice(at));
    historyOmitted=at-first.length;
  }
  const editing=state.field==='refine';
  const brief=Object.fromEntries(Object.entries(state.brief)
    .filter(([k])=>!editing || !['problem','goal'].includes(k))
    .map(([k,v])=>[k,clean(v)]));
  const scenario=!editing && currentCase(state);
  return {
    language:state.language||'ru', stage:state.stage, brief,
    conversation:state.guided?'guided':'standard',
    investigation:state.inquiry && !editing ? {
      symptom:'Владелец не понимает, куда уходят деньги',
      focus:state.inquiry.focus||'ещё не выяснено',exampleDiscussed:Boolean(state.inquiry.explained),
      confirmed:Boolean(state.inquiry.confirmed),evidence:clean(state.inquiry.evidence),
    }:undefined,
    currentField:state.field, pendingQuestion:clean(state.pendingQuestion),
    offeredAnswers:(state.choices||[]).map(c=>clean(c.text)),
    selectedDirections:editing?[]:state.needs,
    excludedDirections:editing?[]:state.refusedTopics||[],
    excludedSystems:editing?[]:state.refusedSystems||[],
    scenario:scenario?{name:scenario.name,question:scenario.question}:undefined,
    recentMessages, historyOmitted,
  };
}
