import {fold,withoutPrivatePlaceholders,noiseOnly} from './language.mjs';

export const documentTitle='Бриф и ТЗ для исполнителя';
export const proposalHeading='Предлагаемый план работ и приёмки';
// Import customer-supplied facts only. Never promote proposed tests, numbers
// or examples into requirements when a document is pasted into a new chat.
export function readDocument(lines,labels){
  if(lines[0]!==documentTitle)return;
  const end=lines.indexOf(proposalHeading);
  if(end<2||end>20||!lines[1].startsWith('Задача — '))return;
  const fields={};
  const extra=[];
  const rows=[];
  const additional=new Set(['Как работают сейчас','Кто работает','Где возникает сбой','Каналы заказов','Откуда берут данные',
    'Формат документов','Где пропадает связь','Получение талона','Источники','Последствия','Период сверки','Заказы',
    'Операции','Поток посетителей','Частота и длительность','Объём документов','Масштаб работы','Документы',
    'Поля документа','Куда перенести данные','Критерий заказчика','Условия']);
  for(const line of lines.slice(1,end)){
    const pair=line.match(/^(.{1,40}?) — (.+)$/u);
    if(!pair)return;
    const [,label,value]=pair;
    rows.push([label,value]);
    if(label==='Что происходит'){
      fields.problem=value;
      continue;
    }
    if(additional.has(label)){
      extra.push(label+' — '+value);
      continue;
    }
    const key=Object.keys(labels).find(k=>labels[k]===label)||
      ({'Системы и процесс':'tools','Подробности':'goal','Дополнительно':'goal'})[label];
    if(!Object.hasOwn(labels,key)||fields[key]&&key!=='goal')return;
    fields[key]=[fields[key],value].filter(Boolean).join(' ');
  }
  if(extra.length)fields.tools=[fields.tools,...extra].filter(Boolean).join('. ');
  return {...fields,rows};
}

export function emptySubmission(text){
  const lines=text.split(/\r?\n/u);
  const end=lines.indexOf(proposalHeading);
  const facts=lines.slice(0,end<0?lines.length:end).filter(s=>!/^ *(?:Бриф на подбор исполнителя|Бриф и ТЗ для исполнителя|Сфера бизнеса|Как работаете сейчас|Системы и процесс|Бюджет|Сроки|Направления)(?: — |$)/iu.test(s))
    .map(s=>s.replace(/^\s*(?:Задача|Желаемый результат|Подробности|Дополнительно)\s*[—:-]\s*/iu,'')).filter(s=>!vague(s));
  return !facts.length||unresolvedTicket(facts.join(' '))||noiseOnly(facts.join(' '));
}

const key=text=>fold(withoutPrivatePlaceholders(text)).replace(/[.!?… ,;]+$/u,'');
export const noAnswer=text=>/^(?:(?:пока |я |даже )*(?:не знаю|не понимаю|затрудняюсь|сложно сказать|не могу сказать)(?:,? как (?:это )?(?:точнее |лучше |правильно )?(?:описать|объяснить|сформулировать))?|не решили|не определились|уточнить|уточним с исполнителем|позже|пропустить|давайте сначала на примере|пока обсуждаем|нет данных|не указано)$/u.test(key(text));
export const navigation=text=>/^(?:да[, ]+)?(?:(?:подбери(?:те)?|покаж(?:и|ите)|найд(?:и|ите)|показать|подобрать|посоветуйте)(?: мне| нам)?(?: подходящ[а-я]+)? (?:компани[а-я]+|вариант[а-я]*|исполнител[а-я]+|подрядчик[а-я]+|кто поможет)|спасибо|да|нет|давайте|конечно|кто поможет|привет|здравствуйте|хорошо|ок|первый вариант|варианты|подбор|[1-4])$/u.test(key(text));
export const emptyAnswer=text=>!key(text)||noAnswer(text)||navigation(text);
export const category=text=>/^(?:переписка с клиентами|документы от поставщика|таблица с данными|хочу ии|нужен ии|автоматизация|нужна помощь|помогите|меньше ошибок|меньше ручной работы|другая задача|нужно решить проблему|есть проблема|не знаю что хочу|затрудняюсь ответить|все плохо|ничего не работает|цифровизация|сделать лучше|хочу автоматизацию|нужна автоматизация)$/u.test(key(text));
export const vague=text=>emptyAnswer(text)||category(text);

// A channel or installed device alone is not evidence that it is faulty.
const connection=String.raw`(?:интернет(?:а|ом|у|е)?(?![а-я-]| магазин)|wi[ -]?fi|вай[ -]?фай|подключени[ея] к сети|доступ[а]? к сети)`;
const symptom=String.raw`(?:пропа[лд]|отвал|падает|обрыв|обрыва|сбо[ияйе]|перебо|отключа|отключил|прерыва|нестабил|вылета|тормоз|медленн|плох[оа]|не работа|не груз|нет (?:связи|доступа|интернет))`;
const fault=new RegExp(connection+'[^,.;!?]{0,40}'+symptom+'|'+symptom+'[^,.;!?]{0,32}'+connection,'u');
export function networkFault(text){
  return fold(text).replace(/(?<![а-я])инет(?![а-я])/gu,'интернет').split(/[.!?;\n]|, (?:но|а) /u).some(s=>
    !/без (?:сбоев|перебоев|обрывов)|не пропада|не отключа|интернет (?:уже )?(?:работает )?(?:стабил|исправ|нормаль)|интернет.магазин/u.test(s) &&
    (fault.test(s)||/(?:нет интернета|перебои с интернетом|интернет (?:то есть|постоянно рвется)|проблем[аы] с интернетом)/u.test(s)));
}
export const hasTicket=text=>/(?<![а-я])талон(?:чик)?(?:ы|а|ов|ом|у|е|ами|ам)?(?![а-я])/u.test(fold(text)) &&
  !/гарантийн|на питани|на бензин|на топлив|на скидк|посадочн|больничн/u.test(fold(text));
export const slotBooking=text=>/заранее|предварительн|слот|по времени|на (?:конкретное |свободное )?время|выб[иор][а-я]* (?:свободн[а-я]+ )?(?:дат[уа] и )?врем|запис[ьи]|записыва/u.test(fold(text));
export const walkIn=text=>/жив[ауой]+ очеред|при входе|при посещении|на месте|по (?:приходу|порядку)|без записи|терминал|по очереди/u.test(fold(text));
export const ticketFlow=text=>hasTicket(text)&&(slotBooking(text)||walkIn(text)||/очеред|посетител|на прием|вызов.*номер|мфц|табло/u.test(fold(text)));
export const unresolvedTicket=text=>hasTicket(text)&&!ticketFlow(text)&&
  /(?:выда[вчт]|получ|печат|нуж[а-я]* (?:электронные )?талон|надо талон|^талон)/u.test(key(text));

export const ticketPrompt=['Как должен работать талон — клиент бронирует время заранее или получает номер в очереди на месте?',
  ['Клиент заранее выбирает время и получает талон','Посетитель получает талон в порядке живой очереди','Нужны и запись по времени, и живая очередь']];
export const networkPrompt=['На каких устройствах пропадает связь и как они подключены?',
  ['Сразу на всех устройствах, в том числе по кабелю','Только по Wi-Fi','На одном устройстве']];
export const examplePrompt=['Что именно пошло не так в последний раз и какой результат вы хотели получить?',
  ['Заявки теряются в переписке','Клиенты долго ждут ответа','Сотрудник вручную переносит данные из документов']];

// Keep supplementary evidence for the current task only. No raw transcript,
// assistant text, supplier questions, contact details or control commands.
const privateData=/\[(?:ключ|телефон|имя|почта)\]|https?:\/\/|@|парол[ья]|токен|секрет(?!ар)|конфиденциал|не (?:передавай|показывай|сообщай|включай)|между нами|только для (?:тебя|вас|ии)|код (?:доступа|компании)|[a-z\d_-]{22,}/iu;
export function publicFact(text){
  return String(text||'').split(/(?<=[.!?;])\s+|\n+/u).map(line=>line.trim())
    .filter(s=>!emptyAnswer(s)&&!privateData.test(s)).join(' ').replace(/\s+/gu,' ').trim();
}
const evidence=[
  ['hours',/после закрытия|в часы пик|в выходн|по ночам|ночью|в нерабочее время|в рабочие часы/u],
  ['destination',/(?:выгруз|перено|перенес|занос|запис|отправ)[^.!?]{0,40} в (?:excel|1с|таблиц|битрикс|crm)/u],
  ['software',/1с\s*:\s*|бухгалтерия [\d.]|битрикс ?24|amocrm/u],
  ['format',/в pdf|скан[а-я]*|фото (?:счет|документ)|файл[а-я]* (?:csv|xlsx|pdf)/u],
  ['frequency',/(?:\d+|кажд[а-я]+|несколько|дважды|раз) (?:раз[а-я]* |[а-я]+ )?(?:в|за|каждые) (?:\d+ )?(?:день|час|смен|недел|месяц|сутк|минут)|ежеднев|ежемесяч|(?:в|за) (?:день|смену|месяц) [а-я ]{0,16}\d+/u],
  ['duration',/\d+(?:[-– ]\d+)? (?:секунд|минут|час|мин(?![а-я]))/u],
  ['devices',/устройств|по кабел|только (?:на |по )?(?:wifi|вай.?фай)|на всех (?:компьютер|телефон)/u],
  ['input',/вручную|в (?:excel|1с|битрикс|таблице|журнале)|расписание вед|получает талон|талон (?:через|на|по)/u],
  ['impact',/из-за этого|в результате|приходится|не успева|теряем|не можем|простаива|останавлива/u],
  ['limit',/не (?:более|меньше|менее)|не выше|не ниже|\d+ ?%|\d+ из \d+/u]
];
export function rememberDetails(state,answer){
  if(!state.guided||state.language!=='ru'||!state.brief.problem||state.proposal||state.inquiry)return;
  for(const sentence of String(answer).split(/(?<=[.!?;])\s+|\n+/u)){
    const line=publicFact(sentence);
    if(!line||line.length>320||/[?]|бюджет|срок|прайс|цен[ау] |руб|₽|подберите|покажите|посоветуйте|выбираю компанию|откаж|вместо|не (?:нуж|надо|хот)|передумал|раньше|больше не/iu.test(line))continue;
    const topic=evidence.find(([,re])=>re.test(fold(line)))?.[0];
    if(topic)(state.taskDetails??={})[topic]=line;
  }
}

// Only explicit operational details following the result cards may amend a
// draft here. Questions, new requirements and corrections use the normal router.
export function supplement(state,text){
  if(!state.guided||state.privateTest||state.artwork||state.inquiry||!state.brief.problem||
    text.length>320||/[?]|отмен|поменя|вместо|раньше|уже не|теперь|новая задача|бюджет|срок|стоимост|передумал|сколько|не (?:хочу|надо|нуж)|кто |давайте|можно ли/iu.test(text)||
    publicFact(text)!==text.trim())return false;
  const t=fold(text);
  const relevant=state.needs.some(id=>({
    network:/устройств|минут|кабел|по wifi|раз в/u,
    queue:/выда[чт]|получает талон|талон (?:через|на|по)|расписание вед/u,
    documentData:/скан|текстов[а-я]+ pdf|бухгалтерия|1с:|счет|накладн|документ/u,
    voice:/после закрытия|ночью|звонк/u,stock:/вручную|в (?:excel|1с|таблице)/u
  })[id]?.test(t));
  if(!relevant)return false;
  const before=JSON.stringify(state.taskDetails);
  rememberDetails(state,text);
  return before!==JSON.stringify(state.taskDetails);
}
