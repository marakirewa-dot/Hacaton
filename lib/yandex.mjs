import {readFileSync} from 'node:fs';
import {cleanMessage, labels} from './interview.mjs';
import {dialogueContext} from './context.mjs';
import {researchSchema,readResearch,readPlan} from './brief-evidence.mjs';
import {analystInstructions,analystSchema,asExtraction} from './analyst-contract.mjs';
import {caseNames,discover} from './discovery.mjs';
import {investigationFocus,moneyProblem} from './investigation.mjs';
import {topics, normalize, profiles, describesPastWork, supportsQuotedTopic, recordVerifiedTopics, semanticContext} from './matching.mjs';
import {requestScope, countAfterNumber, currencyWord, detectLanguage, fold, groupedInteger, numericAtom, numericRange} from './language.mjs';

const instructions = readFileSync(new URL('../agent-instructions.md', import.meta.url), 'utf8');
const fields = Object.keys(labels);
const typeString = {type: 'string'};
const topicIds = topics.map(t => t.id);
const schema = {
  type: 'object', additionalProperties: false, required: ['facts', 'needs', 'field', 'question', 'options', 'reply'],
  properties: {
    facts: {type: 'object', additionalProperties: false, required: fields,
      properties: Object.fromEntries(fields.map(k => [k, typeString]))},
    needs: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['id', 'quote'],
      properties: {id: {type: 'string', enum: [...topicIds,...Object.keys(caseNames)]}, quote: typeString}}},
    field: {type: 'string', enum: [...fields, 'explore','suggest','ready']}, question: typeString,
    options: {type: 'array', items: typeString}, reply: typeString,
  },
};

const wordsIn = value => fold(value).match(/[\p{L}\d]+/gu) || [];
const endings = /^(?:а|у|е|ы|и|о|ю|я|ой|ою|ей|ом|ем|ам|ям|ах|ях|ов|ев|ями|ами|ого|его|ому|ему|ую|юю|ый|ий|ая|яя|ое|ее|ые|ие|ых|их|ым|им)?$/u;
function sameWord(a,b) {
  if (a===b) return true;
  if (!/^[а-я]{4,}$/u.test(a) || !/^[а-я]{4,}$/u.test(b)) return false;
  let length=0;
  while (length < a.length && a[length] === b[length]) length++;
  return length>=4 && endings.test(a.slice(length)) && endings.test(b.slice(length));
}

const hiddenContact = /\[(?:телефон|почта|ключ|имя)\]/iu;
const linkOrAddress = /@|(?:[a-z][a-z\d+.-]*:\/\/|\b(?:www\.|mailto:|tel:))|(?:^|[\s("“«])(?:[\p{L}\d-]+\.)+[\p{L}]{2,}(?=$|[\s/?#.:;,)"”»!])/iu;
const contactOwner = /(?:ваш[а-я]*|сво[а-я]+|мо[яийею][а-я]*|наш[а-я]*|личн[а-я]*|контактн[а-я]*)/u;
const workIdentifier = /(?:договор[ауе]?|заказ[ауе]?|верси[ияю]|заявк[аиуе]|счет(?:а|у|е)?|акт(?:а|у|е)?|накладн(?:ая|ой|ую))(?![\p{L}\d])/u;
const phoneNumber = String.raw`номер(?:а|е|у|ом|ов|ам|ами|ах)?(?![\p{L}\d]| (?:(?:${contactOwner.source}|этого|текущего) )?${workIdentifier.source})`;
const phone = String.raw`(?:${phoneNumber} (?:${contactOwner.source} )?)?(?:мобильн[а-я]* )?телефон(?:а|у|е|ом|ы|ов|ами|ах)?`;
const mobile = String.raw`мобильн(?:ый|ого|ому|ым|ом)(?= *(?:для |в чат|[,.;!?]|$))`;
const emailAddress = String.raw`(?:(?:электронн[а-я]* )?(?:почт(?:а|у|ой|е|ы|ою)|email(?: адрес)?)|электронн[а-я]* адрес(?:а|е|у|ом)?|адрес(?:а|е|у|ом)? (?:${contactOwner.source} )?(?:электронн[а-я]* )?(?:почты|email))`;
const contactData = /(?:контактн[а-я]*|персональн[а-я]*) (?:данн[а-я]*|информаци[а-я]*)/u;
const contactTarget = String.raw`(?:${phoneNumber}|${phone}|${mobile}|${emailAddress}|${contactData.source}|контакт(?:ы|ами|ов|а|у|ом)?(?!-))`;
const contactRequest = /(?:подскаж(?:и|ите)|подсказать|остав(?:ь|ьте|ите|ить|лю|им)|укаж(?:и|ите|у|ем)|указать|уточни(?:те|ть|м)?|сообщ(?:и|ите|ить|у|им)|(?:на|в)пиш(?:и|ите|у|ем)|(?:на|в)писать|скаж(?:и|ите)|сказать|да(?:й(?:те)?|ть)|(?:при|вы|пере)(?:шл(?:и|ите|ю|ем)|слать)|(?:отправ|направ)(?:ь(?:те)?|лю|им|ить)|скин(?:ь|ьте|уть|у|ем)|продикт(?:уй(?:те)?|ую|уем|овать)|переда(?:й(?:те)?|ть|м|дим)|назов(?:и|ите|у|ем)|назвать|введ(?:ите|и|у)|ввести|подел(?:ись|итесь|иться|юсь|имся)|узнать|получ(?:у|им|ить)|как(?:ой|ая|ую|ие) у вас|можно)/u;
const contactNeed = /(?:нуж[енаоы]+|жду|ждем|понадоб(?:ится|ятся)|потребу(?:ется|ются)|хочу получить|нужно получить)/u;
const personalNameItem = /(?:имя|фамилию|отчество)(?: +(?:и|или)(?= )|(?= *,))/u;
const contactModifiers = String.raw`(?:[ ,]+(?:пожалуйста|мне|нам|вам|${contactOwner.source}|(?:рабоч|мобильн|актуальн|сотов|действующ|основн)[а-я]*|как(?:ой|ую)|сюда|здесь|ниже|прямо|сейчас|в (?:этом )?чат[е]?|в ответ(?:ном сообщении)?|${personalNameItem.source})){0,8}[ ,]+`;
const contactDestination = /(?:для (?:обратной )?связи|для (?:обратного )?звонка|в чат[е]?|сюда в чат)/u;
const contactAction = /(?:(?:пере|по)?звон[а-я]*|связаться|свяж[а-я]*|отправ[а-я]*|присл[а-я]*|высл[а-я]*|пересл[а-я]*|направ[а-я]*|напис[а-я]*|указать|оставить)/u;
const boundedPhrase = pattern => new RegExp(String.raw`(?<![\p{L}\d])(?:${pattern})(?![\p{L}\d])`,'u');
const mailDestination = /(?:на (?:электронную )?(?:почту|email)|по (?:электронной )?почте)/u;
const sendingMail = /(?:прислать|присл(?:ю|ем)|(?:отправ|направ)(?:ить|ь(?:те)?|лю|им)|выслать|вышл(?:и|ите|ю|ем)|скин(?:ь(?:те)?|уть|у|ем))/u;
const customer = /(?:клиент(?:а|ов)|покупател(?:я|ей)|заказчик(?:а|ов)|пациент(?:а|ов)|лид(?:а|ов)|гост(?:я|ей))/u;
const transferVerb = /(?:переда|отправ|перешл|пересл|перенес|перенос|сохран|запис|запиш|занес|занос)[а-я]*/u;
const workContactTransfer = new RegExp(String.raw`(?<![\p{L}\d])(${transferVerb.source})[ ,]+(?:(?:автоматически|сразу|затем|пожалуйста|при необходимости|в ответ(?:ном сообщении)?)[ ,]+){0,3}(?:${contactTarget}|номер мобильного телефона) (?:(?:этого|тестового|нового) )?${customer.source}(?![\p{L}\d])`,'gu');
const transferOrder = /^(?:переда(?:й(?:те)?|м|дим)|отправ(?:ь(?:те)?|лю|им)|перешл(?:и|ите|ю|ем)|(?:перенес|сохран|запиш|занес)(?:и|ите|у|ем))$/u;
const chatRecipient = /^[ ,]*(?:мне|нам|сюда|в (?:этот |наш )?чат|на (?:мою|нашу) (?:электронную )?(?:почту|email))(?![\p{L}\d])/u;
const workRecipient = /^[ ,]+(?:из |в |во |на |к |ко |через |[а-я]+(?:у|ю|ам|ям)(?![а-я]))/u;
const ownedContact = String.raw`${contactOwner.source} (?:рабоч[а-я]* )?${contactTarget}`;
const contactList = String.raw`${ownedContact}(?:(?: *, *(?:и +)?| +(?:и|или) +)(?:${ownedContact}|${contactTarget})){0,2}`;
const contactLabel = new RegExp(String.raw`(?:^|[.!?;,\n]) *${contactList}(?= *[.!?;\n]| *$)`,'u');
const callbackQualifiers = /(?:[ ,]+(?:можно|удобнее|лучше|сейчас|пожалуйста)){0,4}/u;
const contactPurpose = String.raw`(?:${contactDestination.source}|чтобы (?:(?:я|мы|вам|с вами|мог(?:ли|ла)?) +){0,4}(?:(?:пере|по)звонить|связаться)(?: (?:вам|с вами))?)`;
const personalContact = [
  boundedPhrase(String.raw`${contactRequest.source}${contactModifiers}${contactTarget}`),
  boundedPhrase(String.raw`личн[а-я]* ${contactTarget}|${contactTarget} ${contactDestination.source}|фио|парол[ьяь]`),
  boundedPhrase(String.raw`${contactNeed.source} (?:${ownedContact}|${contactTarget}[ ,]+${contactPurpose})`),
  boundedPhrase(String.raw`(?:на какой|по какому|какой) (?:${phoneNumber}|${phone})[^.!?\n]{0,55} ${contactAction.source}`),
  boundedPhrase(String.raw`(?:на )?как(?:ую|ой|ая) (?:у вас )?${emailAddress}(?:[^.!?\n]{0,45} ${contactAction.source}|(?= *(?:у вас *)?(?:[?!.]|$)))`),
  boundedPhrase(String.raw`куда[^.!?\n]{0,20} ${contactAction.source}[^.!?\n]{0,45} ${mailDestination.source}`),
  boundedPhrase(String.raw`куда${callbackQualifiers.source}[ ,]+(?:вам|нам|мне)${callbackQualifiers.source}[ ,]+(?:пере|по)звонить`),
  boundedPhrase(String.raw`${sendingMail.source} (?:мне|нам|вам)(?: [^.!?;\n]{1,45})? ${mailDestination.source}`),
  boundedPhrase(String.raw`как (?:(?:можно|лучше|удобнее|мне|нам|могу я|мы можем) )?(?:с вами (?:связаться|созвониться)|(?:связаться|созвониться) с вами)`),
];
const englishContact = /(?:email(?: address)?|(?:mobile|phone|contact) number|phone|contact (?:details|information)|personal information)(?! (?:line|system|server|workflow|logs|volume|statistics|messages)(?![\p{L}]))/u;
const englishNameItem = /your (?:(?:full|first and last|first|last) )?name(?: (?:and|or) +|, *(?:and +)?)/u;
const otherContact = [
  /(?:^|[.!?;,\n]) *your (?:(?:work|private|personal) )?(?:email(?: address)?|(?:mobile |phone )?number|phone)(?= *[.!?;,\n]| *$)/,
  /\b(?:personal|private|contact) (?:email(?: address)?|(?:mobile |phone )?number|phone)\b/,
  boundedPhrase(String.raw`(?:share|provide|enter|leave|give|tell|send|reply with|let (?:me|us) know)(?: (?:me|us|please|here|below|directly|in (?:the|your) reply)){0,4} +(?:${englishNameItem.source})?(?:(?:your|work|a|an) ){0,2}${englishContact.source}`),
  /\bwhat is your (?:email|phone|mobile|number)\b/,
  /\b(?:what|which) (?:email(?: address)?|phone number) (?:should|can|could) .{0,26}\b(?:send|call|reach|use)\b/,
  boundedPhrase(String.raw`(?:i (?:need|would like)|we (?:need|will need)|(?:may|can|could) (?:i|we) (?:have|get|receive|ask for)|(?:send|give|tell|share) (?:me|us)) (?:please )?(?:your|a|an) ${englishContact.source}`),
  /\b(?:donne(?:z)?[- ](?:moi|nous)|indiquez|laissez) (?:votre|ton) (?:email|courriel)\b|\b(?:dame|danos|indica|indique|deja) (?:tu|su) correo(?: electronico)?\b/,
  /\b(?:merci de|pouvez-vous) (?:nous |me )?(?:communiquer|transmettre|indiquer) (?:votre|ton) (?:(?:adresse )?email|courriel|(?:numero de )?telephone)\b/,
  /\b(?:indiquenos|indique|indicanos|indica|envienos|envie|diganos|diga) (?:su|tu) (?:telefono|(?:numero de )?movil|(?:direccion de )?correo(?: electronico)?|email)\b/,
  /\b(?:deine|ihre) (?:email[- ]adresse|telefonnummer|email (?:bitte )?(?:nennen|angeben|mitteilen|geben))\b/,
  /\b(?:votre|tu|su) (?:adresse (?:email|mail|electronique)|numero de telephone|correo electronico|numero de telefono)\b/,
  /\b(?:lautet|nennen|angeben|quel(?:le)? est|cual es).{0,24}(?:deine|ihre|votre|tu|su) (?:email|correo)/,
];
export function unsafeContact(text) {
  const phrase = fold(text);
  // A description of a handoff in the customer's workflow does not ask the reader for their details.
  const withoutWorkTransfer=phrase.replace(workContactTransfer,(part,verb,index)=>{
    const after=phrase.slice(index+part.length);
    if (chatRecipient.test(after) || (transferOrder.test(verb) && !workRecipient.test(after))) return part;
    return ' ';
  });
  return hiddenContact.test(text) || linkOrAddress.test(text) || contactLabel.test(withoutWorkTransfer) ||
    personalContact.some(pattern=>pattern.test(withoutWorkTransfer)) || otherContact.some(pattern=>pattern.test(phrase)) ||
    cleanMessage(text)!==text.normalize('NFKC').trim();
}

const nameKey = text => wordsIn(text).join(' ');
const legalForm = /(?<![\p{L}\d])(?:ооо|ао|ип|оао|зао|пао|llc|gmbh|sarl)(?![\p{L}\d])/iu;
const referral = /(?<![\p{L}\d])(?:(?:(?:рекоменду(?:ю|ем)|совету(?:ю|ем)) )?обрат(?:итесь|иться) (?:в|к)|(?:рекоменду(?:ю|ем)|совету(?:ю|ем))(?: вам)?(?: связаться с)?|(?:вам )?подойд[её]т|recommend|try working with|ich empfehle|je recommande|recomiendo)[ \t]+(?:компанию |подрядчика |исполнителя )?([«“„"]?[\p{L}\d-]+)/giu;
const ordinaryAdvice = /^(?:начать|обсудить|уточнить|сравнить|проверить|попросить|подготовить|посмотреть|выбрать|попробовать|показать|рассмотреть|использовать|взять|сделать|провести|запустить|сохранить|посчитать|задать|разобрать|обратиться|проверку|пробн[а-я]*|обычн[а-я]*|люб[а-я]*|один|одно|одна|такой|этот|с|к|для|из|по|ли|сначала|уже|компани[яиюей]+|исполнител[ьяюем]+|подрядчик[ауом]*|asking|speaking|starting|checking|comparing|using|testing|to|the|a|an|with|start|check|ask|testen|prufen|vergleichen|dem|die|das|zuerst|de|demander|verifier|comparer|consulter|comparar|probar|pedir|empezar|al|en)$/u;
const providerRole = /(?:компани[яиюей]+|подрядчик[а-я]*|исполнител(?:ь|я|ю|ем|е|и|ей|ям|ями|ях)|интегратор[а-я]*|агентств[а-я]*|студи[яиюей]+|фирм[а-я]*|company|provider|contractor|vendor|agency|studio|integrator|firma|unternehmen|prestataire|entreprise|proveedor|empresa)/u;
const namedProviderRole = new RegExp(String.raw`(?<![\p{L}\d])(${providerRole.source}) +([\p{L}][\p{L}\d'‐‑–-]+)`,'giu');
const providerRoleBeforeQuote = new RegExp(String.raw`(?<![\p{L}\d])${providerRole.source}$`,'u');
const brandLike = /^(?!(?:[а-я]*работ[а-я]*|робот[а-я]*|суббот[а-я]*|[а-я]*слаб[а-я]*)$)[\p{L}\d]+-?(?:(?:бот|софт|тех|лаб)(?:а|у|ом|е|ы|ов|ам|ами|ах)?|bots?|soft|tech|labs?)$/u;
const brandChoice = /(?<![\p{L}\d])(?:я бы выбрал[аи]?|лучше выбрать|i would (?:pick|choose)) +([\p{L}][\p{L}\d'‐‑–-]+)(?![\p{L}\d])/giu;
const providerObjectRole = /^(?:компанию|подрядчик[аоу]м?|исполнител[яе]м?|интегратор[аоу]м?|агентств[оу]|фирму|студию)$/u;
const objectModifier = /(?:их|его|ее|нам|вам|им|ему|ей|мне|себе|тебе|меня|нас|вас|мой|твой|так|сам[аио]?|(?:ваш|наш)(?:а|у|е|ей|и|его|ему|им|их|ими)?|сво(?:й|я|ю|е|ей|и|его|ему|им|их|ими)|эт(?:от|а|у|о|и|их|им|ими|ого|ому|ом)|[а-я]{3,}(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ую|юю|ым|им|ых|их|ыми|ими))/u;
const ordinaryModifier = new RegExp(`^${objectModifier.source}$`,'u');
const providerObjectFollower = new RegExp(String.raw`^(?:${objectModifier.source} +){0,3}(?:показать|сделать|провести|рассказать|продемонстрировать|представить|проверить|подтвердить|уточнить|подготовить|оценить|сроки|стоимость|условия|порядок|план|проект|демо)(?![\p{L}\d])`,'u');
const choosingProvider = /(?:я бы выбрал[аи]?|лучше выбрать|посмотр(?:ите|еть) на|выбер(?:ите|ем)|рассмотр(?:ите|еть|им))$/u;
const englishProviderRequest = /^(?:to )?(?:show|present|demonstrate|explain|provide|make|prepare)(?![\p{L}\d])/u;
const ordinaryEnglishRole = /^(?:employees?|representatives?|staff|team|colleagues?|support|first|about|before|[a-z]+ly)$/u;
const commonChoice = /^(?:перв[а-я]*|втор[а-я]*|од(?:ин|н[а-я]+)|дв[аеух]|процесс[а-я]*|этап[а-я]*|пример[а-я]*|вариант[а-я]*|вопрос[а-я]*|цепочк[а-я]*|пилот[а-я]*|способ[а-я]*|мессенджер[а-я]*|канал[а-я]*|формат[а-я]*|шаг[а-я]*|сценари[а-я]*|платформ[а-я]*|режим[а-я]*|подход[а-я]*|функци[а-я]*|провер[а-я]*|задач[а-я]*|заявк[а-я]*|филиал[а-я]*|групп[а-я]*|период[а-я]*|участ(?:ок|к[а-я]*)|пар(?:а|у|е|ой)|счет[а-я]*|небольш[а-я]*|сразу|сперва|потом|затем|отдельно|заодно|заранее|вместе|вручную|без|conservative|small|simple|quick)$/u;
const ordinaryChoice = word => ordinaryModifier.test(word) || commonChoice.test(word);
const commonProviderRole = /^(?:(?:администратор|менеджер|специалист|бухгалтер|поставщик|сотрудник|мастер|директор|врач|оператор)(?:а|у|е|ом|ами|ов|ы|и|ах)?|поддержк[аиуе]|поддержкой)$/u;
const claimSubject = /^[\s—–•*-]*[«"“]?([\p{L}][\p{L}\d'‐‑–-]+)[»"”]? +/u;
const claimAdverbs = /^(?:(?:уже|сейчас|давно|обычно|очень|вполне|довольно|успешно|эффективно|оперативно|быстро|легко и быстро|легко|сразу|уверенно|качественно|самостоятельно|точно|наверняка|возможно|вероятно|при необходимости|already|currently|often|successfully|effectively|quickly|easily|likely|probably|definitely) ){0,3}/u;
const claimModal = /^(?:мож(?:ет|ут)|смож(?:ет|ут)|мог(?: бы|ла бы|ли бы)|долж(?:ен|на|ны)|(?:will|would|should) be able to|is able to|can|could|will|would|may|should|kann|konnen|peut|puede) /u;
const supplierPredicate = /^(?:внедр(?:ит|ить|ят|яет|яют|ял[аио]?|ил[аио]?)|(?:автоматизир|специализир)(?:у(?:ет|ют)(?:ся)?|ова(?:ть|л[аио]?)(?:ся|сь)?)|разработа(?:ть|ет|ют|л[аио]?)|настро(?:ить|ит|ят)|подключ(?:ить|ит|ат)|готов[аы]? (?:выполнить|сделать|помочь|взяться|внедрить|настроить|подключить)|отлично справ(?:ится|ятся)|справ(?:ится|ятся) с|возьм(?:ется|утся) за|бер(?:ет|ут) на себя|закро(?:ет|ют) задач[а-я]*|вед(?:ет|ут) запис[а-яь]*|speciali[sz](?:e|es)|implement(?:s)?|develop(?:s)?|automate(?:s)?|is (?:a )?(?:good|great|suitable|the best) fit|spezialisiert sich|implementiert|[—–-] (?:(?:ваш|наш|лучш[а-я]*|хорош[а-я]*|отличн[а-я]*|оптимальн[а-я]*|подходящ[а-я]*|проверенн[а-я]*|надежн[а-я]*|best|good|great|suitable|trusted|a|the) )*(?:вариант|выбор|исполнитель|подрядчик|поставщик|компани[яию]|провайдер|option|choice|provider|vendor|company))(?![\p{L}])/u;
const generalPredicate = /^(?:предлага(?:ет|ют)|помож(?:ет|ут)|возьм[её](?:т|м)|подойд[её](?:т|м)|с?мож(?:ет|ем|ете)|(?:реша|сдела)(?:ет|ют)|предлож(?:ит|ат)|(?:занима|справля)(?:ет|ют)ся|(?:работа|уме|выполня|предоставля)(?:ет|ют)|offers|works with|(?:can|will) (?:help|handle|deliver|support|connect|set up)|(?:kann|wird) (?:helfen|anbieten)|bietet|peut aider|puede ayudar)(?![\p{L}])/iu;
const supplierFit = /^(?:(?:отлично|хорошо|прекрасно) )?(?:(?:подход(?:ит|ят) для|справля(?:ется|ются) (?:со?|в))|handles? (?:(?:incoming|customer) )?calls|works well for|passt (?:sehr )?gut zu|convient (?:tres )?bien a|es una buena opcion para)(?![\p{L}\d])/u;
const generalSubject = new Set((
  'компания подрядчик исполнитель интегратор агентство студия фирма команда решение помощник бот чат-бот чатбот ассистент агент модуль платформа сервис система инструмент программа сайт почта телефон журнал интерфейс документ обмен проверка подбор отчет фильтр связка сценарий формат ответ запуск логика запись онлайн-запись номер пример результат интеграция автоматизация настройка обработка задача данные проект этап демонстрация это он она оно вы мы ты я они все кто что как каждый '+
  'пилот внедрение поиск ошибка звонок письмо счет перенос повтор робот сбой заявка таблица файл салон магазин клиника склад база телефония поддержка офис отдел канал процесс список подборка клиентура окно расписание уведомление проверяющий образец бюджет тест заказ черновик задача заявки клиенты письма звонки файлы сотрудники доставка поставщик учет чат переписка отчетность '+
  'администратор бухгалтер кладовщик диспетчер менеджер сотрудник руководитель преподаватель закупщик оператор продавец клиент врач мастер директор ответственный ответственная коллега собственник логист кассир курьер юрист бухгалтерия аналитик специалист техник '+
  'company provider contractor vendor agency studio integrator team system service bot chatbot chat-bot assistant agent module platform solution workflow website tool example result software pilot search error call email invoice transfer duplicate robot outage request table file salon store shop clinic warehouse database telephony support office department schedule booking report channel process task project list shortlist test order trial it you we they i he she this that these those who what specialist administrator receptionist accountant storekeeper stockkeeper dispatcher manager employee staff supervisor head teacher instructor buyer purchaser operator seller salesperson customer client doctor technician owner director reviewer '+
  'уже сейчас раньше далее здесь там сначала обычно также просто часто иногда probably currently often already now then here there first also usually '+
  'wer was sie er es firma unternehmen losung system dienst werkzeug beispiel ergebnis anbieter administrator administratorin mitarbeiter mitarbeiterin sachbearbeiter buchhalter lagerist disponent manager leiter lehrkraft lehrer einkaufer bediener verkaufer kunde kundin arzt handwerker direktor verantwortliche verantwortlicher '+
  'il elle cela entreprise prestataire solution systeme exemple resultat administrateur administratrice receptionniste comptable magasinier repartiteur gestionnaire employe employee responsable enseignant enseignante acheteur operateur vendeur client cliente medecin technicien directeur directrice '+
  'quien esto empresa proveedor solucion sistema ejemplo resultado administrador administradora recepcionista contable almacenero despachador gerente empleado empleada responsable profesor profesora comprador operador vendedor cliente medico tecnico director directora'
).split(' '));
const workTerms = new Set(('ИИ ИТ AI KI IA IT I CRM ERP API PDF MVP Excel WhatsApp Telegram YCLIENTS Google Sheets Таблицы '+
  'Bitrix24 Битрикс24 МойСклад MoySklad amoCRM SQL CSV OCR ЭДО КП НДС АТС ГИС ЖКХ МФЦ RAG LLM MES ПЛК АСУ ТП '+
  'SCADA ГЛОНАСС GPS BIM LMS Wi-Fi ТЗ SLA SEO HR ИБ 1С Outlook Gmail SAP Android iOS SMTP ВКонтакте VK Ozon Wildberries ДМС ОМС').split(' ').map(fold));
const titledWords = /[\p{L}\d]+(?:[-‐‑–][\p{L}\d]+)*/gu;
const quotedText = /«([^»\n]+)»|“([^”\n]+)”|„([^“\n]+)“|"([^"\n]+)"|‘([^’\n]+)’|(?<![\p{L}\d])'([^'\n]+)'(?![\p{L}\d])/gu;
const shortName = /^[\p{L}\d]+(?:[-‐‑–'][\p{L}\d]+)*(?: [\p{L}\d]+(?:[-‐‑–'][\p{L}\d]+)*){0,2}$/u;
const speechOpener = /^(?:покаж(?:и|ите)|проверь(?:те)?|подготовьте|сравните|уточните|расскажите|попросите|спросите|попробуйте|возьмите|выберите|используйте|начните|давайте|как|что|кто|сколько|где|когда|можно|да|нет|пока|show|check|prepare|compare|ask|use|how|what|where|when|please|prufen|fragen|zeigen|verifier|demandez|comment|como|muestre|compruebe)$/u;
const vendorBeforeQuote = /(?:начните с|(?:попросите|спросите|уточните)(?: у)?|обсуд(?:ите|ить|им)(?: [^.!?;:\n]{1,60})? с|предлож(?:ить|ите|у)|пригласите|свяжитесь с|обратитесь (?:в|к)|выберите|рассмотрите|попробуйте|подойдет|рекомендую|советую|я бы выбрал[аи]?|для|поставщик[ау]?|подрядчик[ау]?|исполнител[ьяю]|компани[яиюей]+|start with|begin with|i would (?:pick|choose)|ask|contact|try|company|provider|vendor|for|entreprise|proveedor|unternehmen)$/u;
const recommendationLabel = /(?:^| )(?:(?:вариант|исполнитель|компания|подрядчик|option|choice|provider)(?: для [а-я ]+)?|рекомендаци[яию]|рекоменду(?:ю|ем)|попробуйте|подойдет|recommendation|recommended|try)$/u;
const dataLabel = /(?:^| )(?:статус[а-я]*|надпись|пометк[а-я]*|значени[а-я]*|поле|полем|колонк[а-я]*|столб[а-я]*|метк[а-я]*|раздел[а-я]*|вкладк[а-я]*|направлени[а-я]*|сценари[а-я]*|экран[а-я]*|status|label|field|column|value|section|scenario|tab|screen)$/u;
const adjectiveCases = /^(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ую|юю|ым|им|ых|их|ыми|ими|ом|ем|ей|ою|ею)$/u;
function companyWordMatches(word,canonical,compound) {
  if (sameWord(word,canonical)) return true;
  const stem=canonical.match(/^([а-я]{3,})(?:ый|ий|ая|яя|ое|ее|ые|ие)$/u)?.[1];
  if (stem && word.startsWith(stem) && adjectiveCases.test(word.slice(stem.length))) return true;
  return compound && /^[а-я]{2,3}$/u.test(canonical) && word.startsWith(canonical) &&
    endings.test(word.slice(canonical.length));
}
function maskNames(text,names,allowed) {
  if (!names.length) return text;
  const tokens=[...text.matchAll(/[\p{L}\d]+/gu)];
  const words=tokens.map(token=>fold(token[0]));
  const masked=text.split('');
  for (const title of names) {
    const name=wordsIn(title);
    if (!name.length) continue;
    for (let i=0;i+name.length<=words.length;i++) {
      if (!name.every((canonical,j)=>companyWordMatches(words[i+j],canonical,name.length>1))) continue;
      if (allowed && !allowed.has(name.join(' '))) return null;
      const last=tokens[i+name.length-1];
      masked.fill(' ',tokens[i].index,last.index+last[0].length);
      masked[tokens[i].index]='~';
      i+=name.length-1;
    }
  }
  return masked.join('');
}
export const withoutSystemDigits = (text,products=[]) => maskNames(text,products).replace(
  /(?<![\p{L}\d])(?:(?:bitrix|битрикс)\s?24|1[сc])(?![\p{L}\d])/giu,' ');
function isWorkTerm(value) {
  const term=fold(value);
  return workTerms.has(term) || [...term.matchAll(/[\p{L}\d]+/gu)].every(([word])=>workTerms.has(word));
}
function nameCandidate(value) {
  if (!shortName.test(value) || isWorkTerm(value)) return false;
  const first=wordsIn(value)[0];
  return !ordinaryAdvice.test(first) && !speechOpener.test(first);
}
function canNameProvider(value) {
  const word=fold(value).replace(/[‐‑–]/g,'-');
  return !generalSubject.has(word) && !commonProviderRole.test(word) && !ordinaryAdvice.test(word) &&
    !speechOpener.test(word) && !isWorkTerm(value);
}
export function unverifiedCompany(text, allowedNames = [], language = 'ru', products = [], brandedProducts = []) {
  if (legalForm.test(text)) return true;
  const companyMasked=maskNames(text,[...profiles.map(c=>c.name),...brandedProducts],new Set(allowedNames.map(nameKey)));
  if (companyMasked===null) return true;
  const remainder=maskNames(companyMasked,products);
  for (const [,name] of remainder.matchAll(referral)) {
    const word=fold(name);
    if (canNameProvider(name) && !ordinaryChoice(word) &&
        !/^[а-я]{2,}(?:ть|ти|чь|ться|тись)$/u.test(word)) return true;
  }
  for (const match of remainder.matchAll(namedProviderRole)) {
    const [phrase,role,name]=match;
    if (!canNameProvider(name)) continue;
    const word=fold(name), roleWord=fold(role);
    if (ordinaryChoice(word)) continue;
    if (brandLike.test(word) || (language!=='de' && /^\p{Lu}/u.test(name))) return true;
    // A lowercase name can also fill the slot between the supplier's role and the requested work.
    const end=match.index+phrase.length;
    const after=fold(remainder.slice(end,end+72));
    const before=fold(remainder.slice(Math.max(0,match.index-72),match.index));
    if (/^[а-я]+$/u.test(roleWord) && !/^[а-я]+(?:о|е|ть|ти|чь|ться|тись)$/u.test(word)) {
      if (providerObjectRole.test(roleWord) && (choosingProvider.test(before) || providerObjectFollower.test(after))) return true;
      if (supplierPredicate.test(after) || supplierFit.test(after) || generalPredicate.test(after)) return true;
    }
    if (language==='en' && /^(?:company|agency|vendor|provider|contractor)$/u.test(roleWord) &&
        /\b(?:ask|tell|request)\s*(?:the)?$/u.test(before) &&
        englishProviderRequest.test(after) && !ordinaryEnglishRole.test(word)) return true;
  }
  for (const [,name] of remainder.matchAll(brandChoice)) {
    const word=fold(name);
    if (!canNameProvider(name) || ordinaryChoice(word)) continue;
    if (brandLike.test(word) || (language!=='de' && /^\p{Lu}/u.test(name)) ||
        (language==='ru' && /^[а-я]+$/u.test(word))) return true;
  }
  const withoutLabels=remainder.split('');
  for (const quote of remainder.matchAll(quotedText)) {
    const value=quote.slice(1).find(Boolean)?.trim();
    const before=fold(remainder.slice(0,quote.index).split(/[.!?;\n]/u).at(-1));
    if (dataLabel.test(before)) {
      withoutLabels.fill(' ',quote.index,quote.index+quote[0].length);
      continue;
    }
    if (!value || !nameCandidate(value)) continue;
    const after=remainder.slice(quote.index+quote[0].length).split(/[.!?;\n]/u)[0].trim();
    const label=before.endsWith(':') && recommendationLabel.test(before.slice(0,-1).trim());
    if (vendorBeforeQuote.test(before) || providerRoleBeforeQuote.test(before) ||
        label || (!before && !after) || /^\p{Lu}/u.test(value)) return true;
  }
  const plain=withoutLabels.join('');
  for (const [,label,value] of plain.matchAll(/(?:^|[.!?;:\n])([^.!?;:\n]*):[ \t]*([\p{L}][^.!?;,\n:]{0,65})/gu)) {
    if (dataLabel.test(fold(label))) continue;
    const parts=value.trim().split(/\s+/u);
    if (!recommendationLabel.test(fold(label)) && (parts.length!==1 || !/^\p{Lu}/u.test(value))) continue;
    const candidate=parts[0];
    if (nameCandidate(candidate) && !generalSubject.has(fold(candidate))) return true;
  }
  for (const [,boundary,clause] of plain.matchAll(/(?:^|([.!?,;:\n]))([^.!?,;:\n]+)/gu)) {
    const claim=clause.match(claimSubject);
    if (!claim || !canNameProvider(claim[1])) continue;
    const predicate=fold(clause.slice(claim[0].length)).replace(claimAdverbs,'');
    const mainVerb=predicate.replace(claimModal,'').replace(claimAdverbs,'');
    if (supplierPredicate.test(mainVerb) || supplierFit.test(mainVerb)) return true;
    // A common verb after a comma or a lowercase subject is not a supplier claim.
    if (boundary!==',' && /^\p{Lu}/u.test(claim[1]) && generalPredicate.test(predicate)) return true;
  }
  return plain.split(/[.!?:\n«»“”"„]+/u).some(sentence=>{
    const words=[...sentence.matchAll(titledWords)];
    return words.some(([word],index)=>{
      if (!/\p{Lu}/u.test(word) || generalSubject.has(fold(word)) || isWorkTerm(word)) return false;
      if (word.split(/[-‐‑–]/u).some(part=>/\p{Lu}.*\p{Lu}/u.test(part))) return true;
      return language!=='de' && index>0;
    });
  });
}
const rubleScale = /(?:тысяч[а-я]*|миллион[а-я]*|миллиард[а-я]*|сотен|сотн[яийею])/u;
const halfRubleScale = /пол[- ]?(?:тысяч[а-я]*|миллион[а-я]*|миллиард[а-я]*)/u;
const shortScale = /(?:тыс|млн|млрд)/u;
const ruNumberWord = /(?:ноль|один|одн[а-я]*|дв[аеух]|тр[ие]х?|(?:четыр|пят|шест|сем|восем|девят|десят|одиннадц|двенадц|двадц|тридц|сорок|полтор)[а-я]*|ст[оа]|двести|триста|четыреста|[а-я]+сот)/u;
const enNumberWord = /(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)/u;
const deBasicNumber = /(?:null|ein(?:s|e|en)?|zwei|zwo|drei|vier|funf|sechs?|sieben|sieb|acht|neun|zehn|elf|zwolf|dreizehn|vierzehn|funfzehn|sechzehn|siebzehn|achtzehn|neunzehn|zwanzig|dreissig|vierzig|funfzig|sechzig|siebzig|achtzig|neunzig)/u;
const deNumberWord = String.raw`(?:(?:${deBasicNumber.source})?(?:hundert|tausend)){1,2}(?:${deBasicNumber.source}(?:und${deBasicNumber.source})?)?|${deBasicNumber.source}(?:und${deBasicNumber.source})?|million(?:en)?|milliard(?:e|en)`;
const frNumberWord = /(?:zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|septante|huitante|nonante|cents?|mille|millions?|milliards?)/u;
const esNumberWord = /(?:cero|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci[a-z]*|veinte|veinti[a-z]*|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|(?:dos|tres|cuatro|seis|sete|ocho|nove)?cient[oa]s?|quinient[oa]s?|mil|millon(?:es)?)/u;
const verbalAmount = [ruNumberWord.source,rubleScale.source,halfRubleScale.source,
  enNumberWord.source,deNumberWord,frNumberWord.source,esNumberWord.source].join('|');
const withoutCount = String.raw`(?!${countAfterNumber})`;
const digits = String.raw`(?<![\p{L}\d.,])${numericAtom}(?![ ,./]?\d)`;
const amountDigits = String.raw`${digits}(?: ?[kк])?(?![\p{L}\d])${withoutCount}`;
const numberWord = String.raw`(?<![\p{L}\d])(?:${verbalAmount})(?![\p{L}\d])`;
const numberJoin = /[- ](?:(?:and|et|y) )?/u;
const ruHundreds = /(?:ст[оа]|двести|двухсот|триста|трехсот|четыреста|четырехсот|(?:пят[ьи]|шест[ьи]|сем[ьи]|восем[ьи]|девят[ьи])сот)/u;
const magnitude = String.raw`(?<![\p{L}\d])(?:${rubleScale.source}|${halfRubleScale.source}|${ruHundreds.source}|hundreds?|thousands?|millions?|billions?|(?:(?:${deBasicNumber.source})?(?:hundert|tausend)){1,2}|millionen|milliarden|cents?|mille|milliards?|cien|(?:dos|tres|cuatro|seis|sete|ocho|nove)?cient[oa]s?|quinient[oa]s?|mil|millon(?:es)?)(?![\p{L}\d])`;
// In words, require a magnitude or an explicit currency. Articles and small counts alone are ambiguous.
const amountWords = String.raw`(?:${numberWord}${numberJoin.source}){0,6}${magnitude}(?:${numberJoin.source}${numberWord}){0,6}(?!${numberJoin.source}${numberWord})${withoutCount}`;
const quotedAmount = String.raw`(?:${amountDigits}|${amountWords})`;
const costCue = /(?:стоимост[ьиью]|цен(?:а|ы|е|у|ой)|оценк[аиуе]|смет[а-я]*|тариф[а-я]*|оплат[а-я]*|бюджет[а-я]*|прайс[а-я]*|обойд(?:ется|утся)|(?:минимальный|средний) чек|за работу|prices?|costs?|fees?|pricing|budget|preis|kostet|budgetrahmen|prix|tarif|cout|coute|precio|tarifa|cuesta|coste|presupuesto)/u;
const pricedService = /(?:пилот|запуск|внедрение|подключение|pilot|(?:full )?launch|setup)/u;
const approximation = /(?:примерно|около|порядка|всего|от|до|чуть больше|не меньше|в районе) /u;
const prices = [
  /[₽€£$¥]|\b(?:rub|usd|eur|gbp)[ \t]*\d/u,
  new RegExp(String.raw`\d[ \t]*(?:[kк][ \t]*)?(?:%|${currencyWord.source}(?![\p{L}\d]))`,'u'),
  boundedPhrase(String.raw`${numberWord}[ \t]+${currencyWord.source}`),
  boundedPhrase(String.raw`(?:${ruNumberWord.source}[ \t]+|\d+[ \t]*)(?:${rubleScale.source}${withoutCount}|${shortScale.source}(?!\.?${countAfterNumber}))`),
  boundedPhrase(halfRubleScale.source+withoutCount),
  boundedPhrase(String.raw`${groupedInteger.source}(?:[.,]\d+)?(?![ ,./]?\d)${withoutCount}`),
  boundedPhrase(String.raw`${digits}[kк]${withoutCount}`),
  boundedPhrase(String.raw`${costCue.source}(?![\p{L}\d])[^.!?;\n]{0,34}?${quotedAmount}`),
  boundedPhrase(String.raw`(?:за|стои(?:т|ть)|просят|берут)[ :–—-]+(?:${approximation.source}){0,3}${quotedAmount}`),
  boundedPhrase(String.raw`${pricedService.source}(?: под ключ)?(?: *[:–—-] *| +(?:starts? (?:from|at)|from|начинается (?:с|от)) +)(?:${approximation.source}){0,3}${quotedAmount}`),
  boundedPhrase(String.raw`${amountDigits} +за +(?:запуск|подключение|внедрение|работу|настройку)(?![\p{L}\d])`),
  boundedPhrase(String.raw`бесплатн[а-я]*|free of charge`),
];
export const containsPrice = text => {
  const phrase=fold(text);
  return prices.some(pattern=>pattern.test(phrase));
};
const blocked = (text,language) => /[\r\n]|как (?:к вам обращаться|вас зовут)|назовите (?:ваше )?имя/iu.test(text) || unsafeContact(text) ||
  containsPrice(text) || unverifiedCompany(text,[],language);
const shortAnswers = new Set((
  'да нет позже пропустить вручную автоматически онлайн офлайн есть готово уточним другое розница торговля услуги производство логистика медицина образование строительство финансы продажи фитнес госуслуги ремонт кафе кофейня парикмахерская стоматология автосервис ресторан отель один несколько мессенджеры ежедневно круглосуточно '+
  'yes no later skip manual manually automatically online offline ready other retail services industry manufacturing logistics healthcare education construction finance sales support repair cafe restaurant hotel one several phone telephone calls booking messaging '+
  'ja nein spater uberspringen manuell automatisch bereit andere einzelhandel handel dienstleistungen dienstleistung industrie produktion fertigung logistik gesundheit bildung bau finanzen vertrieb support lager telefon anrufe postfach termine '+
  'oui non passer manuel manuellement automatiquement autre service services commerce industrie production logistique sante education formation construction finance ventes assistance atelier boutique telephone appels courriel messagerie rendez-vous '+
  'si no luego omitir manual manualmente automaticamente otro otra comercio servicios industria produccion logistica salud educacion formacion construccion finanzas ventas soporte tienda telefono llamadas correo mensajeria citas'
).split(' '));
function isShortAnswer(text) {
  const solo=text.match(/^[«"“']?([\p{L}][\p{L}\d'‐‑–-]*)[»"”']?[.!?]?$/u)?.[1];
  if (!solo) return true;
  const word=fold(solo).replace(/[‐‑–]/g,'-');
  return shortAnswers.has(word) || generalSubject.has(word) || isWorkTerm(solo);
}
const supportiveStart = /^(?:я (?:понял[аи]?|понимаю|вижу|могу помочь|помогу)|понимаю|понял[аи]?|понятно|хорошо|похоже|здорово|верно|спасибо|давайте|можно|это|с этим|вы (?:хотите|ищете|описали)|вам важно|i (?:understand|see|can help)|it sounds|let.s|we can|you (?:want|need)|that|thanks|got it|ich (?:verstehe|sehe|kann)|verstanden|das|wir konnen|sie (?:mochten|wollen)|gern|danke|je (?:comprends|vois|peux)|vous (?:voulez|souhaitez)|d.accord|on peut|nous pouvons|merci|bien sur|entiendo|por lo que|usted (?:quiere|necesita)|podemos|vamos|gracias|claro|de acuerdo)(?:$|[^\p{L}])/u;
function safeReply(value,language,conversation=false) {
  if (typeof value !== 'string') return '';
  const reply = value.trim();
  if (reply.length < 8 || reply.length > (conversation?560:230) || /[\d<>]/u.test(withoutSystemDigits(reply)) ||
      blocked(reply,language) ||
      /гарантиру[юе]|решит вашу задачу|сделает за вас/iu.test(reply)) return '';
  if (language==='ru' && /[а-я]/iu.test(reply) && [...reply.matchAll(titledWords)]
    .some(([word])=>/[a-z]{2,}/i.test(word) && !isWorkTerm(word))) return '';
  const sentences = reply.split(/[.!?]+\s*/u).filter(s=>/\p{L}/u.test(s));
  if(conversation){
    if(sentences.length>5 || /[?¿]|не могу (?:помочь|ответить)|нет (?:данных|информации)|заполните (?:бриф|анкету)|как (?:вас зовут|к вам обращаться)|ваше имя/iu.test(reply))return '';
  }else if (sentences.length>2 || !supportiveStart.test(fold(sentences[0]))) return '';
  return reply;
}

const skillNames = ['brief-interview','service-routing','acrkk-match','pilot-brief'];
export function yandexSettings(env) {
  if (env.AI_OFFLINE === '1') return {skills:[]};
  let skills = [];
  if (env.YANDEX_SKILLS) {
    try {
      const refs = JSON.parse(env.YANDEX_SKILLS);
      skills = skillNames.map(name => {
        const {id, version} = refs[name];
        if (!/^skill_[a-z0-9_-]+$/i.test(id) || !/^[1-9]\d*$/.test(version)) throw Error('skill');
        return {type:'skill_reference', skill_id:id, version:String(version)};
      });
    } catch { console.warn('Проверьте версии навыков. Для плана проверки будет использована модель без инструментов.'); }
  }
  return {key: env.YANDEX_API_KEY?.trim(), folder: env.YANDEX_FOLDER_ID?.trim(),
    model: env.YANDEX_MODEL?.trim() || 'deepseek-v4.1-flash', promptId: env.YANDEX_PROMPT_ID?.trim(), skills,
    pilotSkillId: skills[skillNames.indexOf('pilot-brief')]?.skill_id};
}
function wordOwners(text, words, checkHistory=false) {
  const owners = Array(words.length).fill(null);
  let cursor=0;
  for (const {clause,role} of requestScope(text).clauses) {
    const part=wordsIn(clause);
    if (!part.length) continue;
    const start=words.findIndex((_,i)=>i>=cursor && part.every((word,j)=>word===words[i+j]));
    if (start<0) continue;
    cursor=start+part.length;
    const active=role==='active' && (!checkHistory || !describesPastWork(clause));
    owners.fill({clause,role,active},start,cursor);
  }
  return owners;
}
const prefixNumberMark = /[<>=≤≥~≈±+\-−–—\p{Sc}]/u;
const numberSpans = new RegExp(String.raw`(?<![\p{L}\d])${numericRange}(?!\d)`,'gu');
function numberPrefix(text,index) {
  let end=index;
  while (end>0 && /[ \t]/u.test(text[end-1])) end--;
  let start=end;
  while (start>0 && prefixNumberMark.test(text[start-1])) start--;
  const marks=text.slice(start,end);
  if (marks!=='-' && marks!=='–' && marks!=='—') return marks;
  let left=start;
  while (left>0 && /[ \t]/u.test(text[left-1])) left--;
  if (left>0 && /\d/u.test(text[left-1])) return 'range';
  return marks==='-' && !(left<start && end<index) ? marks : '';
}
export function validateExtraction(output, message, language = detectLanguage(message), conversation=false) {
  if (!output?.facts || !fields.every(k => typeof output.facts[k] === 'string') ||
      !Array.isArray(output.needs) || !Array.isArray(output.options) || ![...fields,'explore','suggest','ready'].includes(output.field)) {
    throw new Error('schema');
  }
  const source = fold(message);
  const messageTokens = [...source.matchAll(/[\p{L}\d]+/gu)];
  const amounts=[...source.matchAll(numberSpans)].map(({0:value,index})=>[index,index+value.replace(/\.$/u,'').length]);
  const sourceOwners = wordOwners(source,messageTokens.map(([word])=>word),true);
  const isQuote = (value, inflect = false, allowRefusal = false, topic) => {
    if (typeof value !== 'string' || value.length > 900 || hiddenContact.test(value) || cleanMessage(value.trim())!==value.trim()) return false;
    const quote = fold(value);
    const tokens = [...quote.matchAll(/[\p{L}\d]+/gu)];
    if (!tokens.length) return false;
    const quoteOwners = wordOwners(quote,tokens.map(([word])=>word));
    const preservesRefusal = quoteOwners.some(owner=>owner?.role==='refusal');
    if (preservesRefusal && !allowRefusal) return false;
    // Keep numbers and their punctuation in literal quotes and explicitly refused facts.
    if ((!inflect || preservesRefusal) && !normalize(message).includes(normalize(value.trim()))) return false;
    const separator = (text,left,right) => text.slice(left.index+left[0].length,right.index);
    const numberSuffix = (text,token) => {
      const after=text.slice(token.index+token[0].length);
      if (/^[ \t]*[-–—][ \t]*\d/u.test(after)) return 'range';
      return after.match(/^[ \t]*([\p{S}%‰‱/]+)/u)?.[1] || '';
    };
    return messageTokens.some((first,i) => {
      if (i+tokens.length>messageTokens.length) return false;
      const last=messageTokens[i+tokens.length-1];
      const start=first.index, end=last.index+last[0].length;
      if (amounts.some(([left,right])=>(left<start && start<right) || (left<end && end<right))) return false;
      const previous=messageTokens[i-1];
      if (previous && /^(?:не|без|кроме|not|no|without|ohne|sans|sin)$/u.test(previous[0]) &&
          !/[.!?;,\n]/u.test(separator(source,previous,first))) return false;
      const exactWords=tokens.every((token,j)=>{
        const [word]=token;
        const origin=messageTokens[i+j];
        const owner=sourceOwners[i+j];
        if (!allowRefusal && owner && !owner.active) return false;
        if ((owner?.role==='refusal')!==(quoteOwners[j]?.role==='refusal')) return false;
        if (inflect && !preservesRefusal ? !sameWord(word,origin[0]) : word!==origin[0]) return false;
        if (/^\d/u.test(word) && numberPrefix(quote,token.index)!==numberPrefix(source,origin.index)) return false;
        if (/\d$/u.test(word) && numberSuffix(quote,token)!==numberSuffix(source,origin)) return false;
        if (j===0 || !/\d$/u.test(tokens[j-1][0]) || !/^\d/u.test(word)) return true;
        return separator(quote,tokens[j-1],token)===separator(source,messageTokens[i+j-1],origin);
      });
      if (!exactWords || !topic) return exactWords;
      const final=tokens.at(-1), quoteEnd=final.index+final[0].length;
      if (source.slice(start,end)!==quote.slice(tokens[0].index,quoteEnd)) return false;
      const origins=[...new Set(sourceOwners.slice(i,i+tokens.length).filter(Boolean).map(owner=>owner.clause))];
      return origins.length>0 && supportsQuotedTopic(topic,value,message,origins);
    });
  };
  const facts = Object.fromEntries(fields.filter(k => isQuote(output.facts[k], !['budget','timing'].includes(k),true))
    .map(k => [k, output.facts[k].trim().slice(0, 900)]));
  const needs = output.needs.filter(t => t && topicIds.includes(t.id) && isQuote(t.quote,false,false,t.id)).map(t => t.id);
  const focus=investigationFocus.includes(output.focus) && isQuote(output.focusQuote) && wordsIn(output.focusQuote).length>=2 ? output.focus : null;
  // An unfamiliar phrasing is useful even if no local operation matches it.
  // Its literal, active quote permits a clarification, never a provider claim.
  const proposed = !needs.length && output.needs.find(t=>t &&
    (topicIds.includes(t.id) || Object.hasOwn(caseNames,t.id)) &&
    typeof t.quote==='string' && wordsIn(t.quote).length>=3 && isQuote(t.quote));
  const validQuestion = typeof output.question === 'string' && /^[^?\n]{4,210}\?$/u.test(output.question)
    && !blocked(output.question.trim(),language);
  const options = [], seen = new Set();
  for (const item of output.options) {
    if (typeof item !== 'string') continue;
    const option = item.trim(), key = fold(option).replace(/[.!?]+$/u,'');
    if (!key || seen.has(key) || option.length >= 72 || blocked(option,language) || !isShortAnswer(option)) continue;
    seen.add(key);
    options.push(option);
    if (options.length===3) break;
  }
  const research=conversation&&language==='ru'&&readResearch(output.research,message,isQuote,s=>blocked(s,'ru'));
  return recordVerifiedTopics({facts, needs:[...new Set(needs)], field: output.field,
    ...(research?{research}:{}),
    ...(focus?{focus}:{}),
    ...(proposed ? {hypothesis:{id:proposed.id,quote:proposed.quote.trim()}} : {}),
    question: validQuestion ? output.question : '', options, reply:safeReply(output.reply,language,
      conversation || ['explore','suggest'].includes(output.field))},message);
}

export async function generate(settings, params, fetcher = fetch, timeoutMs = params.tools ? 45000 : 17000) {
  const agent = params.prompt ? {} : {
    model:'gpt://' + settings.folder + '/' + settings.model, temperature:0.3,
    ...(settings.model === 'deepseek-v4.1-flash' ? {reasoning:{effort: params.tools ? 'low' : 'none'}} : {}),
  };
  const options = {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    headers: {'Content-Type': 'application/json', Authorization: 'Api-Key ' + settings.key,
      'OpenAI-Project': settings.folder, 'x-data-logging-enabled': 'false'},
    body: JSON.stringify({...agent,...params,store:false}),
  };
  const send = () => fetcher('https://ai.api.cloud.yandex.net/v1/responses', options);
  let response;
  try { response = await send(); } catch (error) {
    // Retry only when a connection was never established. Other failures may be billed.
    if (error.cause?.code !== 'UND_ERR_CONNECT_TIMEOUT' || options.signal.aborted) throw error;
    response = await send();
  }
  if (!response.ok) throw new Error('http_' + response.status);
  const data = await response.json();
  if (data.status !== 'completed') throw new Error('incomplete');
  const last = data.output?.findLast(part => part.type === 'message' && part.role !== 'user');
  const answer = last?.content?.filter(part => part.type === 'output_text').map(part => part.text).join('').trim();
  if (!answer) throw new Error('empty');
  return answer;
}

export async function understand(settings, state, message, fetcher = fetch) {
  const notes=state.dossier;
  const gathering=state.guided && state.language==='ru' && !!notes;
  if(gathering&&!settings.promptId){
    // Domain templates and catalogue questions must not preselect the next
    // question. The only history here belongs to the current task.
    const directions=Object.fromEntries(topics.map(t=>[t.id,t.label]));
    const history=dialogueContext(state);
    const input=JSON.stringify({directions,language:'ru',conversation:'guided',
      recentMessages:history.recentMessages,historyOmitted:history.historyOmitted,
      excludedSystems:history.excludedSystems,excludedDirections:history.excludedDirections,
      research:{confirmed:notes.facts,waitingFor:notes.pending,skipped:notes.skipped,
        asked:Object.keys(notes.asked||{}),unresolved:notes.analyst?.open||[],
        scope:notes.analyst?.scope,questionsAsked:notes.analyst?.turns||0},
      offeredAnswers:history.offeredAnswers,pendingQuestion:history.pendingQuestion,
      message:cleanMessage(message)});
    const answer=await generate(settings,{
      instructions:[analystInstructions,settings.extraInstructions].filter(Boolean).join('\n\n'),
      input,max_output_tokens:1250,
      text:{format:{type:'json_schema',name:'interview_turn',strict:true,schema:analystSchema(topicIds)}}},fetcher);
    const data=JSON.parse(answer);
    // Also accept replies from installations still returning the previous
    // extraction contract. They cannot skip evidence validation.
    return validateExtraction(data?.facts?data:asExtraction(data,fields),message,'ru',true);
  }
  const refining=state.field==='refine';
  const {services,diagnostic}=semanticContext(refining ? {problem:message} : state.brief,undefined,{
    context:refining ? '' : message,refused:refining ? [] : state.refusedSystems,
    refusedTopics:refining ? [] : state.refusedTopics,
  });
  const semanticHints=services.slice(0,3).map(doc=>({service:doc.name,topics:doc.topicIds,questions:doc.questions}));
  const scenario=discover(message);
  const input = JSON.stringify({...dialogueContext(state), semanticHints,
    ...(gathering?{research:{subject:notes.kind,confirmed:notes.facts,waitingFor:notes.pending,
      alreadyAsked:Object.keys(notes.asked),skipped:notes.skipped}}:{}),
    clarifyingQuestion:diagnostic?.question || scenario?.question,
    directions: Object.fromEntries(topics.map(t => [t.id, t.label])), researchScenarios:caseNames,
    message:cleanMessage(message)});
  const options = settings.promptId ? {prompt:{id:settings.promptId}} :
    {instructions:[instructions,settings.extraInstructions].filter(Boolean).join('\n\n')};
  const investigating=state.inquiry || moneyProblem(message);
  const format=gathering?{...schema,required:[...schema.required,'research'],properties:{...schema.properties,research:researchSchema}}:
    investigating?{...schema,required:[...schema.required,'focus','focusQuote'],properties:{...schema.properties,
    focus:{type:'string',enum:['open',...investigationFocus]},focusQuote:typeString}}:schema;
  const answer = await generate(settings,{...options,input,max_output_tokens:gathering?1850:1200,
    text:{format:{type:'json_schema',name:'interview_turn',strict:true,schema:format}}},fetcher);
  const decoded=JSON.parse(answer);
  const extraction=validateExtraction(decoded, message, state.language || 'ru',state.guided);
  if(gathering&&extraction.research){
    const source=[...Object.values(notes.facts),...extraction.research.evidence.map(e=>e.quote),extraction.facts.problem].filter(Boolean).join(' ');
    extraction.research.plan=readPlan(decoded.research.proposal,source,s=>blocked(s,'ru'));
  }
  return extraction;
}
