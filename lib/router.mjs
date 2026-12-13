import {applyAnswer, answerProposal, canMatch, showMatches, findMatches, isSkip, importBrief, readBudget, updateConditions, asksForOptions,marketFor} from './interview.mjs';
import {currentCase,discover} from './discovery.mjs';
import {understand} from './yandex.mjs';
import {briefingTurn,amendNotes,resumeImported} from './briefing.mjs';
import {finishDraft} from './brief-editor.mjs';
import {moneyProblem,moneyTurn,moneyCards,paymentCase} from './investigation.mjs';
import {artworkTurn} from './decision.mjs';
import {navigation,networkFault,ticketFlow,unresolvedTicket,networkPrompt,ticketPrompt,noAnswer,supplement} from './task-context.mjs';
import {normalize,detectTopics} from './matching.mjs';
import {lookup} from './dictionary.mjs';
import {diagnoseRequest,fold,isRefusal,clausesOf,positiveText} from './language.mjs';
import {say,quickReply,askMail,resolveMail,wantsOptions,wantsGuidance,guideBeginner,starterExamples} from './dialogue.mjs';

// Match the entire message. "Привет, нужна CRM" and "До 100 000, если…"
// contain business context, even when they start like a quick reply.
const key = text => normalize(text).trim().replace(/\s+/g,' ').replace(/[.!?…]+$/u, '').trim();
const greeting = /^(?:привет(?:ствую)?|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|здравствуйте всем|доброго времени суток|hello|hi)$/u;
const thanks = /^(?:спасибо(?: большое)?|большое спасибо|благодарю|ок(?:ей)?[, ]+спасибо|понятно[, ]+спасибо)$/u;
const help = /^(?:помощь|помогите|с чего начать|что (?:ты|вы) уме(?:ешь|ете)|что можно сделать|как (?:это работает|начать|пользоваться сервисом)|хочу ии|нужен ии)$/u;
const match = /^(?:покажи(?:те)?|подбери(?:те)?|показать|найти|подобрать|предложи(?:те)?) (?:мне |нам )?(?:подходящ[а-я]* )?(?:варианты|компани(?:ю|и)|решения|исполнител(?:я|ей)|подрядчик(?:а|ов))$/u;
const contextHelp={
  business:'Так я смогу проверить, у кого есть опыт в вашей отрасли. Достаточно пары слов, например «барбершоп».',
  goal:'Так я смогу отличить похожие задачи и проверить, какой результат обещает исполнитель.',
  tools:'Это поможет понять, с какими программами должно работать решение.',
  budget:'Сумма нужна для разговора с исполнителем. Стоимость он оценит после уточнения задачи.',
  timing:'Срок поможет обсудить пробный запуск. Можно указать только примерный период.',
};
const standalone = {
  business: /^(?:розничный магазин|магазин|розница|торговля|фитнес(?:[ -](?:клуб|центр))?|стоматология|клиника|медицина|строительство|жкх|логистика|образование|производство|услуги|салон красоты|ресторан|кафе|кофейня|цветочный магазин|отель|гостиница|автосервис|автомойка|недвижимость|онлайн.?школа|маркетплейсы|сельское хозяйство)$/u,
  tools: /^(?:1с(?::\s?бухгалтерия)?|excel|эксель|таблицы(?: excel)?|google sheets|гугл таблицы|google таблицы|crm|битрикс ?24|amocrm|telegram|whatsapp|yclients|мой ?склад|электронная почта|бумажный журнал|(?:все )?вручную)$/u,
  timing: /^(?:(?:за|через|в течение) (?:\d{1,3} )?(?:день|дня|дней|недел(?:ю|и|ь)|месяц(?:а|ев)?|квартал(?:а|ов)?)|в (?:этом|следующем) (?:месяце|квартале|году)|до конца (?:недели|месяца|квартала|года))$/u,
};

function nextStep(state) {
  if (state.stage === 'results') return state.needs.length
    ? 'Можем обсудить подбор или придумать, как проверить решение на одном примере.'
    : 'Можем уточнить задачу. Расскажите, что вы хотите упростить в работе.';
  return state.pendingQuestion || 'Расскажите, что хочется упростить, или выберите знакомую ситуацию.';
}

export function serviceReply(state, text) {
  const phrase = key(text);
  if((!state.language || state.language==='ru') && /^\[имя\](?:[ ,.;]|\[(?:телефон|почта|ключ)\])*$/.test(phrase))
    return 'Приятно познакомиться! '+nextStep(state);
  if(state.stage==='results' && (!state.language || state.language==='ru') &&
     !/не (?:хочу|надо|нужно|звон|перезван)/u.test(phrase) &&
     /(?:перезвоните|пусть (?:мне |они )?(?:пере)?звон|мне (?:пере)?звонили|хочу (?:оставить заявку|связаться|заказать звонок)|заказать (?:обратный )?звонок|оставить (?:свой )?номер|свяжите меня|можно (?:мне )?обратный звонок)/u.test(phrase)){
    const cards=findMatches(state);
    const named=cards.find(c=>phrase.includes(key(c.name)));
    if(!named && marketFor(state,cards)?.priority)
      return 'С поставщиком из исследования можно связаться по ссылке в его карточке. Если хотите запросить звонок у участника АЦРКК, выберите «Попросить перезвонить» в карточке этой компании.';
    if(!cards.length)return 'Для звонка сначала нужно выбрать исполнителя. Давайте уточним задачу. Какой результат вы хотите с ним обсудить?';
    const single=named || (cards.length===1 && cards[0]);
    state.offerCall=single?single.id:'choose';
    return single?'Можно попросить «'+single.name+'» перезвонить. Укажите имя и телефон в отдельной форме. Передача возможна только после вашего подтверждения.':
      'Кому из найденных исполнителей передать просьбу о звонке? Выберите компанию. Имя и телефон можно будет указать отдельно.';
  }
  const quick=quickReply(state,text);
  if(quick) return quick;
  if (state.language && state.language!=='ru') return '';
  if(state.stage==='intake' && /^(?:а )?(?:зачем|почему|для чего)(?: вам| вы| это| мне| нужно| надо| знать| нужна| спрашиваете| спрашивать| уточнять| говорить| указывать| мой| моя| бюджет| сфер[ау]| отрасль| срок[и]?| бизнес)*$/u.test(phrase)){
    const reason=contextHelp[state.field] || 'По конкретному примеру я смогу подобрать подходящую услугу.';
    return reason+(canMatch(state)?' Этот вопрос можно пропустить. ':' ')+nextStep(state);
  }
  if(state.stage==='intake' && /^(?:а )?(?:сколько (?:это |будет |примерно )*(?:стоит|стоить)|какая цена|во сколько обойдется|какой бюджет нужен)(?: примерно)?$/u.test(phrase))
    return 'Стоимость зависит от объёма работы и подключения к вашим системам. Сначала можно попросить оценку на одном примере. '+nextStep(state);
  if(state.stage==='intake' && /^(?:не понял[аи]?|что (?:это значит|имеете в виду)|можно (?:попроще|пример)|какие варианты ответа|а например)$/u.test(phrase)){
    const examples=state.choices.filter(c=>!isSkip(c.text)).slice(0,2).map(c=>'«'+c.label+'»');
    return (contextHelp[state.field] || 'Вспомните, что вчера пришлось переделывать или откладывать.')+
      (examples.length?' Например, '+examples.join(' или ')+'. ':' Можно ответить «Пока не знаю». ')+nextStep(state);
  }
  if (greeting.test(phrase)) return 'Здравствуйте! ' + nextStep(state);
  if (thanks.test(phrase)) return 'Пожалуйста! ' + nextStep(state);
  if (help.test(phrase)) return 'Чтобы подобрать исполнителя, достаточно одного примера из вашей работы. ' + nextStep(state);
  if (/^(?:как считается совпадение|что значит процент совпадения|откуда берутся проценты)$/u.test(phrase))
    return 'Процент показывает, какую долю критериев подтверждает каталог. В карточке видно, какие услуги, интеграции и примеры работ нашлись. Стоимость и сроки нужно согласовать с исполнителем.';
  if (/^(?:как (?:оставить|отправить|оформить) заявку|куда (?:ввести|вписать) контакты)$/u.test(phrase))
    return 'Выберите компанию в результатах подбора. В форме укажите имя, фамилию, почту и телефон, затем подтвердите передачу данных и отправьте заявку. В чате контакты не нужны.';
  if (/^(?:\[(?:почта|телефон|ключ)\][ ,;]*)+$/u.test(phrase))
    return 'Контакты укажите в форме после выбора исполнителя. Не отправляйте пароли или ключи в чат. ' + nextStep(state);
  return '';
}

// Return false without mutating state so the model sees the original brief,
// current field and history exactly once.
export function tryLocalIntake(state, text, {cloud=false}={}) {
  if (importBrief(state,text)) return true;
  if(answerProposal(state,text) || updateConditions(state,text))return true;
  const first=['problem','refine'].includes(state.field);
  const initialTopics=first && !state.clarify ? detectTopics(text) : null;
  const search=initialTopics?.length===0 ? lookup(text) : null;
  const understood=search?.hits.length || search?.diagnostic;
  const vague=/^(?:ну |даже |вообще |я |пока |просто |совсем |мы |ничего |точно |мне |нам |а )*(?:не знаю|не понимаю|не разбираюсь|не уверен[аы]?|хочу ии|нужен ии|хочу внедрить ии|помогите|хочу автоматизировать бизнес|что можно автоматизировать|нужна автоматизация)(?:[ ,]+(?:что (?:мне |нам )?(?:нужно|делать|выбрать|автоматизировать)|с чего начать|в этом|в ии|помогите|подскажите))*$/u.test(key(text));
  const general=/^(?:(?:нам |мне |я |мы )?(?:хоч[уея][а-я]* |нуж[енаоы]+ |надо |хотим |можно )?(?:внедрить |применить |попробовать |подобрать )?(?:ии|нейросет[ьи]|автоматизаци[яю]|автоматизировать)(?: (?:для |в |наш |свой |мой )*(?:бизнес[ае]?|компани[ию]|работу|все))?|(?:все |очень )?(?:долго|сложно|плохо)|(?:а )?что (?:вы |ты )?(?:вообще )?може(?:те|шь)(?: для меня)?(?: сделать)?)$/u.test(key(text));
  if (first && !state.clarify && !discover(text) && (general || vague ||
    (search && !understood && wantsGuidance(text) && (!cloud || text.length<=90) &&
      !/гост[иья].{0,35}(?:спрашива|брониру|пишут)/iu.test(text)))) {
    const prompt=guideBeginner(state);
    state.messages.push({role:'user',text},{role:'assistant',text:prompt});
    return true;
  }
  const ordinal=/^[1-4]$/.test(text) && state.messages.length && state.choices[Number(text)-1] &&
    (state.clarify || (!state.proposal && !['budget','timing'].includes(state.field) && (!state.language || state.language==='ru')));
  const reply = ordinal?'':serviceReply(state,text);
  if (reply) {
    state.messages.push({role:'user',text}, {role:'assistant',text:reply});
    return true;
  }
  const phrase = key(text);
  const raw=fold(text);
  const locale=state.language||'ru';
  if(!state.clarify && !state.proposal && state.messages.length && locale==='ru'){
    const number=({1:1,2:2,3:3,4:4,первый:1,второй:2,третий:3,четвертый:4})[phrase.replace(/ вариант$/u,'')];
    const answer=state.choices[number-1];
    if(answer && !['budget','timing'].includes(state.field)){
      const pos=state.messages.length;
      applyAnswer(state,answer.text);
      state.messages[pos].text=text;
      return true;
    }
  }
  if (state.clarify) {
    const resolution=({1:'mailServer',2:'mail',3:'mailRouting'})[text]||resolveMail(text);
    if (!resolution && !detectTopics(text).length) {
      if(cloud && !isSkip(text))return false;
      state.pendingQuestion=locale==='ru'?'Возьмём последнее письмо, которое потерялось. Вы видели его во входящих или узнали о нём только от отправителя?':say(locale,'lost');
      state.messages.push({role:'user',text},{role:'assistant',text:state.pendingQuestion});
      return true;
    }
    const initial=state.clarify;
    delete state.clarify;
    state.field='problem';
    const answer=/^[123]$/.test(text)?say(locale,'lost'+text):text;
    const pos=state.messages.length;
    applyAnswer(state,resolution ? initial+' · '+answer : text,null,resolution);
    state.messages[pos].text=text;
    return true;
  }
  if(first && diagnoseRequest(raw).kind==='unclearMail') {
    if(state.field==='refine') {
      delete state.brief.goal;
      delete state.matchContext;
      delete state.refusedSystems;
      delete state.refusedTopics;
      state.needs=[];
    }
    askMail(state,text);
    return true;
  }
  if (locale!=='ru' && wantsOptions(text) && !detectTopics(text).length) {
    state.messages.push({role:'user',text});
    if(canMatch(state) && !first) showMatches(state);
    else state.messages.push({role:'assistant',text:say(locale,'askproblem')});
    return true;
  }
  if (locale!=='ru' && isSkip(text) && first) {
    state.messages.push({role:'user',text},{role:'assistant',text:say(locale,'askproblem')});
    return true;
  }
  // Single-topic requests do not need a remote round trip. Keep complex conditions for the model.
  if(first && (!cloud || (raw.length<=64 && !/[?!,;]|\d|\. |^здравству|^подскажи|^помогите|^хотим/.test(raw) &&
      !state.proposal && !state.messages.some(m=>m.role==='user'))) &&
      raw.length<=220 && !isRefusal(raw) && !/интегр|integrat|сохранить|кроме|услови|только|except|unless|however|pero |mais |aber /.test(raw)) {
    const ids=initialTopics;
    if((ids.length===1 || understood) && (locale!=='ru'||['mail','pbx','mailRouting','mailServer','mes'].includes(ids[0]) ||
      (state.field==='problem'&&raw.length<=70&&!/\d|[?!]|бюджет|процент|хотим|^спасибо|^здравству/.test(raw)))) {
      applyAnswer(state,text);
      return true;
    }
  }
  if (locale!=='ru' && !first && !state.generatedChoices && raw.length<=50 && !/[?!]/.test(raw) &&
      !isRefusal(raw) && !detectTopics(text).length) {
    applyAnswer(state,text);
    return true;
  }
  if (match.test(phrase) || /^(?:(?:давайте|давай|теперь|ну|и|а|тогда|уже|мне) )*(?:кто (?:подойдет|поможет|может помочь)|кого (?:предложите|посоветуете)|какие (?:есть )?(?:варианты|исполнители)|к кому обратиться|покажи(?:те)?(?: их)?|подбери(?:те)?|варианты|подбор|исполнители|без вопросов|покажи(?:те)? (?:все |подходящие )?компании)$/u.test(phrase)) {
    state.messages.push({role:'user',text});
    if (canMatch(state)) showMatches(state);
    else state.messages.push({role:'assistant',text:'Давайте начнём с одного примера из вашей работы. ' + nextStep(state)});
    return true;
  }
  const field = state.field;
  const selected = state.choices.some(item => item.text === text) && (!state.generatedChoices ||
    (['business','goal','tools'].includes(field) && raw.length<=70 && !isRefusal(raw) && !/[?!,;]|\d|услови|только/.test(raw)));
  const sample = first && starterExamples(locale).some(item => item.id!=='exampleStart' && item.text === text);
  if (isSkip(text) && ['problem','refine'].includes(field)) {
    state.messages.push({role:'user',text}, {role:'assistant',text:'Вспомните один случай, когда вы потеряли время или клиента. Что произошло?'});
    return true;
  }
  // Only accept a short answer in the field it belongs to. In particular,
  // an existing CRM is a tool, not a request to buy one.
  const budget=field==='budget' && locale==='ru' ? readBudget(text,{standalone:true}) : '';
  if (budget) {
    applyAnswer(state,text,{facts:{budget}, needs:[]});
    return true;
  }
  if (standalone[field]?.test(phrase)) {
    applyAnswer(state,text,{facts:{[field]:text}, needs:[]});
    return true;
  }
  if (selected || sample || isSkip(text) || (!positiveText(text) && clausesOf(text).some(isRefusal)) ||
      (['problem','refine'].includes(field) && /^(?:сверяем остатки вручную|пропускаем звонки|теряем заявки|долго согласуем договоры)$/u.test(phrase))) {
    applyAnswer(state,text);
    return true;
  }
  return false;
}

function switchesTask(state,text) {
  const phrase=fold(text);
  if(/^(?:другая задача|новая задача|изменил[аи]? приоритет|вместо (?:этого|всего)|стоп[,!. ]+.{0,150}теперь (?:мы |мне |нам )?(?:нуж|хоч|надо))/u.test(phrase))return true;
  // A change of mind can re-enable a single system. Retain the task and
  // unrelated exclusions until the customer explicitly replaces the task.
  return !state.refusedTopics?.length && !state.refusedSystems?.length &&
    /^(?:передумал[аи]?[,! ]*|на самом деле |теперь (?:мы |мне |нам )?(?:нуж|хоч|надо)|давайте (?:поменяем|изменим|лучше))/u.test(phrase);
}

export async function intakeTurn(settings,state,text,fetcher) {
  const cloud=Boolean(settings.key && settings.folder);
  const ru=!state.language || state.language==='ru';
  const initial=key(text);
  const choiceIndex=({1:0,2:1,3:2,4:3,первый:0,второй:1,третий:2,четвертый:3})[initial.replace(/ вариант$/u,'')];
  const choice=state.messages.length && state.choices[choiceIndex]?.text;
  const phrase=choice||text;
  if(state.guided&&ru&&!state.clarify&&!state.proposal){
    if(importBrief(state,text,{resume:resumeImported})){
      await finishDraft(settings,state,fetcher);
      return;
    }
    if(!state.dossier&&(!cloud||state.artwork)&&artworkTurn(state,text))return;
    if(await briefingTurn(settings,state,text,fetcher)){
      await finishDraft(settings,state,fetcher);
      return;
    }
  }
  const correction=state.brief.problem && (switchesTask(state,text)||/^нет[,! ]+/iu.test(text)&&unresolvedTicket(text)) &&
    (detectTopics(text).length || discover(text) || unresolvedTicket(text));
  if(correction){
    state.field='refine';
    delete state.clarify;
    delete state.proposal;
    delete state.inquiry;
    delete state.exploring;
  }
  if(importBrief(state,text) || answerProposal(state,text) || updateConditions(state,text))return;
  if(artworkTurn(state,text))return;
  if(state.guided&&ru&&!state.clarify&&!state.proposal&&!state.inquiry){
    if(state.brief.problem&&state.field!=='refine'&&navigation(phrase)&&asksForOptions(phrase)){
      state.messages.push({role:'user',text});
      state.exploring=false;
      return showMatches(state);
    }
    if(networkFault(phrase)||unresolvedTicket(phrase)||ticketFlow(phrase)||noAnswer(phrase)||
        [ticketPrompt[0],networkPrompt[0]].includes(state.pendingQuestion)){
      const index=state.messages.length;
      applyAnswer(state,phrase);
      if(choice)state.messages[index].text=text;
      return;
    }
  }
  if(state.guided&&ru&&state.exploring&&state.brief.problem&&!state.clarify&&!state.proposal&&match.test(initial)){
    state.exploring=false;
    return showMatches(state,true);
  }
  const startInvestigation=paymentCase({brief:{problem:text}}) || moneyProblem(text) && (!state.needs.length || state.field==='refine' ||
    /куда.{0,30}(?:деньг|денег)|деньги.{0,20}(?:уходят|пропадают|исчезают)/u.test(initial));
  if(ru && (state.inquiry || startInvestigation) && !state.clarify){
    if(state.field==='refine'){
      delete state.previousTask;
      delete state.refusedTopics;
      delete state.refusedSystems;
      delete state.matchContext;
      delete state.confirmedCase;
      delete state.brief.goal;
      state.needs=[];
    }
    state.guided=true;
    if(!choice && (/^(?:привет|приветствую|спасибо|здравствуйте|благодарю)$/u.test(initial) ||
       /^(?:\[(?:почта|телефон|ключ|имя)\][ ,;]*)+$/u.test(initial))){
      state.messages.push({role:'user',text},{role:'assistant',text:serviceReply(state,text)});
      return;
    }
    let response=null;
    const confirmed=state.inquiry?.explained && moneyCards(state).length &&
      (/^(?:да, подберите исполнителя|покажите варианты|подберите исполнителя)$/u.test(key(phrase)) ||
       (state.inquiry.offered && /^(?:да|подходит|давайте)$/u.test(key(phrase))));
    if(cloud && !confirmed){
      try {response=await understand(settings,state,text,fetcher);} catch { /* The same investigation can continue locally. */ }
    }
    state.mode=response?'yandex':cloud?(confirmed?'script':'fallback'):'local';
    const index=state.messages.length;
    const done=moneyTurn(state,phrase,response);
    state.messages[index].text=text;
    if(done)showMatches(state);
    return;
  }
  // On the conversational client, controls are local. Even a very short
  // business answer (e.g. "1С") belongs to the last question in the dialogue.
  const guided=state.guided && ru && !state.clarify;
  if(guided && !choice && (greeting.test(initial) || thanks.test(initial) || /^(?:\[(?:почта|телефон|ключ|имя)\][ ,;]*)+$/u.test(initial))){
    const reply=serviceReply(state,text);
    state.messages.push({role:'user',text},{role:'assistant',text:reply});
    return;
  }
  if(guided && canMatch(state) && ((state.decision && /^(?:да|давайте|конечно|покажите|первый вариант)$/u.test(initial)) ||
     match.test(initial) || /^(?:да, подберите исполнителя|покажите, кто поможет|кто поможет|кто подойдет|кого посоветуете|подбор|варианты)$/u.test(key(phrase)))){
    state.messages.push({role:'user',text});
    showMatches(state);
    return;
  }
  if((!guided || !cloud || diagnoseRequest(fold(text)).kind==='unclearMail') && tryLocalIntake(state,text,{cloud}))return;
  let model=null;
  if(cloud){
    try {model=await understand(settings,state,text,fetcher);} catch { /* Continue without a second billable call. */ }
  }
  state.mode=model?'yandex':cloud?'fallback':'local';
  if(state.clarify){
    const direction=model?.needs.find(id=>id.startsWith('mail')) || resolveMail(text);
    if(!direction){
      const question=model?.question || (state.language==='ru'?'Вспомните одно пропавшее письмо. Удалось найти его в ящике позже?':say(state.language,'lost'));
      state.pendingQuestion=question;
      state.messages.push({role:'user',text},{role:'assistant',text:question});
      return;
    }
    const full=state.clarify+' · '+text;
    delete state.clarify;
    const index=state.messages.length;
    applyAnswer(state,full,null,direction);
    state.messages[index].text=text;
    return;
  }
  if(ru && ['explore','suggest'].includes(model?.field))state.guided=true;
  const index=state.messages.length;
  applyAnswer(state,choice && !model && guided?choice:text,model);
  if(choice && !model && guided && state.messages[index])state.messages[index].text=text;
}

// A correction typed under the cards is still a turn of the same interview.
// Questions about a supplier stay in consultation and leave the brief alone.
export async function amendResults(settings,state,text,fetcher) {
  if(state.dossier&&state.language==='ru'){
    const change=amendNotes(state,text);
    if(change==='new')await intakeTurn(settings,state,text,fetcher);
    else if(change==='analyse'){
      await briefingTurn(settings,state,text,fetcher,{amend:true});
      await finishDraft(settings,state,fetcher);
    }
    else if(change==='updated')await finishDraft(settings,state,fetcher);
    return !!change;
  }
  if(updateConditions(state,text))return true;
  if(state.language && state.language!=='ru')return false;
  const phrase=fold(text);
  const replacement=switchesTask(state,phrase) || /^нет[,! ]+/u.test(phrase);
  const change=/^(?:а )?(?:добавь(?:те)?|еще |также |заодно |убери(?:те)?|исключи(?:те)?|нуж[енаоы]+ |хотим |хочу |нам нуж|надо |без |передумал|теперь )/u.test(phrase);
  const refusal=clausesOf(text).some(isRefusal);
  if(!replacement && !change && !refusal && (/\?/.test(phrase) || /^(?:как|кто|зачем|почему|что|где|когда|сколько|можно|а если|объясни|расскажи|сравни|план|покажите пример)/u.test(phrase)))return false;
  const cards=findMatches(state);
  const empty=!cards.length && !marketFor(state,cards);
  const newWork=detectTopics(text).length || discover(text) || lookup(text).hits.length||unresolvedTicket(text);
  if(!refusal&&!change&&!replacement&&supplement(state,text)){
    delete state.resultRevision;
    delete state.pilot;
    state.messages.push({role:'user',text},{role:'assistant',text:'Добавил подробности в бриф. Проверьте обновлённое ТЗ перед отправкой.'});
    return true;
  }
  if(!empty && !refusal && !replacement && !(newWork && (change || asksForOptions(text))))return false;
  if(!newWork && !refusal && (!empty || isSkip(text) || phrase.length<5))return false;
  const reset=replacement && !refusal;
  state.stage='intake';
  state.field=reset?'refine':'goal';
  state.pendingQuestion=empty?state.messages.at(-1)?.text:'Что меняется в задаче?';
  state.choices=[];
  delete state.pilot;
  delete state.resultRevision;
  await intakeTurn(settings,state,text,fetcher);
  if(state.stage==='intake' && canMatch(state) && (newWork || refusal || state.needs.length || currentCase(state))){
    while(state.messages.at(-1)?.role==='assistant')state.messages.pop();
    showMatches(state);
  }
  return true;
}
