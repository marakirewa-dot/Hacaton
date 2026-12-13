import { briefCriteriaKey, callDirection, currentWorkText, describesPastWork, detectTopics, excludedSystems, excludedTopics, explicitlyRequestedSystems, explicitlyRequestedTopics, industryLabel, isMailTask, mergeTurnTopics, normalize, productionSite, rankCompanies, refusalClauses, requestedOnAnotherChannel, semanticContext, systemLabels, topics, topicsRefusedBySystems, unavailableTopics, verifiedTopics, vetTopics } from './matching.mjs';
import {diagnoseRequest,fold,languages,intlIntent,isRefusal,isDeferred,clausesOf,originalClausesOf,positiveText,positiveSentences,splitRefusedTools,countAfterNumber,currencyUnit,numericRange,numericScale} from './language.mjs';
import {say,localPrompt,otherSkip,wantsOptions,foreignFacts,fieldNames,localizedMatches,askMail,starterExamples} from './dialogue.mjs';
import {serviceReplyText} from './semantic.mjs';
import {lookup} from './dictionary.mjs';
import {documents} from './knowledge.mjs';
import {relatedServices} from './matching.mjs';
import {alternateOrders,alternativeCRM,businessMatches,evidenceText,exactServices,fallbackMatches,specialistMatches,canPickDirection,directionInfo,directionMatches,suggestDirections} from './regional-matching.mjs';
import {requirement} from './requirements.mjs';
import {caseNames,caseTopic,currentCase,discover,marketSelection} from './discovery.mjs';
import {acceptInvestigation,moneyCards,moneyRecommendation,restoreInvestigation} from './investigation.mjs';
import {directCard,companyAllowed} from './company-choice.mjs';
import {editAnalysis} from './analyst.mjs';
import {vague,emptyAnswer,noAnswer,networkFault,unresolvedTicket,ticketFlow,ticketPrompt,networkPrompt,examplePrompt,rememberDetails,readDocument} from './task-context.mjs';

export const labels = {problem: 'Задача', business: 'Сфера бизнеса', goal: 'Желаемый результат',
  tools: 'Как работаете сейчас', budget: 'Бюджет', timing: 'Сроки'};
export const unknown = 'Уточним с исполнителем';
const skip = /^(пока )?(не знаю|не определил[аи]?сь|не решили|не определен[оы]?|позже|обсудим позже|пропустить|уточним с исполнителем|пока обсуждаем)[.!]?$/i;
export const isSkip = text => skip.test(normalize(text))||otherSkip(text);
const starters = [
  {label: 'Сверяем остатки вручную', text: 'У меня магазин. Сверяем остатки вручную, и цифры часто расходятся.', icon: 'box-seam'},
  {label: 'Пропускаем звонки', text: 'У нас фитнес-центр. Пока администратор занят, клиенты не могут дозвониться и записаться.', icon: 'telephone'},
  {label: 'Теряем заявки', text: 'Заявки от клиентов приходят из разных каналов и теряются в переписке.', icon: 'chat-left-dots'},
];
const prompts = {
  business: ['В какой сфере вы работаете?', ['Розничный магазин', 'Услуги', 'Производство']],
  goal: ['Что должно стать проще после запуска?', ['Меньше ручной работы', 'Меньше ошибок', 'Быстрее отвечаем клиентам']],
  tools: ['Чем сейчас пользуетесь для этой работы?', ['Таблицы Excel', '1С', 'Всё делаем вручную']],
  budget: ['Уже знаете, сколько готовы выделить на эту задачу?', []],
  timing: ['Когда вам было бы удобно попробовать решение?', ['В течение месяца', 'В этом квартале']],
  refine: ['Что нужно изменить в описании задачи?', []],
};
const easierQuestions = {
  booking:['Что клиент должен суметь сделать сам?', ['Выбрать свободное время', 'Перенести запись', 'Узнать, какие окна есть']],
  messages:['С чем помощник должен справляться в переписке?', ['Отвечать на частые вопросы', 'Собирать заявки', 'Передавать вопрос сотруднику']],
  documentData:['Что сотрудник сейчас переносит из документов вручную?', ['Суммы и даты', 'Данные о товарах и услугах', 'Реквизиты и номера документов']],
};
export function newInterview() {
  return {brief: {}, needs: [], stage: 'intake', field: 'problem', messages: [], choices: starters,
    revision: 0, mode: 'local', lastRequest: null};
}
export function cleanMessage(text) {
  return text.normalize('NFKC').replace(/[\0-\x08\x0b\x0c\x0e-\x1f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').trim()
    .replace(/(?:[Мм]еня зовут|[Мм]о[её] имя|[Оо]бращайтесь ко мне)\s*[:—-]?\s*[\p{L}’-]+(?:[ \t]+[А-ЯЁA-Z][а-яёa-z’-]+){0,2}/gu,'[имя]')
    .replace(/[\p{L}\d_.%+-]{1,80}@[\p{L}\d.-]{1,180}\.[\p{L}]{2,}/gu, '[почта]')
    .replace(/\+(?:[1-9][\s().-]*)?(?:\d[\s().-]*){8,14}\d(?!\d)/g,'[телефон]')
    .replace(/(?<!\d)(?:(?:\+?7|8)[\s(-]*)?\(?[3489]\d{2}[\s)-]*\d{3}[-\s]*\d{2}[-\s]*\d{2}(?!\d)/g, '[телефон]')
    .replace(/(?:AQV[NME]|sk-|github_pat_|ghp_)[\w-]{16,}/g, '[ключ]');
}
export const asksForOptions = text => /(?:покаж|показать|подбер|подобрать|найти|посовету|дай|предложи|ищ[уе])[а-яё]*\s+(?:мне |нам |уже |сразу |подходящ[а-я]+ |одного |первого |\d+(?:\s*[–—-]\s*\d+)?\s+)*(?:вариант|компани|исполнител|подрядчик|решени)|кто (?:сможет|поможет|может|возьм[её]тся|подойд[её]т)|кого (?:вы )?(?:можете |можешь )?(?:предлож|посовет|порекоменд)|какие (?:есть )?(?:компании|исполнители)|к кому обратиться|без (?:дополнительных )?вопросов/iu.test(text)
  && !/не (?:показывай|подбирай|предлагай|ищ[уи])/iu.test(text);
const choice = text=>({label:text,text});
function question(state, field, model, semantic) {
  let prompt, choices;
  if (field === 'problem') {
    const retail = industryLabel(state.brief.business) === 'Торговля';
    prompt = retail
      ? 'Вспомните вчерашний день в магазине. Что отняло больше всего времени или пошло не так?'
      : 'Вспомните последний рабочий день. На что ушло много времени или где возникла ошибка?';
    choices = retail ? [starters[0], starters[2], {label: 'Согласуем документы', text: 'Долго согласуем договоры с поставщиками.'}] : starters;
    if(/красот|фитнес|медицин|стоматолог|клиник|салон|авто(?:мойк|сервис)/iu.test(state.brief.business)){
      prompt='В какой момент клиенту труднее всего попасть к вам?';
      choices=['Не может дозвониться','Долго ждёт ответа в чате','Забывает про запись и не приходит'].map(choice);
    }else if(retail){
      choices=['Не сходятся остатки','Заявки теряются','Долго согласуем договоры'].map(choice);
    }
  } else {
    const [defaultQuestion, options] = prompts[field];
    prompt = defaultQuestion;
    if (field === 'tools' && state.needs.includes('voice')) {
      prompt = 'Как сейчас отвечаете на звонки и где ведёте запись клиентов?';
    } else if (field === 'tools' && state.needs.includes('stock')) {
      prompt = 'Где сейчас видно, сколько товара должно быть в магазине?';
    } else if (field === 'goal' && state.needs.includes('stock')) {
      prompt = 'Что важнее улучшить в учёте товаров в первую очередь?';
    } else if (field === 'goal' && state.needs.includes('voice')) {
      prompt = 'Что в первую очередь должен уметь помощник на звонке?';
    }
    let answers = options;
    if (field === 'goal' && state.needs.includes('voice')) answers = ['Записывать клиентов', 'Отвечать на частые вопросы', 'Передавать звонок администратору'];
    if (state.needs.includes('voice') && interviewCallDirection(state)==='out') {
      if (field==='goal') {
        prompt='Что нужно сделать во время обзвона?';
        answers=['Напомнить о визите','Подтвердить запись','Собрать обратную связь'];
      } else if (field==='tools') {
        prompt='Где хранится список для обзвона и куда записывать результат разговора?';
        answers=['В CRM','В таблице','В программе записи'];
      }
    }
    if (field === 'goal' && state.needs.includes('stock')) answers = ['Точнее видеть остатки', 'Быстрее проводить приёмку', 'Сократить ручной ввод'];
    if (state.needs.includes('mail') && field==='goal') {
      prompt='Что сейчас отнимает больше всего времени при работе с письмами?';
      answers=['Долго ищем нужное письмо','Разбираем входящие вручную','Пропускаем важные письма'];
    }
    if (state.needs.includes('mail') && field==='tools') {
      prompt='Как сотрудники сейчас разбирают входящие и находят переписку?';
      answers=['Ищем вручную в общем ящике','У каждого свой ящик','Используем папки и фильтры'];
    }
    const simpler = field==='goal' && ['documentData','booking','messages'].find(id=>state.needs.includes(id));
    if (simpler) [prompt,answers]=easierQuestions[simpler];
    choices = answers.map(text => ({label: text, text}));
  }
  state.generatedChoices = false;
  if (state.language && state.language!=='ru') ({prompt,choices}=localPrompt(state,field));
  if (model?.field === field && model.question && (!state.language || state.language==='ru')) {
    prompt = model.question;
    choices=[];
    if (model.options?.length) {
      state.generatedChoices = true;
      choices = model.options.map(text => ({label: text, text}));
    }
  }
  const diagnostic=field==='goal' && semantic?.diagnostic;
  const service=semantic?.services[0];
  const scenario=field==='goal' && currentCase(state);
  if (diagnostic) {
    prompt=diagnostic.question;
    choices=diagnostic.choices.map(text=>({text,label:text}));
    state.generatedChoices=false;
  } else if (scenario && scenario.id!=='S03' && !(model?.field===field && model.question)) {
    prompt=scenario.question;
    choices=scenario.choices.map(choice);
  } else if (field==='goal' && service && !(model?.field===field && model.question) &&
      !state.needs.some(id=>['voice','mail','stock','crm','documentData','booking','messages'].includes(id))) {
    prompt=service.questions[0];
    choices=[];
  } else if(field==='goal' && !state.needs.length && !scenario && !service && !diagnostic &&
      (!state.language || state.language==='ru') && !(model?.field===field && model.question)){
    prompt='Возьмём один недавний случай. Что пришлось делать вручную или переделывать?';
    choices=['Отвечать клиентам в чате','Переносить данные из документов','Собирать отчёты вручную'].map(choice);
  }
  if (!diagnostic && !['problem','refine'].includes(field) && !choices.some(option => isSkip(option.text))) {
    const text = say(state.language,'skip');
    choices = [...choices,{label:text,text}];
  }
  state.field = field;
  state.pendingQuestion = prompt;
  state.messages.push({role: 'assistant', text: prompt});
  state.choices = choices;
}

// Only the utterance and verified catalogue evidence decide when a handoff
// is useful. The six optional notes are not a list of mandatory questions.
function continueConversation(state,model,text,item,semantic){
  const {brief}=state;
  const task=[brief.problem,brief.goal].filter(s=>!emptyAnswer(s)).join(' ');
  const ticket=unresolvedTicket(task);
  const incident=state.needs.includes('network')&&networkFault(task);
  const unclear=vague(brief.problem)&&vague(brief.goal);
  const askNetwork=incident&&!brief.goal&&!asksForOptions(text)&&!isSkip(text)&&
      !/устройств|по кабел|на всех|только (?:на|по)/iu.test(task)&&state.pendingQuestion!==networkPrompt[0];
  if(ticket||unclear&&brief.problem||askNetwork){
    const [question,answers]=ticket?ticketPrompt:incident?networkPrompt:examplePrompt;
    state.field='goal';
    state.exploring=ticket||unclear;
    state.decision=false;
    state.pendingQuestion=question;
    state.choices=answers.map(choice);
    state.generatedChoices=false;
    state.messages.push({role:'assistant',text:question});
    return;
  }
  const grounded=Boolean(brief.problem && (state.needs.length || item?.candidates?.length || semantic?.services.length));
  const wants=asksForOptions(text) || wantsOptions(text);
  const followup=state.messages.filter(m=>m.role==='user').length>1;
  const unknownGoal=!brief.goal || isSkip(brief.goal);
  const providedGoal=!unknownGoal && Boolean(positiveText(brief.goal));
  const negative=/не (?:хочу|нужно|надо) (?:никак[а-я]* )?(?:подбор|подбира|исполнител|подрядчик|искать)|не (?:показыв|подбира)|пока без (?:подбора|исполнител)|самостоятельно|сначала на примере/iu.test(text);
  const deciding=grounded && !negative && (model?.field==='suggest' ||
    (model?.field==='ready' && !wants && !state.decision));
  state.exploring=!grounded;
  // An unsupported task still deserves an exportable brief and an explicit exit.
  if(!grounded && brief.problem && wants && followup && !negative){
    state.exploring=false;
    return showMatches(state);
  }
  if(grounded && !negative && (wants || (model?.field==='ready' && state.decision))){
    if(model?.reply && !/бюджет|какой срок|стоимость внедрения/iu.test(model.reply))state.messages.push({role:'assistant',text:model.reply});
    showMatches(state);
    return;
  }
  const previous=state.messages.filter(m=>m.role==='assistant').slice(-5);
  const repeated=s=>previous.some(m=>fold(m.text).includes(fold(s)));
  const formQuestion=/бюджет|сколько готовы|выделить|какой срок|когда (?:хотите|планируете) (?:начать|запустить)|срок[аи] (?:запуска|внедрения)|как (?:к вам обращаться|вас зовут)|ваше имя|заполнить бриф/iu;
  const usable=s=>s && !repeated(s) && !formQuestion.test(s);
  const reply=usable(model?.reply)?model.reply:'';
  let prompt=usable(model?.question)?model.question:'';
  let answers=prompt?model.options||[]:[];
  if(!grounded && /подобрать|исполнител|компани[ию]|подрядчик/iu.test(prompt))prompt='';
  state.decision=deciding;
  if(deciding){
    if(!/подобрать|подбор|исполнител|компани[ию]|специалист/iu.test(prompt))
      prompt='Показать, кто может помочь, или сначала разберём это на вашем примере?';
    answers=['Да, подберите исполнителя','Давайте сначала на примере'];
  }
  if(prompt && model){
    state.pendingQuestion=prompt;
    state.field=!brief.problem?'problem':model.field==='business' && !brief.business?'business':
      model.field==='tools' && !brief.tools?'tools':'goal';
    state.choices=answers.filter(a=>!isSkip(a) && !formQuestion.test(a)).map(choice);
    state.generatedChoices=true;
    state.messages.push({role:'assistant',text:[reply,prompt].filter(Boolean).join('\n\n')});
    return;
  }
  if(reply)state.messages.push({role:'assistant',text:reply});
  if(grounded && followup && !negative && (providedGoal || isSkip(text)) && !model){
    showMatches(state);
    return;
  }
  if(grounded && !reply && semantic?.services[0] && !repeated(serviceReplyText(semantic.services[0]))){
    state.messages.push({role:'assistant',text:serviceReplyText(semantic.services[0])});
  }
  if(!brief.problem){
    question(state,'problem');
    return;
  }
  const before=state.messages.length;
  question(state,'goal',null,semantic);
  if(repeated(state.pendingQuestion) || (negative && grounded)){
    const suggested=grounded ? findMatches(state)[0]?.verifyPoints?.[0] : '';
    const detail=suggested?'Для проверки пригодится такой вопрос специалисту — «'+suggested+'» ':
      'Можно начать с одного случая, даже без цифр. ';
    state.pendingQuestion=grounded?'Что в этом примере вы хотели бы проверить сами?':
      (brief.tools?'В каком месте приходится перепроверять результат или делать что-то вручную?':
        'Вспомните, что у вас было перед глазами в этот момент — переписка, документ или таблица?');
    state.choices=grounded?[]:['Переписка с клиентами','Документы от поставщика','Таблица с данными'].map(choice);
    if(brief.problem && repeated(state.pendingQuestion)){
      state.messages.splice(before,1);
      state.exploring=false;
      return showMatches(state);
    }
    state.messages[before].text=detail+state.pendingQuestion;
  }
}

const budgetAmount = String.raw`(?:(?:от|около|до)[ \t]+)?(?:(?<prefix>${currencyUnit})[ \t]*)?(?<number>[-−+]?${numericRange})(?:[ \t]*(?<suffix>${currencyUnit}))?(?![\p{L}\d]|[.,]\d)`;
const budgetLabel = /бюджет(?:[ \t]*[:–—-])?[ \t]+/u;
const statedBudget = new RegExp(String.raw`^(?<label>${budgetLabel.source})?(?<value>${budgetAmount})[.!?]?$`,'iu');
const budgetInSentence = new RegExp(String.raw`(?<![\p{L}\d.,])(?<value>${budgetAmount})`,'giu');
const statedScale = new RegExp(String.raw`(?<![\p{L}])${numericScale.source}(?![\p{L}\d])`,'iu');
const quantityAfter = new RegExp(String.raw`^${countAfterNumber}`,'iu');
const quantityInSentence = new RegExp(String.raw`(?<![\p{L}\d.,])${numericRange}${countAfterNumber}`,'iu');
const budgetContext = /(?<![\p{L}\d])(?:бюджет[ауе]?|(?:готов[аы]?|могу|можем|планируем|решили) (?:выделить|потратить|заплатить|вложить)|на (?:это|проект|внедрение) у (?:меня|нас)|выделяем|затраты на проект|лимит на проект|потолок бюджета)[^\d.!?;]{0,40}$/iu;
const loss = /теряем|потер[ияь]|убыт|оборот|выручк|зарплат|недополуч|марж|ставк[аи]|(?:час[а-я]*.{0,30}стоит|за час|в час|\/час)|подписк[аи]|абонплат|ежемесячн[а-я]* расход/iu;
export function readBudget(text, {standalone=false,contextOnly=false} = {}) {
  if (standalone) {
    const match=text.trim().match(statedBudget);
    if (!match) return '';
    const {value,prefix,suffix,number,label}=match.groups;
    if (prefix || suffix) return value;
    return label || statedScale.test(number) ? value+' рублей' : '';
  }
  const sentences=text.split(/(?<!\d),|,(?!\d)|[;!?\n]|(?<!тыс|млн|млрд|руб)\.\s+/iu);
  let currencyAmount='';
  for (const sentence of sentences) {
    for (const match of sentence.matchAll(budgetInSentence)) {
      const {value,prefix,suffix}=match.groups;
      const currency=prefix || suffix;
      if (!currency && quantityAfter.test(sentence.slice(match.index+value.length))) continue;
      if (budgetContext.test(sentence.slice(0,match.index))) return currency ? value : value+' рублей';
      if (!contextOnly && currency && !currencyAmount && !loss.test(sentence)) currencyAmount=value;
    }
  }
  return currencyAmount;
}

function extractLocal(brief, text, field) {
  const industry = industryLabel(text);
  if (industry && !brief.business) brief.business = industry;
  const toolText = clausesOf(text).some(isRefusal) ? positiveText(text) : text;
  const tools = toolText.match(/(?:[Ee]xcel|[Ээ]ксел[ьея]*|[Гг]угл[- ]таблиц[а-я]*|[Бб]итрикс\s?24|1[СCсc]|amoCRM|CRM|бумажн[а-я ]{0,12}журнал[а-я]*|вручную)/giu);
  if (tools && !brief.tools && (field === 'tools' || describesPastWork(text) ||
      /сейчас|работаем|вед[ёе]м|пользуемся|вручную|уже есть|в (?:excel|эксел|таблиц|1[сc]|crm|битрикс)/i.test(text))) {
    brief.tools = [...new Set(tools)].join(', ');
  }
  if (!brief.tools && field!=='tools' && /сейчас|работаем|вед[ёе]м|пользуемся|уже есть|используем/iu.test(text)) {
    const systems = systemLabels(toolText);
    if (systems.length) brief.tools = systems.join(', ');
  }
  const goal = text.match(/(?:чтобы|наша цель\s*[—-]?|хотим добиться)\s+([^.!?]{4,160})/iu);
  if (goal && !brief.goal) brief.goal = goal[1].trim();
  const money = readBudget(text);
  if (money) brief.budget = money;
  const date = text.match(/(?:за|через|в течение|к концу|до конца)\s+(?:\d+\s*)?(?:[а-я]+\s+)?(?:недел[а-я]*|месяц[а-я]*|квартал[а-я]*|дней)|(?:в этом|в следующем)\s+(?:месяце|квартале|году)/iu);
  if (date && !isReportingPeriod(date[0],text)) brief.timing = date[0];
}
const isReportingPeriod=(date,text)=>/^за (?:месяц|неделю|квартал)$/iu.test(date)&&/пропуска|обрабатыва|теря|приходит|получа|звонк|документ|обращени/iu.test(text);
export function explicitTerms(brief,text){
  if(brief.timing&&isReportingPeriod(brief.timing,text))delete brief.timing;
  const deadline=text.match(/(?:^|[\s,])срок(?:и| пилота| запуска)?\s*[—:-]?\s*((?:до |за )?\d+ (?:рабочих |календарных )?(?:дней|дня|день|недел[а-я]*|месяц[а-я]*))/iu);
  if(deadline)brief.timing=deadline[1];
  if(/бюджет/iu.test(text)&&readBudget(text))brief.budget=readBudget(text);
  const version=text.match(/1[сc]\s*:\s*бухгалтери[а-я]+\s*[\d.]*\d/iu);
  if(version&&/работаем|вед[ёе]м|используем/iu.test(text)){
    const tool=version[0].replace(/бухгалтери[а-я]+/iu,'Бухгалтерия');
    if(!brief.tools||/^1[сc]$/iu.test(brief.tools))brief.tools=tool;
  }
}

const previousEmpty='В каталоге пока нет подтверждённого решения по этому описанию. Можно уточнить задачу или скопировать бриф для самостоятельного поиска.';
export function lacksTask(state){
  if(!state.guided||state.language!=='ru')return false;
  const {problem,goal}=state.brief;
  return vague(problem)&&vague(goal)||unresolvedTicket([problem,goal].filter(s=>!emptyAnswer(s)).join(' '));
}
export const canMatch = state => Boolean((!state.dossier||state.dossier.ready)&&state.brief.problem && !lacksTask(state) && !state.clarify && !state.proposal && !state.exploring && state.field!=='refine');
const contextText = (context,brief={}) => ['problem','goal'].map(field=>
  fold(brief[field])===fold(context?.[field]) ? '' : context?.[field]).filter(Boolean).join('\n');
const taskText = (brief,context) => [brief.problem,brief.goal,contextText(context,brief)].filter(Boolean).join('\n');
export const interviewCallDirection = state => callDirection(taskText(state.brief,state.matchContext),state.refusedSystems);
const constraintText = (brief,context) => [taskText(brief,context),brief.tools].filter(Boolean).join('\n');
const retainRefusals = (previous,released,declined) =>
  [...new Set([...previous.filter(item=>!released.includes(item)),...declined])];
function saveRefusals(state,systems,directions) {
  if (systems.length) state.refusedSystems=systems;
  else delete state.refusedSystems;
  if (directions.length) state.refusedTopics=directions;
  else delete state.refusedTopics;
}
const appendClause = (text,clause) => text+(/[.!?]$/u.test(text) ? ' ' : '. ')+clause;
const matchingOptions = state => ({refused:state.refusedSystems,refusedTopics:state.refusedTopics});
const interviewServices = state=>semanticContext(state.brief,state.needs,{
  ...matchingOptions(state),context:contextText(state.matchContext,state.brief),
});
function includeTaskDetails(state) {
  const {brief,matchContext}=state;
  const options=matchingOptions(state);
  for (const field of ['problem','goal']) {
    const source=matchContext?.[field], summary=brief[field];
    if (!source || fold(source)===fold(summary) || isSkip(summary)) continue;
    const wording=fold(source).includes(fold(summary)) ? source : appendClause(summary,source);
    const expanded={...brief,[field]:wording};
    // Keep the user's wording wherever the summary would change the copied brief's criteria.
    if (briefCriteriaKey(expanded,options)!==briefCriteriaKey(brief,options)) brief[field]=wording;
  }
}
function includeRefusalsInBrief(state) {
  const systems=new Set(state.refusedSystems || []);
  const directions=new Set(state.refusedTopics || []);
  if (!systems.size && !directions.size) return;
  const {brief}=state;
  const visible=constraintText(brief);
  const visibleSystems=new Set(excludedSystems(visible));
  const visibleDirections=new Set(excludedTopics(visible));
  const problemSystems=systemLabels(positiveText(brief.problem));
  const complete=()=>[...systems].every(name=>visibleSystems.has(name)) &&
    [...directions].every(id=>visibleDirections.has(id));
  if (complete()) return;
  const sources=[contextText(state.matchContext),...state.messages.filter(m=>m.role==='user').map(m=>m.text).reverse()];
  // Use the customer's own words so copied briefs and saved leads carry the same constraints.
  for (const source of sources) {
    const clauses=refusalClauses(source).flatMap(clause=>splitRefusedTools(clause) ?? [clause]);
    for (const clause of clauses) {
      const names=excludedSystems(clause), ids=excludedTopics(clause);
      if (!names.every(name=>systems.has(name)) || !ids.every(id=>directions.has(id))) continue;
      if (names.every(name=>visibleSystems.has(name)) && ids.every(id=>visibleDirections.has(id))) continue;
      const field=brief.problem && (isSkip(brief.goal) || names.some(name=>problemSystems.includes(name))) ? 'problem' : 'goal';
      brief[field]=brief[field] && !isSkip(brief[field]) ? appendClause(brief[field],clause) : clause;
      for (const name of names) visibleSystems.add(name);
      for (const id of ids) visibleDirections.add(id);
      if (complete()) return;
    }
  }
}
function permittedTopics(state, ids) {
  const refused = unavailableTopics(taskText(state.brief,state.matchContext),
    state.refusedSystems || [],state.refusedTopics || []);
  return topics.map(t=>t.id).filter(id=>ids.includes(id) && !refused.has(id));
}
export function findMatches(state) {
  if(state.selectionPrompt)return [];
  const manual=state.dossier?.direction;
  if(manual&&canPickDirection(state)&&directionInfo(manual))return directionMatches(state,manual);
  let matches=candidates(state).filter(c=>!state.refusedCompanies?.includes(c.id));
  if(state.language==='ru'&&state.guided&&state.dossier){
    const exact=exactServices(state);
    if(exact.length){
      const ids=new Set(exact.map(c=>c.id));
      matches=[...exact,...matches.filter(c=>!ids.has(c.id))];
    }
  }
  if(!state.preferredCompany)return matches.slice(0,5);
  if(state.refusedCompanies?.includes(state.preferredCompany))return [];
  const selected=matches.find(c=>c.id===state.preferredCompany)||directCard(state);
  return selected?[selected]:[];
}
function candidates(state){
  const scope=state.dossier?.analyst?.scope;
  const guided=state.language==='ru'&&state.guided;
  const expanded=guided&&(state.dossier||state.artwork);
  if(state.artwork)return guided?specialistMatches(state):[];
  // A classifier describes the intake. It does not certify that a service
  // is absent. Re-run retrieval on the approved evidence, including old chats.
  const text=expanded?evidenceText(state):'';
  const specific=expanded&&requirement(text);
  if(expanded&&(scope==='critical'||!specific.sector)){
    const related=specialistMatches(state);
    if(related.length)return related;
  }
  if(expanded&&specific.sector&&(!state.needs.length||state.dossier?.analyst?.service||
     state.dossier?.analyst&&['booking','hiring','procurement','documents','web','outsourcing'].includes(state.needs[0]))){
    const companies=businessMatches(state);
    if(companies.length)return companies;
  }
  if(state.dossier?.kind==='orders'||scope==='orders'&&/заявк|заказ|обращени|лид(?!ер)/iu.test(text)){
    const excluded=state.refusedSystems||[];
    if(state.dossier.noCRM||state.refusedTopics?.includes('crm')||excluded.includes('CRM')||excluded.includes('Битрикс24')&&excluded.includes('amoCRM')||
        /без (?:покупки |внедрения )?(?:crm|срм)|(?:crm|срм) не нуж|только (?:в )?(?:таблиц|excel|эксел)/u.test(fold(text)))return alternateOrders(state);
    const crm=relatedServices(documents.filter(d=>d.topicIds.includes('crm')&&!state.refusedTopics?.includes(d.serviceId))).map(card=>({...card,
      plainSummary:'В каталоге подтверждена настройка CRM. Для ваших заказов стоит проверить на примере, насколько быстро можно сделать запись и увидеть следующее действие.',
      verifyPoints:['Покажете, как записать заказ при обращении и проверить, кому ещё нужно ответить или отправить товар?',
        'Как обработать повторное сообщение без второго заказа?']}));
    if(!expanded||crm.some(c=>!state.refusedCompanies?.includes(c.id)))return crm;
    const alternative=alternativeCRM(state);
    return alternative.length?alternative:alternateOrders(state);
  }
  if(state.inquiry)return moneyCards(state);
  if (!expanded&&currentCase(state)?.hypothesis)return [];
  const {brief}=state;
  const options={...matchingOptions(state),allCandidates:Boolean(state.preferredCompany||state.refusedCompanies?.length)};
  const context=contextText(state.matchContext,brief);
  const withContext={...options,context};
  const needed=context && briefCriteriaKey(brief,withContext)!==briefCriteriaKey(brief,options);
  const contextual=needed?withContext:options;
  const ids=expanded&&!state.needs.length?detectTopics(text,options):state.needs;
  const ranked=rankCompanies(brief,ids,contextual);
  if(!expanded||ranked.some(c=>!state.refusedCompanies?.includes(c.id)))return ranked;
  const local=businessMatches(state);
  return local.length?local:fallbackMatches(state);
}
export function marketFor(state,matches){
  if(matches.some(m=>m.matchService)||state.dossier?.analyst&&state.dossier.analyst.scope!=='catalog')return;
  if(state.dossier?.kind==='orders'||state.dossier?.kind==='cash')return;
  if(state.preferredCompany||state.selectionPrompt||state.dossier?.direction)return;
  const market=marketSelection(state,matches);
  if(!market||!state.refusedCompanies?.length)return market;
  const cards=market.cards.filter(c=>companyAllowed(state,c.name));
  if(cards.length)return {...market,cards};
}
function recommendation(state,matches) {
  if(state.selectionPrompt)return state.selectionPrompt==='code'?'ТЗ готово. Отправьте код тестовой компании отдельным сообщением.':'ТЗ готово. Уточните название компании или вернитесь к подбору.';
  if(state.preferredCompany&&matches.length)return 'Выбрана компания «'+matches[0].name+'». '+matches[0].plainSummary;
  if(!matches.length&&state.refusedCompanies?.length)return 'Других подтверждённых совпадений по этой задаче пока нет. Вы можете назвать другую компанию из каталога.';
  if(matches[0]?.matchService){
    const first=matches[0];
    const why=first.matchMethod==='registry'?'Подходит по основному виду деятельности':first.matchMethod==='competence'?'Для проверки задачи можно обратиться в компанию':'Подходящая услуга есть у компании';
    const name=/^«.+»$/u.test(first.name)?first.name:'«'+first.name+'»';
    return why+' '+name+'. '+first.plainSummary;
  }
  if((state.dossier?.kind==='orders'||state.dossier?.analyst?.scope==='orders')&&matches.length)return 'У «'+matches[0].name+'» есть опыт внедрения CRM. Попросите показать приём и обработку заказа из вашего брифа. Если для работы хватит общего списка, можно обойтись без покупки CRM.';
  if(state.dossier?.kind==='cash'&&matches.length)return 'У «'+matches[0].name+'» есть смежный опыт '+(matches[0].id==='m10'?'в автоматизации учёта.':'в подготовке отчётов.')+' Опыт именно такой сверки нужно подтвердить. Попросите на примере показать расхождение вплоть до исходной операции.';
  if(state.inquiry && matches.length)return moneyRecommendation(state,matches);
  const top = matches[0];
  if(top&&state.language==='ru'&&top.criteria.some(c=>c.partial&&['network','queue'].includes(c.id)))
    return 'У компании «'+top.name+'» есть смежный опыт. '+top.plainSummary;
  const coversAll = top && top.criteria.filter(c => c.weight === 5).every(c => c.met);
  const t=k=>say(state.language,k);
  if (!top && state.needs.includes('mailRouting')) return t('routingGap');
  if (!top && state.needs.includes('pbx')) return t('pbxGap');
  if (top && state.needs.length===1 && state.needs[0]==='mailServer') return top.name+' · '+t('serverGap');
  if (state.language && state.language!=='ru') {
    if (!top) return t('nomatch');
    const tasks=top.criteria.filter(c=>c.id && (c.met||c.partial)).map(c=>t(c.id));
    return tasks.join(' / ')+' · '+(coversAll?t('start').replace('{name}',top.name):t('partial'));
  }
  const options=marketFor(state,matches);
  if(state.dossier?.ready&&!top&&!options?.cards?.length)return (canPickDirection(state)?'Пока не удалось точно определить услугу. Выберите её в списке под чатом, чтобы найти компанию по готовому ТЗ. ':'В каталоге нет подтверждённого совпадения по этой задаче. ТЗ готово — его можно скопировать для самостоятельного поиска. ')+(state.dossier.plan?.check||'При выборе попросите показать, как исполнитель справится с описанным в ТЗ сложным случаем.');
  if(options?.priority) {
    const first=options.cards[0];
    return 'В исследовании рынка есть «'+first.name+'». '+first.offer+' '+options.caveat+
      ' Связаться можно напрямую по ссылке в карточке.';
  }
  if (!top) {
    const item=currentCase(state);
    if(item?.hypothesis)return 'Сначала проверьте, где именно теряется время. '+item.question+
      ' Для сравнения попробуйте такой вариант. '+item.alternative;
    if(item?.id==='S14')return 'Для сравнения полей начните с карты затрат и результатов по сезонам. Зафиксируйте, какие участки можно сравнивать. Какие данные об урожайности уже есть?';
    if(item?.id==='S04')return 'Можно начать с напоминания из календаря и ссылки для переноса записи. Как удобнее напоминать клиенту о визите — сообщением или звонком?';
    const {requirement,diagnostic}=interviewServices(state);
    if (diagnostic?.id==='layout') return 'В каталоге пока нет подтверждённой автоматической проверки макетов. Для проверки на примере подготовьте макеты с известными ошибками и список правил.';
    if (requirement) return 'Я не нашёл в каталоге подтверждения для '+requirement+'. Попросите исполнителя показать эту функцию на вашем примере.';
  }
  if (top?.matchMethod==='dictionary') {
    return 'У компании «'+top.name+'» есть похожая услуга «'+top.criteria[0].label+'». '+top.plainSummary+
      ' Попросите показать похожий пример и оценить вашу задачу.';
  }
  if (state.needs.length===1 && state.needs[0]==='hardware') {
    if (!top) return 'Я не нашёл подтверждённого изготовителя электроники в каталоге. Уточните тип изделия, размер партии и требования к производству.';
    if (top.id==='m18') return top.name+' может помочь найти производственного партнёра. До заказа уточните, какое предприятие сможет изготовить партию.';
  }
  if (state.needs.length===1 && state.needs[0]==='mail' && top) {
    const example=/автомо(?:йк|ек)|салон|автосервис|клиник|запис[ьи]/iu.test([state.brief.business,state.brief.problem].join(' '))
      ? 'Например, клиент перенёс запись. Сможет ли сотрудник быстро найти последнее подтверждённое время, если тема письма не изменилась?'
      : 'Проверьте, сможет ли сотрудник найти последнюю договорённость в длинной цепочке писем.';
    const route=coversAll ? 'У компании «'+top.name+'» стоит запросить демонстрацию поиска писем.' :
      'У компании «'+top.name+'» есть смежный опыт. Возможность поиска именно в почте ещё нужно подтвердить.';
    return 'Сначала проверьте поиск в вашем почтовом ящике. '+example+' '+route+' Попросите отдельно оценить стоимость и срок пробного запуска.';
  }
  if (top && state.needs.length===1 && top.criteria[0].source?.serviceId) {
    const start=coversAll ? 'Я бы начал с компании «'+top.name+'». ' : 'У компании «'+top.name+'» есть смежный опыт. ';
    return start+top.plainSummary;
  }
  return !top
    ? 'Давайте уточним один рабочий шаг, чтобы подобрать исполнителя точнее. Что сотрудник делает вручную и что должно получиться в конце? Например, получает счёт и переносит сумму в таблицу.'
    : coversAll ? 'Я бы начал с компании «' + top.name + '». В каталоге подтверждено ' +
      (state.needs.length === 1 ? 'направление «' : 'несколько направлений — «') +
      top.criteria.filter(c => c.weight === 5).map(c => c.label).join('», «') +
      '». Перед выбором можно обсудить условия или составить план проверки.'
    : 'Нашёл компании с опытом по вашей задаче. В карточках видно, что подтверждено и что стоит обсудить на первом созвоне.';
}

export function pickDirection(state,id){
  if(!canPickDirection(state)||typeof id!=='string')return false;
  const info=directionInfo(id);
  if(!info&&id!=='auto')return false;
  const prior=state.dossier.direction;
  if(info)state.dossier.direction=id;
  else if(prior)delete state.dossier.direction;
  else return false;
  const matches=findMatches(state);
  if(info&&!matches.length){
    if(prior)state.dossier.direction=prior;
    else delete state.dossier.direction;
    state.messages.push({role:'assistant',text:'В этом направлении нет доступных вариантов с учётом ваших ограничений. Выберите другую услугу или уточните условия.'});
    return true;
  }
  delete state.pilot;
  state.resultRevision??=state.revision;
  state.messages.push({role:'user',text:info?'Искать по направлению «'+info.title+'».':'Вернуться к автоматическому подбору.'},
    {role:'assistant',text:recommendation(state,matches)});
  return true;
}

export function showMatches(state, addUserMessage = false, {announce=true} = {}) {
  if(state.dossier)delete state.dossier.direction;
  if (addUserMessage) state.messages.push({role:'user',text:say(state.language,'match')});
  if(state.dossier&&!state.dossier.ready){
    state.stage='intake';
    state.exploring=true;
    if(announce)state.messages.push({role:'assistant',text:state.pendingQuestion||'Сначала разберём задачу.'});
    return;
  }
  if(lacksTask(state)&&!state.clarify&&!state.proposal){
    state.stage='intake';
    return continueConversation(state,null,'',null,null);
  }
  if (state.clarify || state.proposal || state.exploring) {
    state.messages.push({role:'assistant',text:state.pendingQuestion});
    return;
  }
  if(!state.dossier)acceptInvestigation(state);
  delete state.decision;
  includeTaskDetails(state);
  includeRefusalsInBrief(state);
  state.stage = 'results';
  delete state.pendingQuestion;
  state.field = null;
  state.choices = [];
  if(!announce)return;
  const matches=findMatches(state);
  state.messages.push({role:'assistant',text:recommendation(state,matches)});
}

// Re-evaluate only older, unsuccessful searches. Never replace a client's words
// or change the chat id, revision, or the association between a lead and a chat.
export function refreshEmptySelection(state) {
  if(state.dossier){
    if(state.stage!=='results'||!state.dossier.ready||state.preferredCompany||state.refusedCompanies?.length||state.selectionPrompt)return;
    const message=state.messages.at(-1);
    if(message?.role!=='assistant'||!(/^(?:В каталоге нет подтверждённого совпадения по этой задаче|Пока не удалось точно определить услугу)\./u.test(message.text)))return;
    const current=findMatches(state);
    if(current.length)message.text=recommendation(state,current);
    return;
  }
  if(restoreInvestigation(state))return;
  if (state.stage!=='results' || state.needs.length || !state.messages.some(m=>m.role==='assistant' && m.text===previousEmpty)) return;
  if (!isMailTask([state.brief.problem,state.brief.goal].join('\n'))) return;
  if (state.messages.some(m=>m.role==='user' && /(?:не нуж|не хот|отказ).{0,35}(?:почт|писем)|(?:почт|писем).{0,20}не нуж/iu.test(m.text))) return;
  const matches=rankCompanies(state.brief,['mail']);
  if (!matches.length) return;
  state.needs=['mail'];
  delete state.pilot;
  const old=state.messages.findLast(m=>m.role==='assistant' && m.text===previousEmpty);
  old.text=recommendation(state,matches);
}

// Accept the exact format produced by the site's copy button. Use the actual
// problem and goal as evidence, never a pasted company name or a score.
export function importBrief(state,text,{editing=false,resume}={}) {
  const lines=text.replace(/\\[ \t]*(?=\r?\n|$)/g,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  // The reader can be copied as Markdown. Parse only the named fact rows.
  // The proposed work below the separator is never a customer instruction.
  if(/^#{1,3}\s+Бриф и ТЗ для исполнителя$/u.test(lines[0])){
    const end=lines.findIndex(line=>/^#{1,4}\s+Предлагаемый план работ и приёмки$/u.test(line));
    if(end<3||end%2===0)return false;
    const rows=[];
    for(let i=1;i<end;i+=2){
      const label=lines[i].match(/^\*\*([^*]{1,40})\*\*$/u)?.[1];
      if(!label||!lines[i+1])return false;
      rows.push(label+' — '+lines[i+1].replace(/^\*\*(.+)\*\*$/u,'$1'));
    }
    lines.splice(0,lines.length,'Бриф и ТЗ для исполнителя',...rows,'Предлагаемый план работ и приёмки');
  }
  const document=readDocument(lines,labels);
  if(document)lines.splice(0,lines.length,say('ru','title'),...Object.entries(labels).map(([field,label])=>label+' — '+(document[field]||say('ru','unknown'))));
  const locale=languages.find(l=>say(l,'title')===lines[0]);
  if (!locale) return false;
  const entries=Object.entries(fieldNames(locale));
  if (lines.length!==entries.length+1 && !(lines.length===entries.length+2 && lines.at(-1).startsWith(say(locale,'topics')+' — '))) return false;
  const brief={};
  for (const [i,[field,label]] of entries.entries()) {
    const prefix=label+' — ', line=lines[i+1];
    if (!line.startsWith(prefix) || !line.slice(prefix.length).trim()) return false;
    const value=line.slice(prefix.length).trim();
    if (value!==say(locale,'unknown')) brief[field]=value;
  }
  if (!brief.problem) return false;
  const previousSystems=editing ? state.refusedSystems || [] : [];
  const previousTopics=editing ? state.refusedTopics || [] : [];
  const sameField=field=>fold(state.brief[field]).replace(/\s+/g,' ')===fold(brief[field]).replace(/\s+/g,' ');
  const context={}, edited={};
  if (editing) {
    for (const field of ['problem','goal','tools']) {
      if (sameField(field)) {
        if (field!=='tools' && state.matchContext?.[field]) context[field]=state.matchContext[field];
      } else {
        const previous=new Set(clausesOf(state.brief[field]));
        edited[field]=clausesOf(brief[field]).filter(clause=>!previous.has(clause)).join('\n');
      }
    }
  }
  const changes=taskText(edited);
  const newConstraints=constraintText(edited);
  const declined=excludedSystems(newConstraints), rejected=excludedTopics(newConstraints);
  const releasedSystems=previousSystems.length ?
    [...explicitlyRequestedSystems(changes),...explicitlyRequestedSystems(edited.tools,true)].filter(name=>!declined.includes(name)) : [];
  const releasedTopics=previousTopics.length ?
    [...explicitlyRequestedTopics(changes),...explicitlyRequestedTopics(edited.tools,true)].filter(id=>!rejected.includes(id)) : [];
  // Only an edit to a visible constraint can remove it by omission.
  const previousVisible=editing ? constraintText(state.brief) : '';
  const currentVisible=constraintText(brief);
  for (const [read,release] of [[excludedSystems,releasedSystems],[excludedTopics,releasedTopics]]) {
    const remaining=read(currentVisible);
    release.push(...read(previousVisible).filter(item=>!remaining.includes(item)));
  }
  clearRefusals(brief,['problem','goal','tools'],previousSystems.filter(name=>releasedSystems.includes(name)),
    previousTopics.filter(id=>releasedTopics.includes(id)));
  // A removed visible constraint must also be removed from its original quoted context.
  clearRefusals(context,['problem','goal'],releasedSystems,releasedTopics);
  const request=taskText(brief,context);
  const constraints=constraintText(brief,context);
  const refusedSystems=retainRefusals(previousSystems,releasedSystems,excludedSystems(constraints));
  const refusedTopics=retainRefusals(previousTopics,releasedTopics,excludedTopics(constraints));
  // An unrelated edit leaves the selected directions intact, including older chats.
  const unchanged = editing && ['problem','goal','tools'].every(sameField);
  if(!unchanged)delete state.taskDetails;
  if(!unchanged)delete state.dossier;
  const ids = unchanged ? state.needs : detectTopics(request,{refused:refusedSystems,refusedTopics});
  delete state.clarify;
  delete state.proposal;
  delete state.previousTask;
  delete state.exploring;
  delete state.decision;
  if(state.field==='refine')state.field='problem';
  if(!unchanged)delete state.inquiry;
  if(!unchanged)delete state.confirmedCase;
  state.language=locale;
  state.brief=brief;
  if (Object.keys(context).length) state.matchContext=context;
  else delete state.matchContext;
  saveRefusals(state,refusedSystems,refusedTopics);
  state.needs=permittedTopics(state,ids);
  delete state.resultRevision;
  delete state.pilot;
  if (diagnoseRequest(request).kind==='unclearMail') {
    state.stage='intake';
    askMail(state,brief.problem);
    return true;
  }
  state.messages.push({role:'user',text});
  if(resume?.(state,document))return true;
  if(restoreInvestigation(state))return true;
  showMatches(state);
  return true;
}
function clearRefusals(values,fields,systems,directions) {
  if (!values || (!systems.length && !directions.length)) return;
  const released=clause=>{
    const refused=excludedSystems(clause);
    return refused.length ? refused.some(name=>systems.includes(name)) :
      excludedTopics(clause).some(id=>directions.includes(id));
  };
  for (const field of fields) {
    if (!values[field]) continue;
    const clauses=originalClausesOf(values[field]);
    const remaining=clauses.flatMap(clause=>{
      const list=splitRefusedTools(clause);
      if (!list) return released(clause) ? [] : [clause];
      const items=list.filter(item=>!released(item));
      return items.length===list.length ? [clause] : items;
    });
    if (remaining.length===clauses.length && remaining.every((clause,i)=>clause===clauses[i])) continue;
    if (remaining.length) values[field]=remaining.join('. ');
    else delete values[field];
  }
}
export function beginRevision(state) {
  if(state.dossier)delete state.dossier.direction;
  delete state.artwork;
  delete state.estimate;
  delete state.clarify;
  delete state.proposal;
  delete state.decision;
  if(state.dossier?.analyst){
    delete state.resultRevision;
    delete state.pilot;
    delete state.trial;
    return editAnalysis(state);
  }
  state.previousTask={};
  for(const key of ['refusedSystems','refusedTopics','matchContext','confirmedCase','inquiry','exploring','taskDetails']){
    if(state[key])state.previousTask[key]=state[key];
    delete state[key];
  }
  delete state.resultRevision;
  delete state.pilot;
  state.stage = 'intake';
  question(state, 'refine');
}

// Keep a verified problem when only the constraints change. A new search gets
// a new receipt scope and can no longer reuse the earlier pilot.
export function updateConditions(state,text) {
  if(!state.brief.problem || (state.stage!=='results' && state.field!=='refine') || state.language && state.language!=='ru')return false;
  const phrase=fold(text).replace(/[.!]+$/u,'');
  if(/\?|когда|сколько|если|можно ли|сможет|стоимост|потер|теряем|выручк/u.test(phrase))return false;
  const edit=phrase.replace(/^(?:(?:поменяй(?:те)?|измени(?:те)?|исправь(?:те)?|уточн(?:ю|им)|теперь|только|новый|наш|давайте) +)+/u,'');
  const budget=edit.match(/^бюджет(?: на (?:проект|внедрение))?\s*(?:на |до |будет |[—:-]\s*)?[\d][\d., \p{Sc}а-я-]*$/u);
  const timing=edit.match(/^(?:срок[и]?|запуск|пилот|нужно успеть)\s*(?:[—:-]\s*)?((?:к |до |в |за |через |на )[^,;?!]{2,43})$/u);
  const amount=budget && readBudget(edit.replace(/^бюджет(?: на (?:проект|внедрение))?\s*(?:на |будет |[—:-]\s*)?/u,'бюджет '),{standalone:true});
  if(!amount && (!timing || detectTopics(timing[1]).length))return false;
  Object.assign(state,state.previousTask);
  delete state.previousTask;
  delete state.pilot;
  delete state.resultRevision;
  const name=amount?'budget':'timing';
  state.brief[name]=amount || timing[1];
  state.messages.push({role:'user',text},{role:'assistant',text:(amount?'Бюджет':'Срок')+' в брифе обновлён. Задача и остальные условия сохранены.'});
  showMatches(state);
  return true;
}

export function answerProposal(state,text) {
  const proposal=state.proposal;
  if(!proposal)return false;
  const phrase=fold(text).replace(/[.!]+$/u,'');
  const yes=/^(?:да|верно|именно|все верно|да, верно|да, это моя задача|да, покажите варианты)$/u.test(phrase);
  const no=/^(?:нет|не то|нет, другая задача|другая задача|нет, не это)$/u.test(phrase);
  if(!yes && !no)return false;
  delete state.proposal;
  state.messages.push({role:'user',text});
  if(no){
    delete state.brief.problem;
    delete state.matchContext;
    question(state,'problem');
    return true;
  }
  const id=proposal.id;
  const isCase=Object.hasOwn(caseNames,id);
  if(isCase)state.confirmedCase=id;
  const topic=isCase ? caseTopic(id) : id;
  state.needs=permittedTopics(state,topic?[topic]:[]);
  state.brief.goal=proposal.label;
  showMatches(state);
  return true;
}

export function applyAnswer(state, text, model = null, mailResolution) {
  if(answerProposal(state,text) || updateConditions(state,text))return;
  const conversational=state.guided&&state.language==='ru';
  // A concrete incident supersedes a tentative category. Do this before merging
  // topics, including when a model returns a short quote or no facts at all.
  if(conversational&&state.brief.problem&&vague(state.brief.problem)&&vague(state.brief.goal)&&
      !vague(text)&&(networkFault(text)||ticketFlow(text)||unresolvedTicket(text)||detectTopics(text).length)){
    state.field='refine';
  }
  const field = state.field;
  const clarifiedCallback=field==='goal' && currentCase(state)?.id==='S12' &&
    /^пропускаем входящие звонки[.!]?$/u.test(fold(text));
  state.messages.push({role: 'user', text});
  if (state.brief.problem && field !== 'refine' && /^(покаж[иь]|подбер[иь]|показать|найти)\s+(варианты|компани[ию]|исполнител[яей]*)[.!?]?$/i.test(text)) {
    showMatches(state);
    return;
  }
  const brief = state.brief;
  const skipped = isSkip(text)||conversational&&noAnswer(text);
  if(conversational&&(networkFault(text)||unresolvedTicket(text)||ticketFlow(text)||
      state.pendingQuestion===ticketPrompt[0]||state.pendingQuestion===networkPrompt[0]||skipped))model=null;
  if(state.proposal){
    delete state.proposal;
    delete brief.problem;
    delete state.matchContext;
  }
  if (field === 'refine') {
    delete state.taskDetails;
    delete state.previousTask;
    delete state.exploring;
    delete state.inquiry;
    delete state.confirmedCase;
    delete brief.problem;
    delete brief.goal;
    state.needs = [];
    delete state.matchContext;
    delete state.refusedSystems;
    delete state.refusedTopics;
  }
  const askingProblem = field === 'problem' || field === 'refine';
  const intl=state.language && state.language!=='ru';
  const guided=state.guided && !intl;
  const wasExploring=state.exploring;
  delete state.exploring;
  const current=currentWorkText(text);
  const declined=excludedSystems(current);
  const postponed=clausesOf(current).filter(isDeferred);
  const rejected=excludedTopics(current);
  if(!askingProblem && postponed.length) {
    const activeIds=detectTopics(current);
    for (const id of state.needs){
      const topic=topics.find(t=>t.id===id);
      if (!activeIds.includes(id) && postponed.some(s=>topic?.request?.test(s) || intlIntent[id]?.test(s)))rejected.push(id);
    }
  }
  const previousSystems=state.refusedSystems || [];
  const previousTopics=state.refusedTopics || [];
  const releasedSystems=previousSystems.length ? explicitlyRequestedSystems(current)
    .filter(name=>previousSystems.includes(name) && !declined.includes(name)) : [];
  const explicitTopics=(releasedSystems.length || previousTopics.length) ?
    explicitlyRequestedTopics(current).filter(id=>!rejected.includes(id)) : [];
  const systems=retainRefusals(previousSystems,releasedSystems,declined);
  const newChannelTopics=requestedOnAnotherChannel(current,systems).filter(id=>!rejected.includes(id));
  // A correction of the call direction is a change to the task, even at the industry question.
  if (!askingProblem && state.needs.includes('voice') && ['in','out','both'].includes(callDirection(current,systems)) &&
      detectTopics(current,{refused:systems}).includes('voice')) newChannelTopics.push('voice');
  const restoredTopics=explicitTopics.filter(id=>releasedSystems.length || previousTopics.includes(id));
  const updatedTopics=[...new Set([...restoredTopics,...newChannelTopics])];
  const releasedTopics=[...updatedTopics,...topicsRefusedBySystems(releasedSystems)].filter(id=>previousTopics.includes(id) && !rejected.includes(id));
  saveRefusals(state,systems,retainRefusals(previousTopics,releasedTopics,rejected));
  clearRefusals(brief,['problem','goal','tools'],releasedSystems,releasedTopics);
  clearRefusals(state.matchContext,['problem','goal'],releasedSystems,releasedTopics);
  const active = positiveSentences(current);
  const siteUpdate=state.needs.includes('hardware') && declined.includes(productionSite) && active;
  const historicalRefusal=(previousSystems.length || previousTopics.length) && describesPastWork(text) &&
    (systemLabels(text).some(name=>previousSystems.includes(name)) ||
     detectTopics(text).some(id=>previousTopics.includes(id)));
  const holdGoal=field==='goal' && historicalRefusal;
  const hard = historicalRefusal && !askingProblem ? [] :
    detectTopics(current,{refused:state.refusedSystems,refusedTopics:state.refusedTopics});
  const search=askingProblem && !hard.length && !skipped ? lookup(current) : null;
  const insight=askingProblem && !intl && !skipped ? discover(current) : null;
  const recognized=hard.length || search?.hits.length || search?.diagnostic || insight;
  const verified=historicalRefusal || skipped ? [] : verifiedTopics(model,text);
  const explicit=askingProblem || field==='goal' || !hard.length ? [] : explicitlyRequestedTopics(current);
  const proposed=mergeTurnTopics(current,hard,verified);
  const additions=askingProblem || field==='goal' || (!state.needs.length && field==='business') ? proposed :
    proposed.filter(id=>verified.includes(id) || explicit.includes(id));
  // A replacement can arrive at the goal question together with a budget or a shorter
  // "чтобы …" clause. Keep the new operation before filtering out the cancelled one.
  const replacesTask=rejected.some(id=>state.needs.includes(id));
  if(replacesTask||declined.length||releasedSystems.length||releasedTopics.length)delete state.taskDetails;
  const newTask=(field!=='goal' || replacesTask) && additions.some(id=>!state.needs.includes(id));
  const taskUpdate=(siteUpdate || releasedSystems.length || releasedTopics.length || updatedTopics.length || newTask) && !askingProblem;
  if (field==='refine' && hard.length && brief.tools) {
    // Older chats can contain a withdrawn constraint in the tools field itself.
    clearRefusals(brief,['tools'],systemLabels(active),hard);
  }
  const extract=(target=brief)=>intl ? foreignFacts(target,current,field) : extractLocal(target,current,field);
  if (model) {
    // An empty field can be deliberate, e.g. monthly losses are not a budget.
    // Keep only verified quotes and intents on a successful model turn.
    const business=industryLabel(text);
    const {business:proposedBusiness,...facts}=model.facts;
    if (!askingProblem && brief.problem)delete facts.problem;
    if (facts.budget && loss.test(facts.budget) && !budgetContext.test(fold(facts.budget).split(/\d/)[0]))delete facts.budget;
    if (brief.problem && (field==='goal' || historicalRefusal || taskUpdate || !active)) delete facts.problem;
    if (historicalRefusal) delete facts.goal;
    if (facts.budget && (quantityInSentence.test(facts.budget)||loss.test(text)) && !readBudget(text)) delete facts.budget;
    if (current!==text) {
      for (const name of ['problem','goal','tools']) {
        if (excludedSystems(facts[name]).some(item=>!declined.includes(item)) ||
            excludedTopics(facts[name]).some(item=>!rejected.includes(item))) delete facts[name];
      }
      const currentFacts={};
      extract(currentFacts);
      if (currentFacts.tools || field==='tools') facts.tools=currentFacts.tools || current;
      if (askingProblem && current) facts.problem=current;
      else if (askingProblem) delete facts.problem;
      else if (field==='goal' && !taskUpdate && !holdGoal && current) facts.goal=current;
    }
    Object.assign(brief,facts);
    if(field==='goal' && !brief.goal && !historicalRefusal && !skipped && proposed.length && active &&
       (!guided || (!wasExploring && !/\?/.test(current))))brief.goal=current;
    if (current!==text) extract();
    if (active && proposedBusiness && (!taskUpdate || business)) brief.business=proposedBusiness;
    if (askingProblem && !brief.problem && (proposed.length || recognized || current!==text)) brief.problem=current;
    if (skipped && !askingProblem && field && !guided) brief[field] = unknown;
    if (!brief.business && business) brief.business=business;
    if (brief.problem && ((askingProblem && brief.problem!==current) || (field==='goal' && !skipped && !holdGoal && !taskUpdate))) {
      state.matchContext={...state.matchContext,[askingProblem?'problem':'goal']:current};
    }
  } else {
    const previous = {...brief};
    extract();
    if (historicalRefusal) {
      if (previous.goal) brief.goal=previous.goal;
      else delete brief.goal;
    }
    if (askingProblem) {
      const vague = !recognized && !/гост[иья].{0,35}(?:спрашива|брониру|пишут)/iu.test(text) &&
        (/не (?:знаю|понимаю)|хочу ии|нужен ии|с чего начать|^привет|^здравствуйте|^помогите[.!]?$/i.test(text)
          || (industryLabel(text) && text.length < 45 && !/теря|долго|проблем|нужно|не успев/i.test(text)) ||
          /^(?:i (?:want|need) ai|we need ai|ich brauche ki|je veux (?:une |de l.)?ia|quiero ia|ai|ki|ia|ии|помогите|нужна помощь)[.!?]*$/i.test(fold(text)));
      if (vague || skipped || !active) {
        includeRefusalsInBrief(state);
        question(state, 'problem');
        return;
      }
      brief.problem = current;
    } else if (field && active && !taskUpdate && !holdGoal) {
      const answeredElsewhere = !additions.length && Object.keys(brief).some(k => k !== field && previous[k] !== brief[k]);
      if (skipped) {if(!guided)brief[field] = unknown;}
      else if ((field!=='budget' || brief.budget || !quantityInSentence.test(current)) &&
          (!answeredElsewhere || brief[field] !== previous[field])) {
        brief[field] = brief[field] !== previous[field] && field !== 'business' ? brief[field] : (field==='business' ? text : current);
      }
    }
  }
  if (taskUpdate) {
    if (!brief.problem) brief.problem=current;
    else if (!brief.goal || isSkip(brief.goal) || (replacesTask && fold(current).includes(fold(brief.goal)))) brief.goal=current;
    else if (!fold(brief.goal).includes(fold(current))) {
      const goal=appendClause(brief.goal,current);
      if (goal.length<=1800) brief.goal=goal;
      else state.matchContext={...state.matchContext,goal:[state.matchContext?.goal,current].filter(Boolean).join('\n').slice(-1800)};
    }
  }
  if (brief.problem && !holdGoal) {
    state.needs=[...new Set([...state.needs,...additions,...updatedTopics])];
    if(field==='goal' && state.needs.some(id=>id.startsWith('mail'))){
      const combined=diagnoseRequest(taskText(brief,state.matchContext));
      if(combined.kind==='mailRouting'||combined.kind==='mailServer'){
        state.needs=state.needs.filter(id=>!id.startsWith('mail')&&id!=='queue');
        state.needs.push(combined.kind);
      }
    }
    if (askingProblem || field==='goal' || additions.length || updatedTopics.length) {
      state.needs=vetTopics(taskText(brief,state.matchContext),state.needs,mailResolution);
    }
  }
  if (skipped && intl && !askingProblem && field) brief[field]=say(state.language,'skip');
  includeTaskDetails(state);
  includeRefusalsInBrief(state);
  if (releasedSystems.length && !newChannelTopics.length) {
    state.needs.push(...requestedOnAnotherChannel(current,systems,taskText(brief,state.matchContext)));
  }
  state.needs=permittedTopics(state,state.needs);
  if(conversational&&!skipped&&!historicalRefusal)rememberDetails(state,current);
  if(clarifiedCallback)state.needs=state.needs.filter(id=>id!=='crm');
  const semantic=!intl && brief.problem && (guided || askingProblem || !brief.goal) ? interviewServices(state) : null;
  const clarifyLayout=semantic?.diagnostic && !brief.goal && !/опечат|брендбук|вылет|орфограф|параметры печати/iu.test(brief.problem);
  const item=currentCase(state);
  const suggestion=model?.hypothesis;
  if((askingProblem || field==='goal') && !intl && suggestion && (!guided || !model.question || model.field!=='explore') &&
      !item && !state.needs.length && !semantic?.services.length &&
      !semantic?.diagnostic && !semantic?.requirement && !systems.length && !state.refusedTopics?.length &&
      !describesPastWork(text) && active) {
    const label=topics.find(t=>t.id===suggestion.id)?.label || caseNames[suggestion.id];
    if(label){
      brief.problem ||= suggestion.quote;
      state.proposal={id:suggestion.id,label};
      state.field='problem';
      state.pendingQuestion=({voice:'Правильно понял, что нужно помочь клиентам дозвониться или записаться по телефону?',
        messages:'Вы хотите, чтобы помощник отвечал клиентам в переписке?',
        crm:'Нужно собирать заявки и подсказывать сотрудникам, когда связаться с клиентом?'})[suggestion.id] ||
        'Вам подойдёт такой вариант — «'+label+'»? Можно уточнить своими словами.';
      state.choices=['Да, покажите варианты','Нет, другая задача'].map(choice);
      state.generatedChoices=false;
      state.messages.push({role:'assistant',text:state.pendingQuestion});
      return;
    }
  }
  const clarifyCase=item && item.id!=='S03' && !brief.goal && (item.hypothesis || !item.topic ||
    ['S01','S02','S08','S12'].includes(item.id) ||
    (['S05','S06'].includes(item.id) && /бумаж[ек]|свожу руками/iu.test(brief.problem)));
  if(guided)return continueConversation(state,model,text,item,semantic);
  const goalFirst=brief.problem && !brief.goal && ((model?.field==='goal' && model.question) ||
    (askingProblem && !intl && !state.needs.length && !semantic?.services.length && active && !systems.length && !state.refusedTopics?.length));
  const next = clarifyLayout || clarifyCase || goalFirst ? 'goal' : Object.keys(labels).find(key => !brief[key] || (key==='goal' && !positiveText(brief.goal)));
  if (!next || (brief.problem && !state.clarify && (asksForOptions(text)||wantsOptions(text)))) return showMatches(state);
  // A validated sentence can still be a second question. Only show the prompt selected below.
  const reply = model?.reply && !/[?¿]/u.test(model.reply) ? model.reply : '';
  const matched=askingProblem && semantic?.services[0];
  const acknowledgment = reply || (matched && state.needs.length<=1 && !semantic.diagnostic && serviceReplyText(matched)) ||
    (askingProblem && brief.problem && state.needs.length
    ? say(state.language,state.needs.includes('documentData')?'ackFiles':
      state.needs.includes('messages')?'ackMessages':'ackTask') : '');
  if (acknowledgment) state.messages.push({role:'assistant',text:acknowledgment});
  question(state, next, model, semantic);
}

export function publicInterview(state) {
  const results=state.stage==='results';
  const matches=results?findMatches(state):[];
  const market=results ? marketFor(state,matches) : undefined;
  return {brief: state.brief, messages: state.messages, choices: state.choices, stage: state.stage, topicIds:state.needs,
    preferredCompany:state.preferredCompany,selectionPrompt:state.selectionPrompt,excludedCount:state.refusedCompanies?.length||0,
    exploring:Boolean(state.exploring), offerCall:results?state.offerCall:undefined,
    language:state.language||'ru', field: state.field, revision: state.revision, mode: state.mode,
    canMatch: canMatch(state), starterExamples:state.messages.length ? [] : starterExamples(state.language||'ru'),
    requested: state.needs.map(id => state.language && state.language!=='ru' ?say(state.language,id):topics.find(t => t.id === id)?.label).filter(Boolean),
    ...(canPickDirection(state)?{directionSearch:{current:directionInfo(state.dossier.direction),
      suggested:matches.length||market?[]:suggestDirections(state)}}:{}),
    market, matches: results ? localizedMatches(state,matches) : []};
}
