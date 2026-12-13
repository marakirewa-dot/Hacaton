import {provider} from './providers.mjs';
import {fold} from './language.mjs';
import {companyIntent,mentionedIds} from './company-choice.mjs';
import {findMatches,showMatches,cleanMessage,lacksTask,pickDirection} from './interview.mjs';

const vendorQuestion=/что (?:спросить|уточнить|написать)|какие вопросы|о чем спросить/u;
const frustration=/глупеньк|тупишь|тупой|дебил|не (?:слышишь|слушаешь|понимаешь)|опять одно и то же|повторяешься|я (?:же |уже )?(?:сказал[а]?|просил[а]?|написал[а]?)$/u;
const prompt={
  code:'В открытом каталоге такой компании нет. Чтобы открыть тестовую заявку, пришлите код отдельным сообщением. ТЗ останется в этом чате.',
  unknown:'Не нашёл компанию с таким названием. Уточните написание или выберите компанию из каталога. ТЗ сохранено.',
  duplicate:'У нескольких компаний одинаковое название. Укажите ИНН или выберите нужную карточку в каталоге. ТЗ пока никому не передано.',
  multiple:'Кому адресовать ТЗ? Напишите название одной компании. Пока заявка никому не отправлена.',
};
const nameFor=id=>provider(id)?.name;
function applyChoice(state,intent){
  const excluded=new Set(state.refusedCompanies||[]);
  if(intent.rejectCurrent&&!state.selectionPrompt){
    const current=state.preferredCompany||(state.stage==='results'&&findMatches(state)[0]?.id);
    if(current)excluded.add(current);
  }
  for(const id of intent.refused||[])excluded.add(id);
  if(intent.id)excluded.delete(intent.id); // an explicit change of mind
  state.refusedCompanies=[...excluded];
  if(intent.id)state.preferredCompany=intent.id;
  else if(intent.back||intent.ask||excluded.has(state.preferredCompany))delete state.preferredCompany;
  if(intent.ask)state.selectionPrompt=intent.ask;
  else delete state.selectionPrompt;
  delete state.pilot;
}

// Older versions sometimes stored the last instruction about a supplier as the
// task's goal. Recover only this exact, reproducible case. Leave history intact.
export function recoverChoice(state){
  if(state.stage!=='results'||state.privateTest||state.refusedCompanies||state.language!=='ru')return;
  const last=state.messages.at(-2);
  if(last?.role!=='user'||last.text!==state.brief.goal||last.text.includes('\n'))return;
  const intent=companyIntent(last.text);
  if(!intent?.id||!intent.refused?.length||!intent.refused.some(id=>mentionedIds(state.messages.at(-1).text).includes(id)))return;
  applyChoice(state,intent);
  delete state.brief.goal;
  if(state.matchContext?.goal===last.text)delete state.matchContext.goal;
}

function nextStep(card,deals,session){
  if(!deals)return 'Проверьте ТЗ перед отправкой. Заявка пока не отправлена.';
  if(deals.autonomous&&!deals.element.preview(session))return 'Проверьте ТЗ. В деморежиме оно поступит в «Связку». ИИ-менеджер уточнит задачу и предложит встречу. Компания не получит письмо.';
  const direct=deals.element.route(card.id)||card.id==='m11'&&deals.element.preview(session);
  return direct?'Проверьте ТЗ. Менеджер получит его только после вашего подтверждения.':
    'Прямой чат с компанией пока не подключён. В деморежиме заявку получит только менеджер «Связки».';
}
function questionFor(state,card){
  const question=card?.verifyPoints?.[0]||
    (state.needs?.includes('stock')?'Можете на одном товаре сопоставить приход, продажи, возвраты и списания с остатком на полке и показать, где появилась разница?':
      'Можете показать на нашем примере, как вы решите задачу и как мы проверим результат?');
  return (card?'Вопрос для «'+card.name+'»':'Можно начать так')+' — «'+question+'»';
}
function handle(state,text,{deals,session,linked},chosen){
  const q=fold(text);
  const intent=chosen?{id:chosen.id}:companyIntent(text,deals?.testPartner.selectionName);
  if(intent?.back&&!state.preferredCompany&&!state.selectionPrompt&&!state.refusedCompanies?.length)return;
  if(intent){
    if(linked)return 'Заявка уже отправлена. Чтобы сменить компанию, сначала отзовите заявку в этом чате. ТЗ сохранится.';
    if(deals?.element.preview(session)&&intent.id!=='m11')return 'Для этого показа уже подготовлено ТЗ для «Пятого Элемента». Для другой компании начните новый заказ.';
    const previous=state.preferredCompany,priorPrompt=state.selectionPrompt;
    applyChoice(state,intent);
    if(state.stage==='intake'&&(!state.dossier||state.dossier.ready)&&state.brief.problem&&!lacksTask(state)&&!state.clarify&&!state.proposal&&state.field!=='refine'){
      state.exploring=false;
      showMatches(state,false,{announce:false});
    }
    if(state.stage==='intake'){
      const task=state.brief.problem&&state.pendingQuestion||'Какую задачу вы хотите обсудить?';
      return (intent.id?'Запомнил ваш выбор — «'+nameFor(intent.id)+'». ':intent.ask==='code'?'Для тестовой заявки сначала нужна задача. Затем пришлите код отдельным сообщением. ':intent.ask?prompt[intent.ask]+' ':'Учту ваш выбор. ')+task;
    }
    if(intent.ask)return priorPrompt===intent.ask&&intent.ask==='code'?
      'Для тестовой компании нужен код. Вставьте только код в поле сообщения. Описывать задачу заново не нужно.':prompt[intent.ask];
    const [card]=findMatches(state);
    if(intent.id&&card){
      if(previous===card.id)return (intent.refused?.length?'Учёл отказ. ':'')+questionFor(state,card)+'\n\nТЗ сохранено. Вы можете проверить его перед отправкой.';
      return 'Вы выбрали «'+card.name+'». '+card.plainSummary+'\n\n'+nextStep(card,deals,session);
    }
    const prefix=intent.back?'Вернулся к подбору. ':'Больше не буду предлагать этот вариант в этом заказе. ';
    return prefix+(card?'Можно обсудить задачу с «'+card.name+'». '+card.plainSummary:
      'Других подтверждённых совпадений пока нет. Назовите другую компанию из каталога или уточните задачу.');
  }
  if(linked)return;
  const current=state.preferredCompany&&state.stage==='results';
  const named=mentionedIds(text);
  if(frustration.test(q)){
    if(current)return 'Извините за путаницу. Оставил в подборе только «'+nameFor(state.preferredCompany)+'». Что уточнить перед заявкой?';
    if(state.selectionPrompt)return prompt[state.selectionPrompt];
    return 'Похоже, я вас неверно понял. Что изменить — саму задачу или выбор исполнителя? Можно просто написать название компании.';
  }
  if(state.selectionPrompt){
    if(vendorQuestion.test(q))return questionFor(state)+' '+prompt[state.selectionPrompt];
    if(/сколько|стоимост|прайс|цен[ауые]|тариф/u.test(q))return 'Подтверждённой стоимости нет. '+prompt[state.selectionPrompt];
    if(state.stage==='results'&&/код|как (?:отправить|связаться)|^(?:да|хочу|отправь|покажи)[.! ]*$/u.test(q))return prompt[state.selectionPrompt];
  }
  if(named.length===1&&named[0]!==state.preferredCompany&&
     (/что (?:предлага|уме|дела)|чем занима|расскажи|что насчет|что скаж|а как же|как насчет/u.test(q)||q.endsWith('?')&&q.length<35&&!/сколько|стои|цен|прайс|тариф/u.test(q))){
    const member=provider(named[0]);
    if(state.refusedCompanies?.includes(member.id))return 'Вы исключили эту компанию. Чтобы вернуть её, напишите «Выбираю '+member.name+'».';
    return '«'+member.name+'». '+member.task+' Если хотите адресовать ТЗ этой компании, напишите «Выбираю '+member.name+'».';
  }
  if(current){
    const [card]=findMatches(state);
    if(!card)return;
    if(vendorQuestion.test(q))return questionFor(state,card);
    if(/как (?:связаться|отправить)|(?:хочу|можно) (?:с ними|с ней|связаться|поговорить|оставить заявку)|^(?:да|отправь(?:те)?(?: тз| заявку)?|свяжите меня|согласен|давайте)[!?. ]*$/u.test(q))
      return 'Выбрана компания «'+card.name+'». '+nextStep(card,deals,session);
  }
}
export function selectionTurn(state,body,options){
  if(body.action==='direction')return !options.linked&&!options.deals?.element.preview(options.session)&&
    pickDirection(state,body.directionId);
  const chosen=body.action==='company'&&options.deals?.autonomous&&provider(body.companyId);
  if(state.privateTest||!chosen&&(state.language!=='ru'||body.action!==(state.stage==='results'?'consult':'say')||
     typeof body.text!=='string'||!body.text.trim()||body.text.length>1800))return false;
  const text=chosen?'Выбираю компанию «'+chosen.name+'».':cleanMessage(body.text);
  const answer=handle(state,text,options,chosen);
  if(!answer)return false;
  state.mode='script';
  if(state.stage==='results')state.resultRevision??=state.revision;
  state.messages.push({role:'user',text},{role:'assistant',text:answer});
  return true;
}
