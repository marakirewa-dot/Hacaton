import {cleanMessage,asksForOptions,showMatches,readBudget,explicitTerms} from './interview.mjs';
import {understand} from './yandex.mjs';
import {fold,noiseOnly} from './language.mjs';
import {detectTopics,excludedTopics,excludedSystems,explicitlyRequestedSystems,explicitlyRequestedTopics,verifiedTopics} from './matching.mjs';
import {moneyProblem,paymentCase} from './investigation.mjs';
import {vague,noAnswer,navigation,publicFact} from './task-context.mjs';
import {classify,recordCommon,readNarrative,key,upper,corrects,skip,yes,both,cleanFact,physicalKind,volumeOf} from './brief-domains.mjs';
import {askNext,remaining,sideQuestion,connection,review,adjust,holdDraft} from './brief-questions.mjs';
import {linkedTo,coversStatement} from './brief-evidence.mjs';
import {settledQuestion} from './brief-review.mjs';
import {hasSpecificTask,quickPrompt,requirement} from './requirements.mjs';
import {askAnalyst,buildRequest,collectEvidence,editAnalysis,emergency,explicitObjective,inviteProject,readyToDraft,
  reviewAnalysis,skipAnalystQuestion,startAnalysis,suggestActivity} from './analyst.mjs';

const menu=/^(?:ну |давайте |да,? |пожалуйста,? |давай |теперь |уже |все,? )*(?:(?:покаж(?:и|ите)|показать|подбери(?:те)?|подобрать|дайте|дай|ищи|найд(?:и|ите)|посоветуй(?:те)?) (?:уже |мне |нам |подходящ[а-я]+ )*(?:вариант[а-я]*|компани[а-я]*|решени[а-я]*|исполнител[а-я]*|подрядчик[а-я]*|кто поможет)|кто поможет|без (?:лишних )?вопросов|вариант[ыа]?|подбор|кого посоветуете|кто подойдет|давай варианты)(?: уже| пожалуйста|, пожалуйста)?$/u;
const initialHelp=/^(?:помощь|здравствуй(?:те)?|привет(?:ствую)?|добрый (?:день|вечер)|доброе утро|спасибо|как дела|помогите|с чего начать|что (?:ты|вы) уме(?:ешь|ете)|что можно сделать|хочу ии|нужен ии)$/u;
const broadRequest=/^(?:(?:привет|ну|мне|нам|хочу|хотел[аи]? бы|хотим|помогите?|нуж[а-я]*|надо|бы|как|сделать|пожалуйста)[ ,]+)*(?:автоматизирова[ть]+|автоматизаци[юя]|внедрить ии|помощь|навести порядок|оптимизирова[ть]+|улучшить)(?: (?:в |у нас |мо[ийеё] |сво[ийеё] |наш |весь |все |всю )*(?:бизнес[ае]?|процесс[ыа]?|работ[уыае]|продаж[ыиа]?|компани[юи]|все|магазин[ае]?))?$/u;
const digression=/^(?:(?:ой|блин|ну|да|извините|сорри|кстати)[ ,]+)*(?:не туда|случайно|не тот чат|опечатка|не то нажал[аи]?|ошибся чатом|уже (?:писал|говорил)|я (?:уже |же )+(?:объяснил|сказал|написал|рассказал|ответил)|снова этот вопрос|не повторяйся|ты (?:это )?уже спрашивал|хватит (?:уже )?спрашивать|давайте потом|проехали|неважно)(?:[.! ]+.*)?$/u;
const different=/^(?:(?:нет|все|стоп|передумал[аи]?|давай(?:те)?)\s*[,!. —-]\s*)*(?:другая задача|новая задача|смени(?:те|м|ть) (?:тему|задачу)|давай(?:те)? о другом|теперь (?:мы |мне |нам )?(?:нуж|надо|хоч)|вместо этого|забудь(?:те)? (?:про |об )?(?:заказ|отчет|прошл|предыдущ)|начнем сначала|с чистого листа|давайте сначала заново)/u;
const outsider=d=>['workers','physical'].includes(d?.kind);
const pause=/^(?:(?:все|ну|давай|давайте|ладно|а|так|вот|пока|на этом)[, ]+)*(?:стоп|пауза|останови(?:сь|тесь|мся|ть)?|стопэ|на паузу|подожди(?:те)?|погоди(?:те)?|хватит|отмена|закончим|потом продолжим|давай позже|продолжим (?:завтра|позже|потом)|вернусь позже)(?:[, ]+(?:пока|подумать надо|пожалуйста|на этом|я подумаю|на сегодня))*$/u;
const metaAnswer=/^(?:(?:я|да|ну|а|уже|ведь|же|вам|тебе|это|все|об этом|раньше|выше|только что|блин|так)[, ]+)*(?:сказал[аи]?|ответил[аи]?|объяснил[аи]?|написал[аи]?|сообщил[аи]?|говорил[аи]?|писал[аи]?|рассказывал[аи]?|смотри(?:те)?|читай(?:те)?)(?:[ ,]+(?:уже|вам|же|все|об этом|выше|в истории|в чате|тебе|в первом сообщении|раньше|это|ответ|внимательнее))*$|^(?:(?:ну|да|давай(?:те)?|просто|уже|быстрее|хватит|пожалуйста|тогда)[ ,]+)*(?:реши(?:м|ть|те)?|помоги(?:те)?|разбер[еёи]м(?:ся)?|разберись|закроем|закончи(?:м|те)?|переходи(?:те)?)(?: (?:мне|нам|с|этот|мою|мой|эту|уже|скорее|вопрос|проблему|задачу|побыстрее|к делу|по делу))*$/u;
const trivial=/^(?:блин|так|а|ээ+|ну|ч[ое]|бред|ладно|жесть|давай|лол|х[ао]+|норм|дальше|и что|ну и|это|так себе|понял|думаю|в смысле|пример|сложно|треш|фигня|отстань|почему|и что дальше|еще раз|не понял|что|не то|все не то|ничего|да нет|не знаю|ты не понял|нет|тест|ку|test|фыва|asdf)$/u;
const hasTask=s=>/хоч|нуж|надо|забы|теря|пута|проблем|помо|болит|меша|пропуск|хотим|заказ|пропал|застря|ошиб|не [а-я]{3}|вручную|перенос|подбор|подобр|почин|нет |отвал|сложно|падает|бардак|слишком|автоматизир|как (?:нам |мне )?[а-я]{4}|сбой|много/u.test(s);
const slotsWithChoice=new Set(['source','flow','method','break','detail','impact','goal','rules','position','issue','types','fields','target']);
// A narrative of an incident can be the entire request. It need not contain
// any instruction to the assistant or a description of a proposed solution.
const incident=s=>/дважды|повторн[а-я]* (?:раз|списа|созда|заяв|оплат|запис)|еще раз|два раза|продал[аи]? .{1,35}продал|задво|дубл|друг другу|по второму разу|второй раз|сорва[лн]|просроч|переплат|опоздал|перепут|недостач|разъехал|расход[ия]тся|вернул[аи]? деньги|застав[ия]л[аи]? ждать|потерял|пропали|простаива|пришлось (?:вернуть|искать|передел|ждать|ехать)/u.test(s);
const requiredForDraft=q=>['problem','issue','flow','types','fields','target','goal'].includes(q.slot);
const newDossier=()=>({kind:'general',facts:{},skipped:[],asked:{},pending:'problem',ready:false});
function resetTask(state){
  state.taskStart=state.messages.length;
  state.brief={};
  state.field='problem';
  state.stage='intake';
  state.needs=[];
  state.choices=[];
  for(const name of ['dossier','inquiry','proposal','previousTask','exploring','decision','clarify','matchContext','taskDetails','confirmedCase',
    'artwork','estimate','trial','pilot','resultRevision','refusedTopics','refusedSystems','pendingQuestion'])delete state[name];
}

function setOptions(state,choices){
  state.choices=choices.map(text=>({text,label:text}));
  state.generatedChoices=false;
}
const tell=(state,text)=>state.messages.push({role:'assistant',text});
const jobSearch=/^(?:ну |да |нам |мне |просто |только |именно |реальные |живые |обычные |нужны |нужен |ищу |найти |найдите |найди |подбери |хочу |же )*(?:люди|людей|рабочие|рабочих|работники|работников|бригад[ау]|человек|землекопы|землекопов)(?: нужны| на склад|,? без [а-я ]+)?$/u;
function workDetails(d,text,first){
  const raw=cleanFact(text);
  if(!raw||jobSearch.test(key(raw))||/объявлени|текст вакансии|дай шаблон|реальн[а-я]* люд|не (?:бот|програм|автоматизац)|нужны живые/u.test(key(raw)))return;
  const details=first?raw.split(/[,.!]\s+/u).filter(line=>!/(?:найд|ищу|хочу|работник|землекоп|грузчик|требуются|нужны|разнорабоч|бригад|короче)/iu.test(line)).join(', '):raw;
  if(!details||first&&!/[,0-9]|(?:вы)?копать|[а-я]ть |грунт|земл[ия]|час|дн[яе]|суббот|завтра|оплат/iu.test(details))return;
  const part=upper(details.replace(/[.!? ]+$/u,'')).slice(0,320);
  if(!part||key(d.details).includes(key(part)))return;
  d.details=appendDetail(d.details,part);
}
function outsideHelp(state,text,first){
  const d=state.dossier,s=key(text);
  const labor=d.kind==='workers';
  const digging=/земл[еяи]коп|копател|копать|транше|земляны[хе] работ/u.test(s);
  state.needs=[];
  state.brief={};
  state.exploring=true;
  state.field='problem';
  d.ready=false;
  d.pending='outside';
  if(first){
    d.request=cleanFact(text).slice(0,200);
    d.job='работники';
    d.location='';
  }
  const specialization=digging?'землекопы':/грузчик/.test(s)?'грузчики':/разнорабоч/.test(s)?'разнорабочие':
    /кладовщик/.test(s)?'кладовщики':/комплектовщик/.test(s)?'комплектовщики':/курьер/.test(s)?'курьеры':/водител/.test(s)?'водители':'';
  if(specialization)d.job=specialization;
  if(/на склад|для склад/.test(s))d.location=' на склад';
  const task=labor?'Нужны '+d.job+d.location+'.':'Нужен подрядчик на месте.';
  const hint=labor?'Искать можно на местных площадках вакансий и в группах подработки по вашему городу. Для разовой работы подойдут также объявления бригад.':
    'Для такой работы лучше проверить местные объявления мастеров и отзывы о похожих заказах.';
  const search=menu.test(s)||jobSearch.test(s)||/где (?:их |мне |можно )?(?:искать|найти|разместить|взять)|(?:найди|подбери)(?:те)? (?:их|мне|бригаду|людей)|^(?:именно|просто|только) (?:их|рабоч|люд)/u.test(s);
  if((first||!search)&&labor)workDetails(d,text,first);
  if(!labor&&!first&&!search&&!/составь|помоги|объявлени|текст вакансии|дай шаблон/.test(s)){
    const part=cleanFact(text);
    if(part)d.request=appendDetail(d.request,part);
  }
  const terms=d.details||(!labor?d.request:'');
  const details=terms?terms.replace(/[.!? ]*$/u,'.')+' ':'';
  const ad='«'+task+' '+details+'В отклике укажите опыт похожих работ, готовность выйти и условия оплаты».';
  let reply;
  if(first){
    reply=labor?'Вам нужны '+d.job+d.location+'. Могу подобрать компанию для выполнения заказа. Списка свободных работников у меня нет.':
      'Можно собрать ТЗ для компании или составить объявление о работах на месте.';
    reply+=' '+hint;
    if(labor&&terms)reply+='\n\nЧерновик объявления\n\n'+ad;
    else if(labor)reply+='\n\nМогу составить объявление. В каком городе нужна помощь и что предстоит сделать?';
    else reply+='\n\nДля объявления укажите город, объём работ, сроки и как будет приниматься результат.';
  }else if(search){
    d.lookups=(d.lookups||0)+1;
    const query='«'+(labor?d.job+d.location+' подработка':'мастер '+(d.request||'по месту'))+'»';
    reply=d.lookups===1?'Для поиска используйте запрос '+query+' с фильтром по городу. Сравните, кто может выйти в нужный день и что входит в оплату.':
      d.lookups===2?'Готовый текст можно разместить в разделе разовой работы на площадке вакансий или в городском чате подработок.':
      'Свободных исполнителей по запросу '+query+' здесь показать не могу. При выборе бригады сравните состав, время выхода и стоимость всего объёма.';
    if(terms||d.lookups===2)reply+='\n\n'+ad;
  }else{
    reply='Черновик объявления\n\n'+ad;
    reply+=terms?'\n\nПеред началом работ договоритесь об объёме и порядке расчёта. Объявление не опубликовано.':
      '\n\nК тексту можно добавить город, вид работ, число людей и даты. Объявление не опубликовано.';
  }
  state.pendingQuestion=first&&labor&&!terms?'В каком городе нужна помощь и что предстоит сделать?':'';
  setOptions(state,['Подобрать компанию',...((first||search)&&!terms?['Составить объявление']:[]),'Другая задача']);
  tell(state,reply);
}

function resolveChoice(state,text){
  const d=state.dossier,s=key(text);
  if(d?.analyst){
    if(!['review','adjust','aside'].includes(d.pending)){
      const offered=state.choices.map(o=>o.text).filter(a=>!skip(a)&&!buildRequest(a));
      const binary=s==='да'||s==='нет';
      if(binary){
        const selected=offered.filter(a=>key(a).startsWith(s+', ')||key(a).startsWith(s+' — '));
        if(selected.length===1)return selected[0];
      }
      if(both(text)&&offered.length===2&&!offered.some(a=>/^(да|нет)[, ]/iu.test(a)))
        return offered.map(a=>a.replace(/[.! ]*$/u,'.')).join(' ');
    }
    const ordinal=s.replace(/^вариант /u,'').replace(/ вариант$/u,'');
    const n=/^[1-4]$/.test(ordinal)?Number(ordinal)-1:
      ['перв','втор','трет','четверт'].findIndex(root=>ordinal.startsWith(root)&&/^(?:ый|ой|ий|ое|ье|ая|ья|ую|ью)$/u.test(ordinal.slice(root.length)));
    const choice=state.choices[n]?.text;
    return choice&&!['volume','period','review','adjust'].includes(d.pending)&&!skip(choice)&&!buildRequest(choice)?choice:text;
  }
  const n=({первый:0,первое:0,первую:0,второй:1,второе:1,вторую:1,третий:2,третье:2,четвертый:3})[s.replace(/ вариант$/u,'')];
  const digit=/^[1-4]$/.test(s)&&slotsWithChoice.has(d?.pending)&&state.choices.length>1?Number(s)-1:n;
  if(Number.isInteger(digit)&&state.choices[digit]&&!buildRequest(state.choices[digit].text))return state.choices[digit].text;
  if(both(text)&&slotsWithChoice.has(d?.pending)){
    const answers=state.choices.map(c=>c.text).filter(t=>!skip(t)&&!buildRequest(t));
    const binary=answers.find(a=>both(a)||/^нужны и|^бывают и|^по телефону и в переписке/u.test(key(a)));
    if(binary)return binary;
    if(answers.length===2&&!/другой результат/.test(key(answers[1])))return answers.join('. ');
  }
  return text;
}

function readTerms(state,text){
  const d=state.dossier,b=state.brief,s=key(text);
  const late=d.pending==='conditions';
  const spending=/бюджет|выдел|(?:готов[ыа]?|могу|можем|планируем|решили) (?:заплат|влож|потрат)|на (?:это|проект|внедрение) у (?:меня|нас)|потолок|лимит|уложиться/.test(s)||late&&!/оборот|операц|приход|списан|выручк|расход[ыа] на|час[а-я]* работ|потер|зарплат|разниц/u.test(s);
  if(spending&&/\d/u.test(s)){
    const stated=text.split(/[,;]|(?<=[.!?])\s+|\s+и\s+(?=срок|запуск)/iu).find(part=>
      /^(?:в идеале |бюджет[ —:-]+|предел |не больше |до |около |примерно |максимум )*\d[\d ]*(?:[–-]\d+)?\s*(?:₽|руб[а-я.]*|тыс[а-я.]*|[кk]|млн)(?: рублей| руб\.?| ₽)?$/iu.test(part.trim()));
    const amount=readBudget(text,{contextOnly:true})||(late&&readBudget(text,{standalone:true}))||(stated&&stated.trim());
    if(amount)b.budget=amount;
  }
  if(/срок|запустить|внедрить|запуск|к концу|нужно успеть|пилот|результат нужен|можно попробовать/u.test(s)||late){
    explicitTerms(b,text);
    const date=text.match(/(?:^|[\s,])((?:за |через |в течение )\d+\s+(?:рабочих )?(?:дней|недел[а-я]*|месяц[а-я]*|дня)|(?:до|к) (?:конц[ау] )?(?:\d{1,2}[- ]?(?:го )?)?(?:[яфмасиодн][а-я]{2,9}[яюьтй]|следующей недел[ие]|пятниц[ые]|выходны[мх]|недел[ие]|месяца))(?=$|[\s,.!])/iu);
    const planned=text.match(/(?:^|[\s,])(?:срок(?:и| запуска| внедрения)?|запустить|внедрить|запуск|нужно успеть|пилот|результат нужен|можно попробовать|сделать|успеть)(?:\s*[—:-])?\s+((?:(?:за|через|в течение)\s+(?:(?:одн[уоия]|дв[ае]|три|четыре|пять|шесть|семь|восемь|девять|десять|пару|\d+)\s+)?(?:дней|дня|недел[а-я]*|месяц[а-я]*|квартал[а-я]*)|(?:к концу|до конца|в следующем|в этом)\s+(?:месяц[а-я]*|квартал[а-я]*|год[а-я]*|недел[а-я]*)))(?=$|[\s,.!])/iu);
    const informal=late&&text.match(/(?:^|[ ,])((?:через (?:пару )?|к концу |до конца |в конце |в начале |на следующей )(?:недел[а-я]*|месяц[а-я]*|полгода|квартал[а-я]*)|сегодня|завтра|к (?:пятнице|субботе|понедельнику)|до выходных|чем раньше,? тем лучше|как можно скорее|срочно)(?=$|[\s,.!])/iu);
    if(planned)b.timing=planned[1];
    else if((date||informal)&&!/пропуск|платеж|заказ|теря|приход|выручк/u.test(s))b.timing=(date||informal)[1];
  }
  if(late&&/без суммы и даты|после оценки|без ограничений|пока не|не решил|не (?:важно|определились)|не знаю|сначала нужна оценка|никаких|без (?:срок|бюджет)|ничего|^нет$|^никаких условий$/u.test(s))d.conditions=true;
  if(late&&(b.timing||b.budget||/услови|программ|остав|сохран|без |нельзя|бюджет|срок|запуск|только |строго |не (?:хочу|хотим|нуж|надо|купим|будем|меня)|важно |запрещ|несменяем|обязател|требован|никак[иа]х|не принципиальн/u.test(s)))d.conditions=true;
  if(late&&d.conditions&&!b.budget&&!b.timing&&!/пока без суммы|пока не|не решил|не знаю|без ограничен|никаких|^нет$|без сроков|без бюджета/.test(s))d.facts.rules=appendDetail(d.facts.rules,text);
  if(/(?:без|нет|не определ[её]н|пока не зна[ею]).{0,14}бюджет|бюджет.{0,12}(?:нет|не знаю|не определ)/u.test(s)&&
     /срок|дат[ыау]/u.test(s))d.conditions=true;
}

const allowsGoal=/хотим|хоч[уе]|нуж[ен]|надо|пусть|цель|важно|хотел|чтобы|видеть |получать |находить |собирать .*автомат|избавиться|сократить|сделать так/u;
const actions=/вручную|сейчас|делаю|делаем|каждый раз|по телефону|таблиц|в день|проверя|записыва|вед[еу]|эксел|excel|1[сc]|в голове|бумаге/u;
const isQuantity=s=>/[\d]|штук|пару |нескольк|дюжин|десят|сот[не]|тысяч|много|иногда|редко|ежедневн|постоян|периодич|часто|раз[а]? в |кажд|вечер|примерно|утр[оа]|время от времени|в (?:день|месяц|неделю)|двадцат|тридцат|пятнадцат|два |три |пять /u.test(s);
const nonAnswer=/^(?:(?:ну|ой|блин|да|ладно|а|ээ)[ ,]+)*(?:помоги(?:те)?|все пропало|все (?:пипец|ужасно|плохо)|капец|фигня|ниче|чего|что за бред|еб[ау][а-я]*|бля[дт]*ь?|иди (?:ты|на[а-я]+)|какая разница|вообще нич(?:его|е) не понимаю|че за бред|[тывы ]+ (?:тупой|глупый|дурак)|я (?:уже |же )?(?:говорил|сказал|писал)(?: что .{1,32})?|и че|не понял вопрос|не понимаю вопрос|не так|хрень|мда)$/u;
const timeOnly=/^(?:за |к |до |через |в течение |в |на )?(?:прошл[а-я]* |следующ[а-я]* )?(?:\d{1,2} )?(?:недел[а-я]*|месяц[а-я]*|квартал[а-я]*|завтра|сегодня|дней|год[а-я]*|январ[ья]|феврал[ья]|марта?|апрел[ья]|ма[йя]|ию[нл][ья]|август[а]?|(?:сент|окт|но|дек)[ая]бр[ья])$/u;
const termsOnly=/^(?:бюджет|срок|запустить|лимит|до \d+ (?:тыс|руб|₽)|(?:через|за) (?:\d+ )?(?:недел|месяц)|без (?:срок|бюджет)|сначала нужна оценка|по деньгам)/u;
const activeGoal=/^(?:я |мы |нам |мне |просто |очень |в идеале |главное |ну )*(?:чтобы|(?:важно|хорошо бы|на приемке проверим|нужно|хотелось бы),? чтобы|пусть|надо|хоч[уе]|хотим|нуж|главное|видеть|сделать так|избавиться|перестать|получать|находить|автоматически|сократить|хотел|показывать|должн|давайте (?:хотя бы |сдела))/u;
function noteValue(d,slot,line){
  if(slot==='volume'&&/^\d+(?:\s*[-–—]\s*\d+)?$/u.test(line)){
    const unit={orders:'за день',documents:'за месяц',queue:'посетителей в день',cash:'операций за период'}[d.kind];
    if(unit)return line+' '+unit;
  }
  return upper(line);
}
function inputFits(slot,s){
  if(trivial.test(s)||nonAnswer.test(s)||menu.test(s)||profileCorrection.test(s)||skip(s)||noiseOnly(s))return false;
  if(slot!=='period'&&timeOnly.test(s)||slot!=='rules'&&slot!=='period'&&termsOnly.test(s))return false;
  if(slot!=='goal'&&slot!=='rules'&&activeGoal.test(s)&&slot!=='success')return false;
  if(slot!=='volume'&&/^\d+(?:\s*[-–—]\s*\d+)?$/u.test(s))return false;
  if(slot==='volume')return isQuantity(s)&&!/бюджет|срок|рубл|тыс руб|1с|битрикс|₽/u.test(s);
  if(slot==='period')return timeOnly.test(s)||/дн[яей]|день|недел|месяц|ежеднев|год|квартал|регуляр|смен|период|[0-9][./][0-9]/u.test(s);
  if(slot==='source')return /отчет|бухгалтер|[а-яa-z]{3}|1с/u.test(s)&&!/рубл|в голове|записыва|вручную|хочу|должн|напомни|пропуск|покупатель сам|больше|меньше|наоборот|сошл[ао]|сходит|период/u.test(s);
  if(slot==='method')return !/бюджет|срок|хочу|должн|чтобы|пусть|предпочитаю|забываю$|^разов|^не помню|пара сотен|^наоборот|^(?:два|три|четыре) раза/u.test(s)&&!volumeOf(s);
  if(slot==='goal')return !/собирать .*вручную|^по телефон|^[а-яa-z]{1,6}$|^в (?:голове|1с|таблиц)|покупатель (?:сам|написал)|(?:есть|сейчас) проблем|^(?:вижу только|сейчас|сегодня|забыл|потом|сначала в |не знаю|смотрю|у нас |работае|уже |собираю|вручную|считаю|сверяю|обычно|записываю|звонят)|^просто (?:я|смотрю)/u.test(s)&&s.length>=7&&!volumeOf(s);
  if(slot==='business')return /[а-яa-z]{2}/u.test(s)&&!/бюджет|рубл|сейчас|по телефон|потом|не (?:помню|могу)|отвеча|только |только$|что-то|забыва|проверя/.test(s)&&!volumeOf(s);
  if(['rules','detail','impact'].includes(slot))return /[а-яa-z]{2}/u.test(s)&&!/бюджет|рубл|хочу|должн/.test(s)&&!volumeOf(s);
  return false;
}
function appendDetail(before,line){
  if(!before||key(line).includes(key(before)))return upper(line);
  if(key(before).includes(key(line)))return before;
  const joined=before.replace(/[.! ]*$/u,'. ')+upper(line);
  return joined.length<=420?joined:before;
}

function mergeResearch(d,model,text,change){
  const f=d.facts;
  if(!model)return;
  const collected={};
  for(const entry of model.research?.evidence||[]){
    const {quote,value}=entry;
    let {slot}=entry;
    if(d.pending==='conditions'&&/(?:ден[еь]г|деньг|цен[уыа]|дат[уыа]|бюджет|срок|сумм).{0,22}(?:не счит|не обсужд|пока не|не зна|не определ|не реш|нет)|^пока не счит/u.test(key(quote)))continue;
    if(/^(?:все|парни|ребята|коллеги|сотрудники) говорят.{0,30}(?:бардак|кошмар|ужас|бред|хаос)/u.test(key(quote)))continue;
    if(!cleanFact(quote)||skip(quote)||noAnswer(quote)||/покажи|вариант|подбер|пофиг|плевать|отчет.{0,12}вручную/u.test(key(quote)))continue;
    if(d.kind!=='general'&&!['role','success','rules','business','volume','goal','impact','method','source'].includes(slot))continue;
    if(d.kind==='orders'&&['role','method','impact','source'].includes(slot)&&f[slot])continue;
    if(d.kind==='cash'&&/source|method|volume/.test(slot)&&d.pending!==slot&&!/1[сc]|эксел|таблиц|excel|бухгалтер|вручную|\d+.+операц/.test(key(quote)))continue;
    if(['volume','period','goal'].includes(slot)&&!inputFits(slot,key(quote)))continue;
    if(slot==='role'&&/теря|много|прода[ею]|проблем/u.test(key(quote)))continue;
    if(slot==='goal'&&!allowsGoal.test(key(quote)))continue;
    if(slot==='goal'&&/нуж[а-я]* (?:люди|помощь|работник|исполнител|компани)|(?:не |пока не )(?:знаю|хочу |нуж|надо)|куда.{0,20}(?:денег|деньг)/u.test(key(quote)))continue;
    if(slot==='problem'&&d.kind!=='general')continue;
    if(slot==='problem'&&f.problem&&d.pending!=='problem'){
      if(/в итоге|ждет|пришлось|из-за|потеряли|простаива|опоздал|задерж/u.test(key(quote)))slot='impact';
      else if(linkedTo(quote,f.problem))slot='detail';
      else continue;
    }
    if((slot==='method'||slot==='impact')&&activeGoal.test(key(quote)))continue;
    collected[slot]=appendDetail(collected[slot],value);
  }
  for(const [slot,line] of Object.entries(collected)){
    if(d.kind==='general'&&['method','source','detail','impact','rules'].includes(slot)){
      f[slot]=change?line:appendDetail(f[slot],line);
    }else if(!f[slot]||change&&slot!=='problem'&&d.kind==='general')f[slot]=line;
  }
  if(d.kind==='general'&&d.pending==='problem'&&collected.problem&&collected.problem.length>=12&&
    coversStatement(f.problem,collected))f.problem=collected.problem;
  if(!f.business&&model.facts?.business&&publicFact(text).includes(model.facts.business))f.business=upper(model.facts.business);
  const plan=model.research?.plan;
  if(d.kind==='general'&&plan&&(plan.result||plan.action||plan.check)){
    if(change)delete d.plan;
    d.plan={...d.plan,...plan};
  }
}

function interpret(d,text,first,model,fromChoice){
  const s=key(text),f=d.facts,slot=d.pending;
  // A proposal describes the future. Passing it back through the extractor
  // turns recommendations into false statements about today's process.
  if(slot==='goal'&&d.suggestion&&(yes(text)||s==='да, так подойдет')){
    f.goal=d.suggestion;
    d.accepted=true;
    return true;
  }
  if(slot==='volume'&&/^\d{1,6}$/.test(s)){
    f.volume=noteValue(d,slot,s);
    return true;
  }
  const before=JSON.stringify(f);
  const changed=corrects(text)||model?.research?.relation==='correction';
  if(changed)delete d.plan;
  recordCommon(d,text,first);
  if(slot==='business'&&text.length<90&&inputFits(slot,s)&&!/прода[ею]|торгу/u.test(s))f.business=upper(text);
  readNarrative(d,text,first);
  if(first&&!f.goal&&!['general','cash','money','queue'].includes(d.kind)){
    const goal=text.split(/(?<=[.!?])\s+/u).find(line=>
      /^(?:хочу|хотим|важно|хорошо бы|на при[её]мке проверим|нужно),? чтобы /iu.test(line)&&
      !/бюджет|срок|исполнител|подрядчик|\?/iu.test(line));
    if(goal&&goal.length<400)f.goal=upper(goal);
  }
  if(first&&!f.problem){
    const summary=model?.research?.evidence?.find(e=>e.slot==='problem')?.value;
    f.problem=upper(summary||text);
  }
  if(d.kind==='cash'&&slot==='goal'){
    if(/и разбор|и то,? и другое/.test(s))f.goal='Установить, какие операции дают разницу, и наладить регулярную сверку остатков.';
    else if(/найти, из-за|из-за каких|разово|один раз|за конкретн/.test(s))f.goal='Найти операции, из-за которых остаток на счёте расходится с отчётом за выбранный период.';
    else if(/регуляр|кажд[а-я]* |периодическ/.test(s))f.goal='Регулярно получать сверку остатков со списком расхождений по операциям.';
  }
  if(d.kind==='money'&&/трат|списан|списал|расход|остается с|прибыл|запас|оплат|снимал|снял[иа]|дважды|два раза за|на что уходят/.test(s)&&
      (slot==='issue'||/списал|снял[иа]|дважды|два раза за/.test(s))){
    d.moneyFocus=/остается с|прибыл/.test(s)?'order':/запас|товар/.test(s)?'stock':/не оплат|нет оплат/.test(s)?'unpaid':'costs';
    f.detail=upper(text);
  }
  if(d.kind==='documents'&&first&&/хот|хоч|нуж|надо|извлек|бра[тл]|перен[ео]|автоматизир/.test(s)&&d.target&&d.fields)f.goal='Переносить в '+d.target+' данные из документов. Нужные поля — '+d.fields+'.';
  if(d.kind==='documents'&&['types','target','fields'].includes(slot)&&!d[slot])d[slot]=text.replace(/^в /iu,'');
  if(d.kind==='general'&&slot==='detail'&&fromChoice&&/^(?:записывать клиентов|переносить запись|отвечать на вопросы|принять заявку на обратный звонок)$/u.test(s)){
    f.detail=text;
    f.goal=/записывать/.test(s)?'При входящем звонке предложить свободное время и подтвердить запись после сохранения в расписании.':text;
  }
  if(d.kind==='general'&&!f.goal&&/хотим|хочу|хотел|чтобы|пусть|нуж[ен]/u.test(s)){
    const goal=text.split(/(?<=[.!?])\s+/iu).filter(a=>allowsGoal.test(key(a))&&!/не знаю|не понима|не нуж|не хот|нужен ли|(?:пригласить|подобрать|выбрать|показать|найти).{0,21}(?:исполнител|подрядчик)/u.test(key(a))).join(' ');
    if(goal&&goal!==f.problem&&goal.length>=10)f.goal=upper(goal);
  }
  mergeResearch(d,model,text,changed);
  const plain=cleanFact(text);
  if(!first&&plain&&slot!=='problem'&&(fromChoice&&inputFits(slot,s.replace(/^нужны /u,''))||inputFits(slot,s))&&
    (fromChoice||before===JSON.stringify(f))){
    const name=slot==='break'?'detail':slot;
    if((!f[name]||changed&&!fromChoice&&before===JSON.stringify(f))&&(!actions.test(s)||slot!=='goal'||allowsGoal.test(s)))f[name]=noteValue(d,name,plain);
  }
  // An answer to a question is scoped to the task. Questions, names of
  // providers and side remarks are never treated as a new project objective.
  if(!first&&d.kind==='orders'&&slot==='break'&&!f.detail&&plain&&/пута|пропуск|отказ|не |забы|теря|ответ|отправ|дубл/u.test(s))f.detail=upper(plain);
  if(!first&&!f.goal&&activeGoal.test(s)&&!termsOnly.test(s)&&inputFits('goal',s)&&!fromChoice&&!/не (?:нуж|надо)|помощь|исполнител|разобраться|подскажи/u.test(s))f.goal=upper(plain);
  if(slot==='adjust'&&plain&&!changed&&allowsGoal.test(s))f.goal=upper(plain);
  if(slot==='adjust'&&plain&&before===JSON.stringify(f)&&!f.rules)f.rules=upper(plain);
  if(f.method===f.source)delete f.method;
  if(f.goal&&key(f.goal)===key(f.problem))delete f.goal;
  return before!==JSON.stringify(f);
}

function directions(state,text,model,first){
  const d=state.dossier;
  const refused=excludedSystems(text),blocked=excludedTopics(text);
  const phrase=key(text);
  const noCrm=/(?:без (?:покупки |внедрения )?|не (?:хочу|хотим|покупать|купим|будем покупать|нужно|надо) )(?:нов[уао][югей] |никак[а-я]* |покупать |внедрять )*(?:crm|срм)|(?:crm|срм) (?:больше |нам )?не (?:покупа|купим|нуж|надо)|только (?:в )?(?:excel|таблиц|эксел)/u;
  if(d.kind==='orders'&&noCrm.test(phrase)&&!/(?:есть|уже|наша|своя) (?:crm|срм)|(?:crm|срм) уже (?:есть|куплен)/u.test(phrase))blocked.push('crm');
  const retain=(prior=[],reject,release)=>[...new Set([...prior.filter(s=>!release.includes(s)),...reject])];
  state.refusedSystems=retain(state.refusedSystems,refused,explicitlyRequestedSystems(text));
  state.refusedTopics=retain(state.refusedTopics,blocked,explicitlyRequestedTopics(text));
  const options={refused:state.refusedSystems,refusedTopics:state.refusedTopics};
  const known={orders:'crm',network:'network',documents:'documentData',stock:'stock',queue:'queue',hiring:'hiring',inbox:d.mailKind};
  if(known[d.kind])state.needs=d.kind==='queue'&&!d.booking?[]:[known[d.kind]];
  else if(['cash','money','inbox'].includes(d.kind))state.needs=[];
  else if(first||blocked.length||corrects(text)||!state.needs.length&&allowsGoal.test(key(text))||/также|еще (?:хочу|нуж|надо)|дополнительно|вместо|а (?:нуж|хочу)/.test(key(text))){
    state.needs=[...new Set([...state.needs,...detectTopics(text,options),...verifiedTopics(model,text)])];
  }
  state.needs=state.needs.filter(id=>!state.refusedTopics.includes(id));
  // Scope determines the interview, never whether a catalogue lookup may run.
  // Keep the approved detail and the selected source available even when
  // DeepSeek supplied an empty list of IT topics for a real service.
  if(d.analyst&&d.analyst.scope!=='orders'){
    const task=[d.facts.goal,d.facts.problem,d.facts.source,d.facts.detail,d.facts.rules].filter(Boolean).join('. ');
    const focus=d.analyst.scope==='custom'&&d.facts.goal&&d.facts.goal.length>=15?
      [d.facts.goal,d.facts.detail,d.facts.source,d.facts.rules].filter(Boolean).join('. '):task;
    const focused=detectTopics(focus,options);
    // Goals like "avoid double entry" can be less specific than the approved
    // incident. Recover its topic only if the goal does not identify a service.
    state.needs=(focused.length||focus===task?focused:detectTopics(task,options)).filter(id=>!state.refusedTopics.includes(id)&&
      !(id==='voice'&&/интонаци|по голосу|тембр|анализ.{0,12}разговор/u.test(key(focus))));
  }
  if(d.analyst?.scope==='orders'){
    const task=key([d.facts.problem,d.facts.goal,d.facts.rules].join(' '));
    if(/заявк|заказ|обращени|лид(?!ер)/u.test(task)&&!noCrm.test(task)&&!state.refusedTopics.includes('crm'))state.needs=['crm'];
  }
}
function syncBrief(state){
  const d=state.dossier,f=d.facts,b=state.brief;
  for(const [key,value] of Object.entries({problem:f.problem,business:f.business,goal:f.goal,tools:f.method||f.source})){
    if(value)b[key]=value;
    else delete b[key];
  }
  if(d.kind==='documents'&&d.target)b.tools=d.target;
  const context=d.kind==='general'?{problem:d.origin,goal:[f.detail,f.rules,f.impact].filter(Boolean).join(' ')}:null;
  if(context)state.matchContext=context;
  else delete state.matchContext;
  if(d.kind==='cash'||d.moneyFocus)state.inquiry={focus:d.moneyFocus||'cash',explained:true,report:true,turn:1};
  if(d.kind==='orders'&&state.refusedTopics?.includes('crm'))d.noCRM=true;
  else delete d.noCRM;
  if(f.volume)d.skipped=d.skipped.filter(k=>k!=='volume');
  if(!d.origin&&f.problem)d.origin=f.problem;
}

function requestMore(state){
  const d=state.dossier;
  if(d.analyst){
    if(d.ready){
      const hint=d.analyst.activity;
      if(hint?.shown&&d.pending==='review')hint.confirmed=true;
      return showMatches(state);
    }
    if(readyToDraft(d))return reviewAnalysis(state);
    return askAnalyst(state,null);
  }
  const now=remaining(d,state);
  if(d.ready&&d.pending==='review')return showMatches(state);
  const next=now.find(q=>q.slot===d.pending)||now[0]||review;
  if(d.asked[next.slot]>=3&&next.slot!=='review')return holdDraft(state,next);
  const why=({
    source:d.kind==='cash'?'Вижу разницу с банком. Чтобы оценить сверку, нужно понять, откуда взята вторая сумма.':'Для подбора важно, с какими источниками нужно работать.',
    volume:'Я сохранил вашу задачу. Для оценки нагрузки достаточно приблизительного ответа, можно и пропустить.',
    goal:'Сначала согласуем результат, чтобы предложить подходящую услугу.',
    conditions:'Проверим ограничения перед подбором. Если их пока нет, можно так и сказать.',
    problem:'Сначала нужен хотя бы один рабочий случай.',
    period:'Для сверки важно выбрать один период для обоих источников.'
  })[next.slot]||'Помогу подобрать исполнителя. Нужно понять ещё одну деталь, которая влияет на выбор решения.';
  askNext(state,null,why,next);
}

function decline(state,phrase){
  const d=state.dossier,at=d.pending;
  if(d.asked[at]>=2&&['problem','issue','flow','goal','types','target','fields'].includes(at)||
     at==='detail'&&d.skipped.includes(at))return holdDraft(state,remaining(d,state).find(q=>q.slot===at));
  if(at==='conditions'){
    d.conditions=true;
  }else if(at==='review'||at==='adjust'){
    return askNext(state,null,'Можете изменить любой факт одной фразой.',adjust);
  }else if(at==='goal'){
    if(d.suggestion&&!/не (?:хочу|подойдет)|другой|^нет$/u.test(key(phrase))){
      return askNext(state,null,'Могу предложить первый ориентир. '+d.suggestion,
        {slot:'goal',question:'Взять это за основу или нужен другой итог?',options:['Да, так подойдёт','Хочу другой результат'],proposal:d.suggestion});
    }
    const suggested=({
      orders:'Принимать новые заказы в одном месте, отмечать подтверждение и отслеживать отправку.',
      cash:'Сопоставить движения по счёту со строками отчёта и показать, где впервые возникает разница.',
      network:'Устранить обрывы связи и проверить работу на тех же устройствах.',
      stock:'Увидеть, после какой операции в учёте возникает расхождение с фактическим остатком.',
      documents:'Получать заполненные поля из документов с проверкой сомнительных значений.'
    })[d.kind]||d.plan?.result;
    if(suggested&&!d.suggestion&&skip(phrase))return askNext(state,null,'Можно начать с такого результата. '+suggested,
      {slot:'goal',question:'Такой вариант подойдёт?',options:['Да, так подойдёт','Хочу другой результат'],proposal:suggested});
    return askNext(state,null,'Технических терминов не нужно.',
      {slot:'goal',question:'Что изменится для вас в удачный рабочий день?',options:[]});
  }else if(['problem','flow','issue'].includes(at)){
    const why=at==='flow'?'Для талона важно, закрепляется ли время за человеком.':
      at==='issue'?'Выберите ситуацию, которая ближе к вашей.':'Можно описать, на чём вы теряете время или что приходится переделывать.';
    return askNext(state,null,why);
  }else if(!d.skipped.includes(at))d.skipped.push(at);
  askNext(state,null,at==='conditions'?'':'Оставлю это открытым, без догадок.');
}

const shiftToReport=/(?:перейдем к отчетам|(?:теперь|только|сначала) (?:нуж[а-я]* )?отчет|забудь.{0,15}заказ.+отчет|вместо заказов)/u;
const unrelatedReport=/^(?:(?:также|еще|я|нам|надо|мне|приходится|хочу|вручную|обычно|каждый день|по вечерам|потом|иногда|все еще|сам[аи]?) )*(?:(?:сбор|соб[ие]р[а-я]*|дела[а-я]*|готов[а-я]*|сост[а-я]*|заполн[а-я]*) )?(?:вручную |сводн[а-я]* |эти |дурацк[а-я]* )*отчет[а-я]*(?: вручную| руками| по вечерам| каждый день| за месяц)*$/u;
const profileCorrection=/^хочу (?:поправить|исправить)|^поправить|^(?:хочу |нужен )?другой результат$/u;
const orderPriority=/сначала разберемся с заказами|сначала заказы|только заказы|отчет(?:ы)? (?:не нужен|не нужны)|случайно|не то нажал|ошибся кнопк/u;
const activity=/^(?:новая задача|другая задача|сменить тему|начнем сначала|давай о другом)$/u;

export async function briefingTurn(settings,state,text,fetcher,{connected=false,amend=false}={}){
  const cloud=Boolean(settings.key&&settings.folder);
  if(!state.guided||state.language!=='ru'||state.clarify||state.proposal||state.artwork)return false;
  const raw=key(text);
  const replacement=text.match(/(?:^|[.!?]\s+|,\s*)(?:другая|новая) задача\s*[,.:—! -]+\s*(.+)$/iu);
  const current=replacement?.[1]||text;
  // Keep the dedicated investigation of payment transfers, imported briefs and
  // old closed orders working. A new task always starts with an empty set of facts.
  const replace=!!replacement||different.test(raw)&&!/^теперь (?:мне |нам )?(?:нуж|надо).{0,26}(?:срок|бюджет|запустить|уложиться)/u.test(raw);
  if(!state.dossier&&!replace&&(state.inquiry||state.brief.problem&&state.field!=='refine'||initialHelp.test(raw)&&!quickPrompt(raw)||!cloud&&paymentCase({brief:{problem:text}})))return false;
  if(!cloud&&!state.dossier?.facts.problem&&moneyProblem(text)&&/crm|срм|битрикс/u.test(raw)){
    delete state.dossier;
    return false;
  }
  if(state.field==='refine'&&!state.dossier)return false;
  const systemTask=/автоматическ|систем[уаы],? (?:для|которая|должна)|датчик|распозна[вт]|оповещать|приложени[ея] (?:для|должно)|алгоритм/u.test(key(current));
  const offlineKind=physicalKind(current);
  const physical=systemTask?undefined:offlineKind;
  if(replace||state.field==='refine'||outsider(state.dossier)&&!physical&&
     !/не (?:надо|нуж|ищу)|без (?:программ|бот|автоматиз)|просто (?:люди|людей)/u.test(raw)&&
     (/разбор отклик|резюме|кандидат|автоматиз|систем[уа] для|бот для|программу/u.test(raw)||detectTopics(text).length&&!/склад|землекоп/u.test(raw))){
    resetTask(state);
    if(activity.test(raw)){
      state.dossier=newDossier();
      state.messages.push({role:'user',text});
      askNext(state,null,'Начнём заново. Предыдущую задачу в новый бриф не включу.');
      return true;
    }
  }
  const d=state.dossier??=newDossier();
  const first=!d.facts.problem;
  const phrase=resolveChoice(state,current),s=key(phrase);
  const fromChoice=state.choices.some(c=>key(c.text)===s);
  const record=()=>state.messages.push({role:'user',text});
  const done=fn=>{record();fn();return true;};
  if(pause.test(s)){
    return done(()=>{
      if(!d.ready&&!outsider(d))d.held=true;
      state.pendingQuestion='';
      tell(state,d.facts.problem?'Остановимся здесь. Уже записанные детали останутся в этом чате.':'Остановимся здесь. Когда захотите продолжить, просто напишите.');
    });
  }
  if(metaAnswer.test(s)){
    return done(()=>{
      if(d.analyst)return readyToDraft(d)?reviewAnalysis(state):askAnalyst(state,null);
      if(outsider(d))return outsideHelp(state,'Где их искать?',false);
      if(d.asked[d.pending]>=2&&!d.ready)return holdDraft(state,remaining(d,state).find(q=>q.slot===d.pending));
      const current=d.facts.problem;
      const summary=current?'Уже записал — '+current.replace(/[.! ]*$/u,'.'):'Достаточно одного случая, который вам запомнился.';
      askNext(state,null,summary,remaining(d,state)[0]||review);
    });
  }
  if(outsider(d)&&(buildRequest(phrase)||/^(?:подобрать|подбери(?:те)?|найд(?:и|ите)) (?:компанию|подрядчика|исполнителя)$/u.test(s))){
    const job=cleanFact(d.request)||('Нужны '+d.job+(d.location||''));
    d.facts={problem:job,goal:job,...(d.details?{detail:d.details}:{})};
    d.origin=job;
    startAnalysis(d,'custom');
    directions(state,job,null,true);
    syncBrief(state);
    return done(()=>reviewAnalysis(state));
  }
  const personal=physical==='workers'&&!/(?:строй|компани|подрядчик|фирм|организац|услуг|сантехник|электрик|сварщик|курьер|убор|ремонт)/u.test(s);
  if(personal&&!cloud&&!d.analyst||outsider(d)){
    const fresh=!outsider(d);
    if(physical){
      if(fresh&&!first){
        resetTask(state);
        state.dossier={...newDossier(),kind:physical};
      }else d.kind=physical;
    }
    return done(()=>outsideHelp(state,text,fresh));
  }
  const wants=menu.test(s)||navigation(s)&&asksForOptions(phrase)||/^(?:покажи(?:те)?|давай(?:те)? варианты|подбери(?:те)?|к подбору|кто поможет|ну давай уже)$/u.test(s);
  if(!d.analyst&&d.kind!=='general'&&!first&&buildRequest(phrase)){
    // An explicit draft request must never become a quantity, a tool or a
    // requirement. Ask only for unresolved choices before preparing a draft.
    const pending=remaining(d,state);
    const missing=pending.find(requiredForDraft);
    if(missing){
      d.draftRequested=true;
      return done(()=>askNext(state,null,'Перед сборкой ТЗ уточним самое важное.',missing));
    }
    if(!d.facts.goal&&!state.needs.length)return done(()=>requestMore(state));
    delete d.draftRequested;
    for(const {slot} of pending)if(!d.skipped.includes(slot))d.skipped.push(slot);
    return done(()=>askNext(state,null,'',review));
  }
  if(!d.analyst&&d.kind==='general'&&!first&&buildRequest(phrase)){
    const f=d.facts;
    const original=explicitObjective(f.problem);
    if(original&&(!f.goal||/хотим (?:е[её] )?решить|такая проблема|сейчас (?:мы|я) /iu.test(f.goal)||key(f.goal)===key(f.method)))f.goal=original;
    if(f.business&&/владел|собственник|я работаю/iu.test(f.business))delete f.business;
    for(const k of ['title','edited','editedFor','plan','suggestion'])delete d[k];
    startAnalysis(d,detectTopics(f.goal||f.problem).length?'catalog':'custom');
    state.taskStart=state.messages.length;
    directions(state,[f.goal,f.problem,f.rules].join(' '),null,true);
    syncBrief(state);
  }
  if(d.analyst&&buildRequest(phrase)){
    if(/^пере|заново|еще раз/u.test(s)){
      delete d.editedFor;
      d.composeRequested=true;
    }
    // A previous answer in the same slot may cover a different rule. The
    // build command leaves the current question unanswered in either case.
    if(readyToDraft(d)&&!['problem','goal','review','adjust','aside'].includes(d.pending))skipAnalystQuestion(state);
    return done(()=>reviewAnalysis(state));
  }
  if(wants||d.ready&&yes(phrase)){
    if(d.pending==='aside'){
      d.pending=d.detour?.pending||'';
      delete d.detour;
    }
    return done(()=>requestMore(state));
  }
  if(d.pending==='aside'&&d.detour){
    const side=d.detour;
    delete d.detour;
    d.pending=side.pending;
    if(/^(?:начать с новой задачи|это (?:отдельная|новая|другая) задача|отдельно|последнее|третье)$/u.test(s)){
      resetTask(state);
      const index=state.messages.length;
      const accepted=await briefingTurn(settings,state,side.text,fetcher);
      if(accepted&&state.messages[index]?.role==='user')state.messages[index].text=text;
      return accepted;
    }
    if(/^(?:это часть|связан|вместе|это тоже|одно и то же|по той же|к тому же|дополнени)/u.test(s)){
      if(d.analyst){
        const index=state.messages.length;
        const accepted=await briefingTurn(settings,state,side.text,fetcher,{connected:true});
        if(accepted&&state.messages[index]?.role==='user')state.messages[index].text=text;
        return accepted;
      }
      d.facts.detail=[d.facts.detail,upper(side.text)].filter(Boolean).join(' ').slice(0,600);
      return done(()=>askNext(state,null,'Добавил эту деталь к текущей задаче.'));
    }
    if(/вернемся|прежн|предыдущ|остать|случайно|не то|не связ/u.test(s)||skip(phrase)){
      if(d.analyst&&!side.ready&&side.question)return done(()=>{
        state.pendingQuestion=side.question;
        state.choices=side.choices;
        state.generatedChoices=true;
        tell(state,'Вернёмся к основной задаче. '+side.question);
      });
      return done(()=>d.analyst?(side.ready?reviewAnalysis(state):askAnalyst(state,null)):askNext(state,null,'Вернёмся к основной задаче.'));
    }
  }
  if(profileCorrection.test(s)&&d.pending!=='goal')return done(()=>d.analyst?editAnalysis(state):askNext(state,null,'',adjust));
  if(d.kind==='orders'&&(shiftToReport.test(s)||unrelatedReport.test(s)||d.pending==='aside')){
    if(shiftToReport.test(s)){
      resetTask(state);
      state.dossier=newDossier();
      return done(()=>askNext(state,null,'Перейдём к отчётам. Что в них приходится собирать вручную и для кого они нужны?',
        {slot:'problem',question:'',options:[]}));
    }
    if(d.pending!=='aside')return done(()=>askNext(state,null,'',sideQuestion));
    if(/по этим заказам|связаны|про заказы|из заказов|по заказам/.test(s)){
      d.facts.rules='Нужен также отчёт по этим заказам.';
      return done(()=>askNext(state,null,'Добавил отчёт как часть работы с заказами.'));
    }
    if(orderPriority.test(s)||skip(phrase)||unrelatedReport.test(s))return done(()=>askNext(state,null,'Продолжим с заказами.'));
  }
  if(d.analyst&&d.ready&&s==='нет')return done(()=>editAnalysis(state));
  const skipped=!!d.analyst&&(skip(phrase)||noAnswer(phrase));
  if(skipped)skipAnalystQuestion(state);
  if(!d.analyst&&!first&&(skip(phrase)||noAnswer(phrase)||/^хочу другой результат$/.test(s)||s==='нет'&&['conditions','goal','review'].includes(d.pending)))
    return done(()=>decline(state,phrase));
  if(initialHelp.test(raw)&&!first){
    if(d.analyst)return done(()=>tell(state,'Сохранил уже разобранное. '+(state.pendingQuestion||'')));
    return done(()=>askNext(state,null,/спасибо/u.test(raw)?'Пожалуйста. Сохранил уже разобранное.':'Продолжим с того места, где остановились.',remaining(d,state)[0]||review));
  }
  const okGoal=d.suggestion&&(yes(phrase)||s==='да, так подойдет');
  const digit=d.pending==='volume'&&/^\d{1,6}$/.test(s);
  const valid=cleanFact(phrase);
  const quick=first&&(quickPrompt(phrase)||valid&&quickPrompt(valid));
  const asking=/\?$|^(?:зачем |почему |сколько (?:это |будет )?стоит|что это значит|поясни|как проверить|что посовету)/u.test(fold(phrase));
  const wantsGuidance=first&&/с чего (?:мне |нам |лучше )?начать/u.test(s)&&/нейросет|(?:^| )(?:ии|ai)(?: |$)|алис[ауые]/u.test(s)&&
    !detectTopics(phrase).length&&!requirement(phrase).sector&&!/заказ|заявк|клиент|сотрудник|звонк|документ|обращени|склад|отчет|товар|договор|продаж|перенос|ошиб|провер|вручную/u.test(s);
  const broad=first&&!quick&&(broadRequest.test(s)||wantsGuidance);
  if(broad&&(wantsGuidance||!cloud||settings.promptId)){
    return done(()=>askNext(state,null,'Помогу выбрать, с чего начать. Для этого хватит одного примера из работы.'));
  }
  const short=d.analyst&&(skipped||yes(phrase)||s==='нет'||/^\d{1,6}$/u.test(s));
  if(!quick&&!short&&(!valid||trivial.test(s)||nonAnswer.test(s)||digression.test(s)||noiseOnly(s))&&!asking&&!okGoal&&!digit&&!both(phrase)){
    if(d.analyst)return done(()=>tell(state,'Оставлю описание без изменений. '+(state.pendingQuestion||'')));
    if(d.asked[d.pending]>=2&&!d.ready)return done(()=>holdDraft(state,remaining(d,state).find(q=>q.slot===d.pending)));
    return done(()=>askNext(state,null,first?'Опишите рабочую ситуацию любыми словами.':'Последний ответ не буду добавлять в бриф.',remaining(d,state)[0]||review));
  }
  const structured=!d.analyst&&!first&&(fromChoice&&!state.generatedChoices||okGoal||digit||d.pending==='conditions'&&(termsOnly.test(s)||skip(phrase))&&!asking);
  let model=null;
  // A broad opener such as "Нужен ИИ" is intentionally absent from the
  // brief. Only trust an actual option from the fixed menu we just showed.
  const offered=fromChoice&&d.analyst&&d.pending==='goal'&&
    quickPrompt(d.facts.problem||state.messages.findLast(m=>m.role==='user')?.text||'');
  const quickAnswer=offered?.options?.some(option=>key(option)===s);
  // Common one-line service orders and our own fixed answers can be
  // interpreted deterministically. Keep complex narratives with DeepSeek.
  const shortService=first&&!quick&&valid&&valid.length<=40&&hasSpecificTask(valid)&&
    !systemTask&&!personal&&!/[?!]|(?:^| )(?:если|без|нельзя|не|или|кроме|только|сначала)(?: |$)/u.test(s)&&
    !emergency(phrase)&&!!requirement(valid).sector;
  const preset=fromChoice&&d.analyst?.service&&d.pending==='detail'&&!skipped;
  const scripted=structured||quick||quickAnswer||shortService||preset;
  if(cloud&&!scripted){
    try{model=await understand(settings,state,phrase,fetcher);}catch{/* Continue with confirmed facts only. */}
  }
  state.mode=model?'yandex':cloud?(scripted?'script':'fallback'):'local';
  const clear=first&&(!!quick||hasSpecificTask(valid));
  const invalidAnswer=fromChoice&&d.analyst&&(model?.research?.relation!=='same'||['unrelated','unclear'].includes(model?.research?.intent));
  const research=invalidAnswer||clear&&['unrelated','unclear'].includes(model?.research?.intent)?undefined:model?.research;
  const fact=okGoal||digit||both(phrase)&&atPair(d)?phrase:valid;
  if(broad)return done(()=>inviteProject(state,model));
  const known=detectTopics(phrase);
  const proposed=research?.scope?({find_workers:'workers',physical_service:'physical'}[research.intent]||'general'):
    !model&&systemTask&&offlineKind?'general':classify(phrase,known,research);
  if(proposed==='workers'&&personal&&(first||research?.relation==='change')){
    d.kind=proposed;
    return done(()=>outsideHelp(state,text,true));
  }
  // A correction can start with context ("поговорила с регистратурой").
  // A refusal plus a new goal overrides the earlier request even if the
  // classifier called it a continuation. Keep the customer's other limits.
  const changesService=!first&&fact&&!asking&&d.kind==='general'&&state.needs.includes('voice')&&(
    excludedTopics(phrase).includes('voice')&&known.some(id=>id!=='voice')||
    /(?:обзвон.{0,9}не нуж|без обзвона|не (?:нужен|нужно) обзвон|только входящ)/u.test(s)&&/входящ/u.test(s));
  if(changesService){
    d.origin=d.facts.problem=fact;
    for(const k of ['goal','detail','success'])delete d.facts[k];
    delete d.plan;
  }
  const relatedAnswer=d.analyst&&research?.intent==='project'&&(research.relation==='aside'&&!research.evidence.length||
    research.evidence.some(e=>['impact','volume','period','success','rules'].includes(e.slot)));
  if(!changesService&&!connected&&!relatedAnswer&&!first&&fact&&!structured&&!asking&&!fromChoice&&!termsOnly.test(s)&&
      (research?.relation==='aside'||research?.relation==='change'&&!corrects(phrase)&&
       !linkedTo(fact,Object.values(d.facts).join(' '))&&!(proposed===d.kind&&proposed!=='general'))){
    d.detour={text:fact,pending:d.pending,ready:d.ready,question:state.pendingQuestion,choices:state.choices};
    return done(()=>askNext(state,null,'',connection));
  }
  // An AI interview has no fixed list of required fields. Keep the old
  // questionnaire available for offline catalogue examples and saved forms.
  const unmatched=!model&&(cloud||!known.length)&&explicitObjective(fact);
  const projectQuestion=research?.intent==='project'&&model?.question&&!known.length;
  const orderService=first&&(proposed==='physical'||proposed==='workers'||clear&&requirement(fact).sector&&
    !['orders','cash','money','inbox','documents','network','queue','hiring','stock'].includes(proposed));
  const directProject=first&&clear&&/^(?:внедрить|установить|настроить|подключить|запустить|разработать|заказать) /u.test(key(valid))&&requirement(fact).digital;
  const adaptive=d.analyst||research?.scope&&(first||d.kind==='general')||
    first&&(quick||orderService||directProject||emergency(phrase)||proposed==='general'&&(unmatched||projectQuestion||clear&&!known.length));
  if(adaptive){
    if(first&&(research?.intent==='unrelated'||research?.intent==='unclear'&&
        research.evidence.every(e=>['role','business'].includes(e.slot))&&!(systemTask&&explicitObjective(fact)))){
      return done(()=>inviteProject(state,model));
    }
    const correction=changesService||research?.relation==='correction'||!research&&corrects(phrase);
    if(!skipped&&fact)readTerms(state,fact);
    if(changesService){
      d.facts.goal=explicitObjective(fact)||fact;
      delete d.editedFor;
      delete d.edited;
      d.ready=false;
    }else if(!skipped)collectEvidence(d,phrase,research,{first,fromChoice,correction});
    const a=startAnalysis(d,research?.scope);
    if(orderService&&a.scope!=='critical')a.service=true;
    if(correction)delete a.activity;
    if(correction){
      a.open=[];
      d.skipped=[];
      state.needs=[];
    }
    if(!skipped&&fact&&(changesService||research?.relation!=='question')){
      const source=[d.facts.problem,d.facts.goal,d.facts.source,d.facts.detail,d.facts.rules].filter(Boolean).join('. ');
      directions(state,source,null,true);
      if(a.scope==='catalog'&&!changesService){
        const verified=verifiedTopics(model,phrase);
        state.needs=[...new Set([...state.needs,...verified])].filter(id=>!state.refusedTopics.includes(id));
      }
    }
    syncBrief(state);
    record();
    suggestActivity(state,research?.activity);
    const prefix=skipped?'Оставлю этот вопрос открытым.':!model&&cloud&&!scripted?'Сейчас ИИ недоступен. Сохранил ваши слова в черновике.':'';
    const force=!!quickAnswer||!!preset||asksForOptions(phrase)&&!first;
    const check=!!model?.question&&research?.next!=='review'&&!skipped&&!amend&&!force&&
      ['critical','custom'].includes(a.scope)&&a.turns>0&&a.turns<4&&readyToDraft(d)&&
      !d.skipped.includes(research?.next)&&(!d.asked[research?.next]||d.facts[research.next]);
    if(check&&await settledQuestion(settings,fetcher,d.facts,state.pendingQuestion||'',model.question)){
      reviewAnalysis(state,prefix);
    }else askAnalyst(state,invalidAnswer||clear&&!research?null:model,{prefix,force,amend:amend&&!replace,quickStart:quick});
    if(quickAnswer&&d.ready&&cloud)d.concise=true;
    return true;
  }
  if(first&&!known.length&&proposed==='general'&&!hasTask(s)&&!(s.length>30&&incident(s))&&!model?.facts?.problem&&!research?.evidence?.some(n=>n.slot==='problem')){
    if(fact){
      recordCommon(d,fact,false);
      if(d.facts.business)state.brief.business=d.facts.business;
    }
    const idea=research?.intent==='unrelated'?'Я помогаю описать задачу и подобрать компанию в Краснодарском крае.':model?.reply;
    return done(()=>askNext(state,model,idea||'Начнём с одной ситуации из вашей работы.'));
  }
  if(!first&&(asking&&(!hasTask(s)||research?.relation==='question')||research?.intent==='unrelated')){
    const response=model?.reply||(/цен|стоим|сколько/.test(s)?'Стоимость зависит от объёма работы. Подтверждённой оценки по вашей задаче пока нет.':'Для начала нужен один пример из вашей работы.');
    return done(()=>askNext(state,null,response,remaining(d,state)[0]||review));
  }
  if(first){
    d.kind=proposed;
    d.origin=fact;
  }else if(d.kind==='money'&&proposed==='cash')d.kind='cash';
  if(!fact)return done(()=>askNext(state,model,'Этот ответ не записал как рабочее требование.'));
  const before=JSON.stringify(state.brief);
  const at=d.pending;
  readTerms(state,fact);
  const changed=interpret(d,fact,first,model,fromChoice);
  directions(state,phrase,model,first);
  syncBrief(state);
  record();
  const outstanding=remaining(d,state);
  if(d.draftRequested){
    const missing=outstanding.find(requiredForDraft);
    if(!missing&&(d.facts.goal||state.needs.length)){
      delete d.draftRequested;
      for(const {slot} of outstanding)if(!d.skipped.includes(slot))d.skipped.push(slot);
      askNext(state,null,'',review);
      return true;
    }
    if(missing&&(d.asked[missing.slot]||0)<2){
      askNext(state,null,'',missing);
      return true;
    }
  }
  if(!outstanding.length&&asksForOptions(phrase)){
    d.ready=true;
    state.exploring=false;
    state.field='goal';
    showMatches(state);
    return true;
  }
  let prefix='';
  if(!first&&!changed&&before===JSON.stringify(state.brief)&&at!=='conditions'&&!d.moneyFocus&&outstanding.length){
    if(d.asked[at]>=2&&['problem','goal','issue','flow','types','fields','target'].includes(at)){
      holdDraft(state,outstanding.find(q=>q.slot===at));
      return true;
    }
    if(d.asked[at]>=2&&!d.skipped.includes(at)){
      d.skipped.push(at);
      prefix='Не буду додумывать этот пункт. Перейдём к следующему.';
    }else prefix='Пока оставлю этот пункт открытым.';
  }
  askNext(state,model,prefix);
  return true;
}
const atPair=d=>d.pending==='break'||d.pending==='source'&&d.kind==='orders';

// Pasted handoffs carry evidence in named rows. Never read facts, figures,
// promises or providers out of the proposed plan below the separator.
const importSlots={
  'Сфера бизнеса':'business','Кто работает':'role','Где возникает сбой':'detail','Подробности':'detail',
  'Как работают сейчас':'method','Каналы заказов':'source','Откуда берут данные':'source',
  'Формат документов':'source','Где пропадает связь':'source','Получение талона':'source','Источники':'source',
  'Период сверки':'period','Заказы':'volume','Операции':'volume','Поток посетителей':'volume',
  'Частота и длительность':'volume','Объём документов':'volume','Масштаб работы':'volume',
  'Последствия':'impact','Критерий заказчика':'success','Условия':'rules','Желаемый результат':'goal'
};
export function resumeImported(state,document){
  if(!state.guided||state.language!=='ru')return false;
  const b=state.brief,problem=cleanFact(b.problem);
  const rows=document?.rows||[];
  const part=key(b.goal);
  if(!document&&b.business&&b.goal&&b.tools&&!vague(b.goal)&&!unrelatedReport.test(part))return false;
  if(!document&&(moneyProblem(problem)||paymentCase({brief:b})))return false;
  const d=state.dossier=newDossier();
  state.taskStart=Math.max(0,state.messages.length-1);
  if(!problem){
    state.brief={};
    state.needs=[];
    askNext(state,null,'Сначала разберём одну рабочую ситуацию.');
    return true;
  }
  const heading=rows[0]?.[1]||'';
  const description=[problem,b.goal].filter(Boolean).join(' ');
  const topic=rows.find(([key])=>['Каналы заказов','Период сверки','Получение талона','Формат документов','Где пропадает связь','Где возникает сбой'].includes(key));
  d.kind=({'Каналы заказов':'orders','Период сверки':'cash','Получение талона':'queue','Формат документов':'documents',
    'Где пропадает связь':'network','Где возникает сбой':'orders'})[topic?.[0]]||classify(description,detectTopics(description));
  const service=outsider(d)||!!requirement(description).sector;
  if(service)d.kind='general';
  d.origin=problem;
  interpret(d,problem,true,null,false);
  if(document){
    for(const [label,value] of rows){
      const slot=importSlots[label],fact=cleanFact(value);
      if(!fact)continue;
      if(slot)d.facts[slot]=fact;
      if(label==='Документы')d.types=fact;
      if(label==='Поля документа')d.fields=fact;
      if(label==='Куда перенести данные')d.target=fact;
    }
    if(d.kind==='orders'&&d.facts.detail){
      d.confirm=/ответ|подтвер/iu.test(d.facts.detail);
      d.ship=/отправ|отгруз/iu.test(d.facts.detail);
    }
    if(d.kind==='queue'&&d.facts.goal)recordCommon(d,d.facts.goal);
  }else{
    if(cleanFact(b.business))d.facts.business=cleanFact(b.business);
    if(cleanFact(b.goal)&&!(d.kind==='orders'&&unrelatedReport.test(part)))d.facts.goal=cleanFact(b.goal);
    if(cleanFact(b.tools)&&key(b.tools)!==key(d.target))d.facts.method=cleanFact(b.tools);
  }
  state.needs=[];
  if(d.kind==='general'&&(service||document&&(emergency(description)||!detectTopics(description).length))){
    const f=d.facts;
    const original=explicitObjective(problem);
    if(original&&(!f.goal||/хотим (?:е[её] )?решить|такая проблема|сейчас (?:мы|я) /iu.test(f.goal)||key(f.goal)===key(f.method)))f.goal=original;
    if(f.goal&&heading===problem&&!rows.some(([k])=>k==='Что происходит'))f.problem=f.goal;
    if(f.business&&/владел|собственник|я работаю/iu.test(f.business))delete f.business;
    d.origin=f.problem;
    startAnalysis(d);
    state.taskStart=state.messages.length;
    syncBrief(state);
    reviewAnalysis(state,'Перенёс исходные требования. План работы составлю заново.');
    return true;
  }
  directions(state,Object.values(d.facts).join('. '),null,true);
  syncBrief(state);
  askNext(state,null,'Перенёс известные детали из брифа.');
  return true;
}

// Old clients sometimes saved only the most recent quick reply as a goal.
// Replay a narrowly identifiable, unsubmitted case once. We may use the
// preceding question to disambiguate "both", never as evidence by itself.
export function recoverBriefing(state){
  if(state.dossier||state.stage!=='results'||state.language!=='ru'||!state.guided||state.privateTest||state.artwork||
     state.preferredCompany||state.selectionPrompt||state.trial||state.refusedTopics?.length||state.refusedSystems?.length)return;
  const goal=key(state.brief.goal);
  const displaced=unrelatedReport.test(goal)||/^(?:по телефону|по телефону и в переписке|сначала в голове|переписка с клиентами|пока не знаю)/u.test(goal);
  const balance=state.inquiry?.focus==='cash'&&/сверять поступления и выплаты с изменением остатка/u.test(goal);
  if(!displaced&&!balance)return;
  const history=state.messages.slice(-32);
  if(history.some(m=>m.role==='user'&&(/бриф и тз|бриф на подбор|новая задача|изменить задачу|другая задача|передумал|забудь|вместо этого/iu.test(m.text))))return;
  const first=history.findIndex(m=>m.role==='user'&&classify(m.text)===(displaced?'orders':'money')&&
    (key(m.text).includes(key(state.brief.problem))||linkedTo(m.text,state.brief.problem)));
  if(first<0)return;
  const d=newDossier();
  d.kind=displaced?'orders':'money';
  for(let i=first;i<history.length;i++){
    const m=history[i];
    if(m.role!=='user')continue;
    const line=cleanFact(cleanMessage(m.text));
    const previous=history[i-1];
    if(both(m.text)&&previous?.role==='assistant'&&/отправ/iu.test(previous.text)&&/подтвер[дж]|ответить/iu.test(previous.text)){
      d.pending='break';
      recordCommon(d,m.text);
      d.pending='';
    }else if(line&&!menu.test(key(line))&&!unrelatedReport.test(key(line))){
      if(i===first)d.origin=line;
      if(displaced&&/телефон|переписк/.test(key(line)))d.pending='source';
      recordCommon(d,line,i===first);
    }
  }
  if(displaced&&(!d.facts.method||!d.facts.source)||balance&&(!d.side||d.kind!=='cash'))return;
  state.dossier=d;
  state.needs=displaced?['crm']:[];
  delete state.resultRevision;
  delete state.taskDetails;
  delete state.pilot;
  delete state.matchContext;
  syncBrief(state);
  askNext(state,null,'Восстановил детали из ваших ответов. '+d.facts.problem+' Дополним задачу перед подбором.');
}

export function editNotes(state,data){
  if(!data||typeof data!=='object'||Array.isArray(data))return false;
  const d=state.dossier;
  const values={};
  const fields=['problem','business','role','source','method','detail','impact','volume','period','goal','rules','success','budget','timing'];
  for(const name of fields){
    if(!Object.hasOwn(data,name))continue;
    if(typeof data[name]!=='string'||data[name].length>900)return false;
    const value=cleanMessage(data[name]).replace(/\s+/gu,' ').trim();
    if(value&&publicFact(value)!==value)return false;
    values[name]=value;
  }
  if(!values.problem||vague(values.problem)||Object.values(values).join(' ').length>2300)return false;
  const old=d.facts,changed=Object.keys(values).filter(k=>values[k]!==((['budget','timing'].includes(k)?state.brief:old)[k]||''));
  if(d.analyst&&key(old.problem)===key(old.goal)&&changed.includes('goal')&&!changed.includes('problem')&&values.goal){
    values.problem=values.goal;
    changed.push('problem');
  }
  if(d.analyst&&key(old.problem)===key(old.goal)&&changed.includes('problem')&&!changed.includes('goal')){
    values.goal=explicitObjective(values.problem)||values.problem;
    changed.push('goal');
  }
  const other=changed.includes('problem')&&!linkedTo(values.problem,old.problem);
  if(other)resetTask(state);
  const notes=state.dossier??=newDossier();
  if(other){
    notes.kind=classify(values.problem,detectTopics(values.problem));
    if(outsider(notes))notes.kind='general';
    recordCommon(notes,values.problem,true);
  }
  if(changed.some(k=>!['timing','budget'].includes(k))){
    delete notes.editedFor;
    delete notes.plan;
    delete notes.edited;
    delete notes.suggestion;
    notes.pending='';
    notes.asked={};
  }
  for(const k of changed){
    const target=['timing','budget'].includes(k)?state.brief:notes.facts;
    if(values[k])target[k]=values[k];
    else delete target[k];
  }
  if(d.analyst||other&&requirement(values.problem).sector){
    if(other&&!changed.includes('goal'))notes.facts.goal=explicitObjective(values.problem);
    const a=startAnalysis(notes,other?'custom':d.analyst.scope);
    if(changed.length){
      a.open=[];
      notes.skipped=[];
      state.taskStart=state.messages.length;
    }
  }
  if(changed.includes('problem'))notes.origin=values.problem;
  if(changed.includes('detail')&&notes.kind==='orders'){
    notes.ship=/отправ|отгруз/iu.test(notes.facts.detail);
    notes.confirm=/ответ|подтвер/iu.test(notes.facts.detail);
  }
  if(changed.some(k=>['problem','goal','detail','source','rules'].includes(k))){
    const source=[notes.facts.problem,notes.facts.goal,notes.facts.detail,notes.facts.source,notes.facts.rules].filter(Boolean).join(' ');
    if(other||notes.kind==='general')state.needs=[];
    directions(state,source,null,true);
  }
  if(notes.kind==='queue'&&changed.includes('goal')){
    delete notes.booking;
    recordCommon(notes,values.goal||'');
    if(values.goal)notes.facts.goal=values.goal;
  }
  if(notes.kind==='cash'&&changed.includes('problem'))notes.side=/больше|выше/iu.test(values.problem)?'more':/меньше|ниже/iu.test(values.problem)?'less':'';
  syncBrief(state);
  delete state.resultRevision;
  delete state.pilot;
  state.messages.push({role:'user',text:'Изменить бриф'});
  if(notes.analyst){
    reviewAnalysis(state,'Сохранил правки.');
    return true;
  }
  const more=remaining(notes,state);
  if(more.length||state.stage!=='results'){
    askNext(state,null,'Сохранил правки.');
  }else{
    notes.ready=true;
    state.exploring=false;
    state.field='goal';
    showMatches(state,false,{announce:false});
    tell(state,'Бриф и ТЗ обновлены. Проверьте текст перед отправкой.');
  }
  return true;
}

export function amendNotes(state,text){
  const s=key(text);
  if(different.test(s)){
    resetTask(state);
    return 'new';
  }
  if(text.includes('?')&&!/^(?:(?:можно |давайте |а |я |пожалуйста )+)?(?:исправь|уточню|уточни[тм]|добавь|перепутал|поправ|нельзя ли добавить)/u.test(s))return;
  if(/^(?:как|когда|где|почему|зачем|кто|какие|сколько|что) /u.test(s)&&!/^(?:как и договаривались|что касается) /u.test(s))return;
  const d=state.dossier;
  const fact=cleanFact(text);
  if(!fact)return;
  const term=/бюджет|срок|пилот|ограничени/u.test(s);
  const explicit=/исправ|уточн|добавь|на самом деле|не хот|без |нельзя|только |теперь |еще |у нас |перепут|ошиб|не .+, а |вместо /u.test(s);
  if(d.kind==='general'&&buildRequest(text)||d.analyst&&(term||explicit||corrects(text)||explicitObjective(text)||volumeOf(fact)||profileCorrection.test(s))){
    delete state.resultRevision;
    delete state.pilot;
    return 'analyse';
  }
  if(!volumeOf(fact)&&!term&&!explicit&&!/в (?:месяц|день|неделю).{0,26}\d+/u.test(s))return;
  const previous=JSON.stringify([d.facts,state.brief]);
  if(term)readTerms(state,fact);
  if(!term||explicit){
    d.pending='adjust';
    recordCommon(d,fact);
    const count=fact.match(/(?:в|за) (?:месяц|день|неделю)\s*(?:обрабатываем|получаем|проходит|поступает|приходит)?\s*\d+[^.?!]*/iu);
    if(count) d.facts.volume=upper(count[0]);
    if(previous===JSON.stringify([d.facts,state.brief])&&explicit)d.facts.rules=fact;
    directions(state,fact,null,false);
  }
  syncBrief(state);
  if(previous===JSON.stringify([d.facts,state.brief]))return;
  delete d.edited;
  delete d.plan;
  delete d.editedFor;
  delete state.resultRevision;
  delete state.pilot;
  state.messages.push({role:'user',text},{role:'assistant',text:'Сохранил уточнение в брифе. Проверьте обновлённое ТЗ перед отправкой.'});
  return 'updated';
}
