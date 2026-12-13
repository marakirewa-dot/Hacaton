import { readFileSync } from 'node:fs';
import { brands } from './brands.mjs';
import {networkFault,ticketFlow,slotBooking} from './task-context.mjs';
import {documents} from './knowledge.mjs';
import {scenarioTopics, refusedCases} from './discovery.mjs';
import {serviceSearch,serviceSource,serviceExplanation,declinedServices} from './semantic.mjs';
import {fold, intlIntent, diagnose, diagnoseRequest, declinedMailTasks, clausesOf, originalClauseGroupsOf, splitRefusedTools, isRefusal, contextOnly, coordinatedParts, presentContext, focusesRequest, isToolContrast, positiveText, positiveSentences, positiveClauseGroups, requestScope, withoutDocumentDelivery, withoutPrivatePlaceholders, botWord, inboundCall, outboundCall, bothCalls, industrialSite} from './language.mjs';

export {positiveText};

const directory = JSON.parse(readFileSync(new URL('../data/contractors.json', import.meta.url), 'utf8'));
export const profiles = directory.companies;
export const members = directory.companies.filter(company =>
  ['landing_member', 'directory_member'].includes(company.listing_category));
export const serviceDocuments = () => documents.filter(doc=>members.some(c=>c.id===doc.companyId));
export const catalogInfo = {
  memberCount: members.length, profileCount: directory.companies.length,
  asOf: directory.as_of, url: directory.scope.members_url, name: directory.association,
};

// Keep the verified source data immutable on disk. Administrator edits live in SQLite.
export function publishProfile(profile) {
  for (const list of [profiles, members]) {
    const index = list.findIndex(c => c.id === profile.id);
    if (index >= 0) list[index] = profile;
    else if (list === profiles || ['landing_member', 'directory_member'].includes(profile.listing_category)) list.push(profile);
  }
  catalogInfo.memberCount = members.length;
  catalogInfo.profileCount = profiles.length;
}

// The mailbox has to be the object of the task. An email address, a notification
// channel, a current tool or a reference to postal delivery is not a request.
const mailSubject = /(?:почт(?:а|е|у|ой|ы|ою)(?![а-я])|почтов[а-я]* (?:ящик|переписк|клиент)|пис(?:ьм(?:ами|ах|ам|ом|[аоесу])|ем)(?![а-я])|входящ[а-я]* (?:сообщени|корреспонденц)|электронн[а-я]* переписк|e-?mail(?![a-z]))/u;
const mailAction = /чита(?:ть|ют|ет|ем|ю|л)|чтени|проч[те]|просматрив|просмотр|разбира|разобра|разбор|сортир|классифиц|распредел|фильтр|обработ|обрабатыв|автоматиз|сводк|резюмир|поиск|найти|находи|разыска|искать|ищ[уе]|отыска|теря|пропуск|отвечать|ответить|отслежива|завал|слишком много|не успева|без ответа|приорит|непрочитан|копятся|накаплива/u;
const mailExclusion = /почт[а-я]* россии|почтов[а-я]* (?:отправлени|перевод|отделени)|заказн[а-я]* письм|рассылк|фишинг|(?:пришл|отправ|вышл|скин|напиш|получи).{0,30}на (?:мою |электронную )?почту/u;
export function isMailTask(text) {
  const active = withoutDocumentDelivery(positiveSentences(text));
  const {kind}=diagnose(active);
  if (kind) return kind==='mail' && !mailExclusion.test(active);
  return clausesOf(active).map(part=>part.replace(/\[почта\]/gu,' ')).some(part =>
    mailSubject.test(part) && mailAction.test(part) && !mailExclusion.test(part));
}

// Each topic has a customer vocabulary and a separate vocabulary for evidence in a profile.
const definitions = [
  ['mailServer','Почтовые серверы и доставка почты', null, /почтовые серверы/],
  ['mailRouting','Назначение ответственных и контроль ответов', null, /назначение ответственных за письма/],
  ['pbx','Настройка и обслуживание АТС', null, /настройка атс|обслуживание атс/],
  ['mes','Управление выпуском продукции в цехе', null, /manufacturing execution system/],
  ['mail', 'Поиск и разбор входящих писем', {test:isMailTask}, /(?:поиск|сортировка|обработка|разбор) (?:по )?(?:входящих |электронных )?писем|обработка (?:входящей |электронной )?почты/],
  ['stock', 'Учёт товаров и остатков', /остатк|инвентаризац|пересорт|учет.{0,15}товар|складск.{0,15}учет|товар.{0,18}(склад|налич)|номенклатур/, /учет товаров|отраслевой учет|номенклатур|складск.{0,12}учет/],
  ['documents', 'Согласование документов', /договор|документооборот|согласовани.{0,12}докумен|эдо|бумажн.{0,10}докумен/, /учет договор|согласование договор|документооборот|договоры и поручения|учет документов|эдо/],
  ['documentData', 'Разбор файлов и перенос данных', null, /обработ[а-я]* (?:входящ[а-я]* )?(?:документ|отчет|счет[аоы]|накладн)|(?:распознаван|извлечен)[а-я]*.{0,22}(?:документ|счет|накладн|данных из|pdf)|\bocr\b/],
  ['accounting', 'Настройка 1С и обмен данными', null, /отраслевые конфигурации платформы 1с|настройка и доработка 1с/],
  ['procurement', 'Работа с закупками', /закуп(?:к|ок|очн)|заказ[а-я]* (?:у |для )?поставщик|сравн[а-я]*.{0,25}(?:поставщик|коммерческ[а-я]* предложени)|(?<![а-я])снабжени[ея]/u, /закуп(?:к|ок|очн)|управление поставщиками/],
  ['voice', 'Звонки и запись клиентов', /звон[ко]|звонят|звонить|обзвон|телефони|голосов.{0,12}(?<![а-я])(?:бот|помощник|ассистент)|не дозв|снять трубку|взять трубку|запис.{0,20}(?:по |через )телефон/, /голосов.{0,15}(бот|сценарий|помощник)|обработку звонков|запись по телефону|контакт-центр/],
  ['crm', 'Учёт заявок в CRM', /заявк|запросы клиентов|обращения клиентов|лиды|лидов|\b(?:amo)?crm\b|црм|битрикс|воронк.{0,12}продаж/, /crm|битрикс24|привлечение обращений/],
  ['messages', 'Ответы клиентам в переписке', /(?:переписк|сообщени|чат[аеуы]|соцсет).{0,25}(?:с клиент|от клиент)|(?:ответ[а-я]*|обща[а-я]*).{0,23}(?:в чат|в соцсет|на сообщени|в мессенджер)/, /ответы со ссылками на регламенты|ассистент поддержки|обработ[а-я]* сообщений в мессенджер|чат.?бот поддержки|переписк[а-я]* с клиент/],
  ['booking', 'Онлайн-запись клиентов', /онлайн.?запис|запис(?:ь|и|ыв[а-я]+|а[а-я]+).{0,20}(?:клиент|пациент|(?:на |к )?(?:услуг|прием|процедур|маникюр|стрижк|мастер|врач|свободн[а-я]* (?:окн|врем)))|(?:клиент[а-я]*|пациент[а-я]*).{0,28}запис(?:ь|и|ыва[а-я]+|а[а-я]+)|бронирова[а-я]*.{0,12}(?:врем|слот|столик|номер)/, /онлайн.?запись|запись клиентов|запись по телефону/],
  ['knowledge', 'Ответы по базе знаний', /баз[аеуы] знани|одни и те же вопрос|(?:одинаков|типов|часты).{0,12}вопрос|чат.?бот|(?:^|[^а-я])ии[ -]?(?:ассистент|агент|помощник)|ассистент.{0,22}(?:24\s*\/\s*7|круглосуточ|клиент)|рекомендательн|семантическ.{0,10}поиск|ответ.{0,18}по инструкци/, /баз[аеуы] знани|\brag\b|рекомендательн|ассистент поддержки|семантическ.{0,10}поиск/],
  ['web', 'Сайт или личный кабинет', /сайт|интернет.?магазин|личн.{0,6}кабинет|веб.?разработ|веб.?сервис|веб.?продукт|веб.?платформ|портал для клиент/, /корпоративн[а-я]* сайт|(?:разработ[а-я]*|созда[а-я]*).{0,22}(?:сайт|личн.{0,6}кабинет)|редизайн личн.{0,6}кабинет|веб.?разработ|веб.?платформ|веб.?сервис|клиентских single page|веб.?продукт/],
  ['build', 'Разработка сервиса или первой версии продукта', /\bmvp\b|(?:перв(?:ый|ая|ую|ые|ой)|тестов[а-я]*|пробн[а-я]*) верси[яию].{0,18}(?:сервис|продукт|приложен)|(?:разработ[а-я]*|созда[а-я]*|сделать|запустить|собрать|нуж[енаоы]+|хотим) .{0,18}(?:цифров[а-я]* сервис|небольш[а-я]* сервис|сервис (?:для|по)|платформ[ауые]|прототип[а-я]*|приложени[ея])/,
    /\bmvp\b|веб.?сервис|веб.?продукт|заказная (?:веб.?)?разработка/],
  ['automation', 'Автоматизация работы бизнеса', /автоматизац[а-я]*.{0,22}(?:бизнес|процесс|рутин|работ[уы]|операци)|автоматизир[а-я]*.{0,22}(?:бизнес|процесс|рутин|работ[уы]|операци)|бизнес.?процесс|много ручн[а-я]* работы|сократ[а-я]* ручн[а-я]* ввод|переносим данные вручную|внедр[а-я]* (?:ии|ai) (?:в|для) бизнес/,
    /автоматизация бизнеса|автоматизация бизнес.процессов/],
  ['catalog', 'Интеграция каталогов', /каталог.{0,25}(поставщик|интегр)|интегр.{0,15}каталог|каталог.{0,18}каталог/, /интеграция каталогов|интегрировать каталоги|интеграция интернет-каталога/],
  ['mobile', 'Мобильное приложение', /мобильн.{0,12}приложен|приложени.{0,20}(android|ios|телефон)|\b(?:android|ios)\b/, /мобильн.{0,12}приложени/],
  ['learning', 'Обучение сотрудников', /обуч.{0,22}(сотрудник|персонал)|учить команд|дистанционн.{0,14}(курс|обуч)|учебн.{0,14}платформ|lms|виртуальн.{0,10}пациент/, /lms|корпоративное обучение|дистанционное обучение|симуляционное обучение|виртуальн.{0,8}пациент/],
  ['hiring', 'Подбор и развитие персонала', /найм|нанимать|подбор.{0,15}(кадр|сотрудник|персонал)|геймификац|мотивац.{0,15}сотрудник/, /gotalent|геймификация hr|мотивации сотрудников|подбор и сопровождение команд/],
  ['security', 'Защита информации', /защит.{0,20}(информаци|персональн|данных)|кибербезопасн|информационн.{0,6}безопасн|документаци.{0,12}по иб/, /персональные данные|документация по иб|защит[еауы] информации/],
  ['factory', 'Управление производством', /производственн.{0,10}лини|контроллер|асу тп|плк|станок|станк[иа]/, /асу тп|плк|контроллеры|производственной лини/],
  ['power', 'Диспетчеризация энергосети', /энергосет|энергосистем|телеметри.{0,20}энерг|состояние подстанц/, /энергосет|телеметрию энергосети/],
  ['fleet', 'Мониторинг транспорта', /автопарк|глонасс|gps|спецтехник|отслеж.{0,16}(машин|транспорт)/, /автопарк|глонасс|телематика/],
  ['delivery', 'Управление доставкой', /курьер|служб.{0,10}доставк|автоматизаци.{0,15}доставк/, /курьер|службы доставки|автоматизация доставки/],
  ['bim', 'Проектирование зданий', /\bbim\b|тим.модел|модел.{0,12}здани|проектир.{0,20}здани/, /\bbim\b|параметрическ.{0,12}модел/],
  ['building', 'Автоматизация зданий', /умный дом|освещени|щит[ыаов]* управлен|автоматизаци.{0,14}(здани|квартир)/, /умный дом|освещение|автоматизация квартиры|dali|щит[ыаов]* управлен/],
  ['video', 'Видеонаблюдение', /видеоаналитик|видеонаблюден|камер.{0,15}(наблюден|безопасност)|дорожн.{0,8}движени/, /видеоаналитик|видеонаблюден|дорожного движения|хранение видео/],
  ['network', 'Сеть и Wi-Fi', /wi.?fi|вай.?фай|коммутатор|локальн.{0,8}сет|подключ.{0,12}интернет/, /wi.?fi|коммутатор|публичный интернет/],
  ['servers', 'Серверы и хранение данных', /сервер|виртуализаци|хранилищ.{0,12}данных|облачн.{0,10}инфраструктур/, /сервер[ыано]|виртуализаци|хранилищ/],
  ['housing', 'Расчёты и сервисы ЖКХ', /лицевы[хем] счет|гис жкх|квартплат|начислени.{0,14}(жител|платеж)|квитанци|портал.{0,10}жкх/, /лицевые счета|гис жкх|жкх платформа|портал для жкх/],
  ['charging', 'Зарядные станции', /зарядн.{0,10}станци|электрозаряд|эзс/, /зарядн.{0,10}станци|электро порт|эзс/],
  ['queue', 'Электронная очередь', /электронн.{0,10}очеред|очеред.{0,20}(?:посетител|талон|клиент|мфц|регистратур|врач|отделени)|(?:мфц|посетител|талон).{0,14}очеред|рабоч.{0,12}мест.{0,8}мфц/, /электронная очередь|очередь мфц/],
  ['hardware', 'Производство электроники', /радиоэлектроник|производств.{0,16}электроник|контрактн.{0,12}производств/, /радиоэлектроник|контрактное производство/],
  ['outsourcing', 'Сопровождение ИТ', /аутсорсинг|сопровождени.{0,12}(инфраструктур|ит)|ит.?поддержк/, /аутсорсинг|сопровождение ит/],
];
export const topics = definitions.map(([id, label, request, evidence]) => ({id, label, request, evidence}));
export const normalize = value => String(value ?? '').toLowerCase().replaceAll('ё', 'е').replace(/1c/g, '1с');

const existingCrm = /(?:ведем(?: запись)?|работаем|пользуемся) (?:в )?(?:amocrm|crm|црм|битрикс\s?24)|(?:amocrm|crm|црм|битрикс\s?24) (?:у нас )?(?:уже )?есть|(?:уже )?есть (?:amocrm|crm|црм|битрикс\s?24)|(?:already (?:uses?|have|has)|using|nutz(?:en|t)(?: bereits)?|verwenden|haben schon|utilisons(?: deja)?|avons deja|ya tenemos|usamos|utilizamos) (?:a |un |ein (?:bestehendes )?|our |le )?(?:amo)?crm/g;
const wifiName = /(?<![\p{L}\d])(?:wifi|вай[ -]?фай)(?![\p{L}\d])/u;
const oneC = /(?<![\p{L}\d])1с(?![\p{L}\d])/u;
const installedTool = tool => new RegExp([
  /(?<![\p{L}\d])(?:(?:у нас )?(?:уже )?есть|работаем (?:с|в)|пользуемся|we (?:already )?have|wir haben|nous avons|(?:ya )?tenemos) /.source,
  /(?:(?:[\p{L}\d-]+ ){1,5}(?:и|или|and|und|et|y) )?/.source,
  tool.source,
  '|',tool.source,/ (?:у нас )?(?:уже )?есть(?![а-я])/.source,
].join(''),'gu');
const existingWifi = installedTool(wifiName);
const existingAccounting = installedTool(oneC);
const withoutInstalledTool = (text,mention,tool) => text.replace(mention,part=>part.replace(tool,' '));
const wifiWork = /(?:настро[а-я]*|подключ[а-я]*|почин[а-я]*|усил[а-я]*|нужен|требуется|improve|configure|need|fix) (?:[а-я]+ )?(?:wifi|вай.?фай)|(?:wifi|вай.?фай)[^.!?\n]{0,39}(?:не работ|плох|пропада|слаб|нестабильн|неустойчив|с перебоями|с обрывами|только рядом|doesn.t work|not working)/;
const healthyConnection = /(?:нормально|хорошо|стабильно|исправно|отлично|без проблем)/u;
const workingWifi = new RegExp(String.raw`${wifiName.source} (?:(?:у нас|уже|пока|сейчас) )?(?:работает|${healthyConnection.source} +работает|works)(?![\p{L}])`,'gu');
const wifiFollowUp = /^(?:(?:но|а|but|aber) )?(?:(?:он|сеть|it|es) )?(?:(?:часто|постоянно|все еще|иногда|очень|still|often) )*(?:(?:не |плохо )работ[а-я]*|работ[а-я]* плохо|пропада[а-я]*|слаб[а-я]*|doesn.t work|not working)(?:$| (?:в|на|иногда|периодически|при) )/u;
const networkClauseBreak = /( +(?:и|and|und|et|y) +|\n)/u;
const maskWifi = phrase => phrase.replace(wifiName,name=>' '.repeat(name.length));
function networkText(groups) {
  return groups.flatMap(group=>{
    const text=group.join('\n');
    if (!wifiName.test(text)) return group;
    // Find inventory across the sentence. Attribute faults within a conjunct or an explicit follow-up.
    const installed=text.replaceAll('\n',' ').replace(existingWifi,maskWifi);
    let offset=0;
    const clauses=text.split(networkClauseBreak).flatMap((clause,i)=>{
      const bare=installed.slice(offset,offset+clause.length).replace(workingWifi,maskWifi);
      offset+=clause.length;
      return i%2 ? [] : [{clause,bare:presentContext(clause) ? maskWifi(bare) : bare}];
    });
    return clauses.map(({clause,bare},i)=>{
      if (bare===clause || wifiWork.test(clause)) return clause;
      const next=clauses[i+1]?.clause || '';
      return wifiFollowUp.test(next) && !diagnose(next).pbx ? clause : bare;
    });
  }).join('\n');
}
const messageChannel = /\b(?:telegram|whatsapp|vkontakte|vk|messengers?|social media|social networks|instagram|facebook|messagerie|redes sociales|soziale[srn]? medien)\b|мессенджер|соц[\s-]?сет|социальн[а-я]* сет|вконтакте|(?<![а-я])директ(?:а|е|у|ом)?(?![а-я])/;
const messageWork = /пиш[уе]т|сообщени|переписк|обращени|ответ[а-я]*|запис|заказ|напомин|уведомлен|заявк|подключ|(?<![а-я])чат(?:а|у|е|ы|ов|ах)?(?![а-я])|write|repl(?:y|ies)|answer|respond|book|messag|schreib|antwort|buch|ecriv|repond|rendez-vous|escrib|respon|citas?/u;
const versionStage = /(?<![\p{L}\d])(?:(?:перв(?:ый|ая|ую|ые|ой)|пробн[а-я]*|тестов[а-я]*) верси[яию]|прототип[а-я]*|mvp|(?:first|test) version|prototype|erste version|premiere version|primera version|prototipo) +(?:(?:of|von|du|de)(?: (?:an?|the|un|una|einem))? +)?/u;
const botVersion = new RegExp(versionStage.source+
  '(?:'+botWord.source+'|'+intlIntent.assistant.source+'|(?:голосов|виртуальн)[а-я]* (?:помощник|ассистент)[а-я]*|voice assistants?)','gu');
const withoutBotVersion = text => text.replace(botVersion,' ');
const botRequest = new RegExp(
  /(?<![а-я])(?:нуж[енаоы]+|хочу|хотим|сделать|сделай(?:те)?|создать|разработать|заказать|настрой(?:те)?|подключ(?:и|ите)) (?:нов[а-я]+ |сво[а-я]+ |прост[а-я]+ )?/.source+
  '(?:'+botWord.source+'|помощник[а-я]*(?![а-я]))|'+versionStage.source+'(?:'+botWord.source+')','u');
const onlineBooking = /онлайн.?запис|запис[ьи] онлайн|(?:через|на) (?:наш[а-я]* )?(?:сайт|чат|telegram|whatsapp|мессенджер)|online.booking|online.buchung|en ligne|en linea/;
const viaSite = /(?:через|на|с) (?:наш[а-я]* )?сайт|(?:through|on|via) (?:our |the )?website|\b(?:uber (?:unsere\w* |die )?webseite|(?:via|sur) (?:notre |le )?site web|(?:en|por) (?:nuestro |el )?sitio web)\b/u;
const siteRequest = /(?:сделать|создать|разработать|нуж[енаоы]+|new|build|create) (?:(?:нов[а-я]+|корпоративн[а-я]+|для нас|a|an|our) )*(?:сайт|website)|нов[а-я]+ сайт/;
const fileInput = /накладн|первичк|первичн[а-я]* докумен|коммерческ[а-я]* предложен|(?<![а-я])кп(?![а-я])|\b(?:pdf|ocr)\b|скан[а-я]*|отчет[а-я]*|(?:^|[^а-я])(?:счет(?:а|ов|ам|ами|у|е|ом)?|акт(?:ы|ов|ами|ам|у|е|ом)?)(?![а-я])|документ/;
const extractFields = /распозна|извлеч|извлек|вытащ|оцифр|перенос|перенест|перенош|занос|занес|внес|внос|ввест|ввод|вбива|импорт|переписыв|переписат|парс|extract|import|saisir|ubertrag|volcar/;
const fileWork = /разбира[а-я]*|разбор|разобра[а-я]*|вычитыва|считыва|прочит|чита[а-я]*|сверя|сверк|свери|загру[зж]|обработ/;
const documentDataRequest = text => !/лицевы[хем] счет|квартплат|utility billing/.test(text) &&
  (intlIntent.documentData.test(text) || fileInput.test(text) &&
    (extractFields.test(text) || fileWork.test(text) || /\bpdf\b|скан/.test(text) && / в 1с/.test(text)));
const accountingWork = /настро|настра|доработ|внедр|интегр|перенос|перенест|занос|занес|выгруж|import|integrat|export|transfer/;
const genericSetup = /^(?:и )?(?:(?:нуж[енаоы]+|надо|требуется|хотим|хочу) )?(?:(?:ее )?(?:настройк|доработк)[аиу](?: системы)?|(?:настроить|доработать)(?: ее| систему| обмен(?: данными)?)?)$/u;
// A proposed service needs an operation and its object, not just a generic
// verb or the name of a system. These patterns complement catalogue terms.
const relatedTerms = (...patterns) => text => patterns.every(pattern => pattern.test(text));
const websiteObject = text => /сайт|интернет.?магазин|личн.{0,6}кабинет|\bweb\b|zona de socios/u.test(text) ||
  intlIntent.web.test(text);
const websiteWork = /созда|сдел|нуж|разработ|запуст|портал|кабинет|build|create|need|develop|erstell|neu|creer|faut|mise en place|quiero|crear|construir|zona|portal/u;
const knowledgeContent = /баз[аеуы] знани|част[а-я]* вопрос|(?<![\p{L}])faq(?![\p{L}])|knowledge base|same questions|frequently asked|wissensdatenbank|haufig\w* fragen|gleichen fragen|base (?:de |des )?(?:connaissances|conocimientos?)|questions (?:frequentes|repetitives)|preguntas frecuentes/u;
const productionWork = /производств|изготов|сборк|manufactur|assembl|fertig|montier|fabric|monta(?:je|r|ges)|ensambl/u;
const electronicObject = /радиоэлектрон|электрон[а-я]* плат|печатн[а-я]* плат|\b(?:pcbs?|circuit boards?|electronic\w*|electroniqu\w*|elektroni\w*|electronica\w*)\b/u;
const buildDescription = relatedTerms(
  /перв(?:ая|ую|ой)|прототип|\bmvp\b|first|prototype|erste|prototyp|premiere|primera|prototipo/u,
  /верси|сервис|инструмент|app\b|version|service|tool\b|werkzeug|anwendung|outil|herramienta/u);
const buildTask = topics.find(t=>t.id==='build').request;
const hasIndependentBuild = text => buildDescription(text) || buildTask.test(text) || intlIntent.build.test(text);
const operations = {
  procurement: relatedTerms(
    /сравн|собра|подготов|согласов|compare|consolidat|prepare|plan|vergleichen|bundeln|erstell|compar|regroup|prepar|valid|reunir|agrup/u,
    /поставщик|закуп|supplier|purchase order|lieferant|einkauf|bons? de commande|fournisseur|pedidos? (?:de compra|a prov)|proveedor/u),
  queue: relatedTerms(
    /посетител|очеред|ожидан|visitor|waiting|wartend|visiteur|file d.attente|al llegar|al entrar|turnos? presenciales/u,
    /талон|номер|ticket|number|nummer|anzeige|numero|ecran|pantalla/u),
  mes: relatedTerms(
    /производств|выпуск|брак|production|manufactur|ausschuss|fertigung|fabrication|produccion|producid[ao]s?|sistema mes|mermas?/u,
    /смен[а-я]*|парти[а-я]*|партия|shift|lot(?:s|es)?\b|batch|chargen?|schicht|tandas?|turnos?/u,
    /учет|отслеж|регистр|запис|фиксир|log\b|track|record|protokoll|erfass|suivre|enregistr|registr|control/u),
  delivery: relatedTerms(
    /доставк|развоз|deliver|liefer|livrais|entreg|repart/u,
    /распредел|переназнач|планир|маршрут|район|scheduling|reschedul|dispatch|route|touren|repartir|planif|reorganis|reorganiz|barrios?|zonas?/u),
  build: clause => buildDescription(withoutBotVersion(clause)),
  web: clause => websiteObject(clause) && websiteWork.test(clause),
  catalog: relatedTerms(
    /каталог|catalog|katalog/u,
    /поставщик|обновля|синхрон|интегр|supplier|synchron|update|lieferant|fournisseur|actualiz|proveedor/u),
  documents: relatedTerms(
    /договор|документ|(?<![а-я])(?:акт[а-я]{0,3}|счет[а-я]{0,3})(?![а-я])|contracts?|vertr(?:ag|age)|contrats?|contratos?|documents?|dokument/u,
    /согласов|утвержд|approval|approve|freigab|genehmig|approb|valid|aprueb|aproba/u),
  hardware: relatedTerms(productionWork,electronicObject),
  knowledge: relatedTerms(
    /инструкци|регламент|баз[аеуы] знани|guidelines?|handbook|knowledge|anweis|richtlini|wissens|consignes?|documentation interne|manuales? internos?|instrucciones|base interna/u,
    /найти|поиск|ответ|верси|search|find|source|answer|aktuell|finden|such|recherch|cherch|source|retrouv|buscar|encontr|fuente|responder/u),
  security: relatedTerms(
    /доступ|прав[ао] на|роли|access|permissions?|zugriff|berechtigung|droits? (?:d.acces|de chaque|par)|acces|permisos?|credenciales/u,
    /отозв|отзыв|настро|огранич|управл|уволен|revok|restrict|grant|assign|enforce|manage|entzieh|vergab|roll|respect|restrein|gerer|limitar|revocar|roles/u),
  outsourcing: relatedTerms(
    /внешн|сторонн|постоянн|регуляр|outsourc|ongoing|external|outside|laufend|externe|regulier|externo|continu/u,
    /обслужив|поддержк|ноутбук|компьютер|maintenance|support|workstation|laptops?|betreu|wartung|assistance|poste de travail|mantenimiento|soporte/u),
  hiring: relatedTerms(
    /кандидат|сотрудник|кадр|applican|candidat|bewerb|aushilf|mitarbeiter|candidatur|postul|personal/u,
    /ищем|подбор|отбирать|наня|hir|select|screen|einstell|aussort|sucht|filtr|recrut|contrat|seleccion/u),
  automation: relatedTerms(
    /автомат|automat/u,
    /распредел.{0,22}задач|напомин|tasks?|checklist|routinen?|aufgaben?|erinner|rappels?|taches|recordatorios?|tareas/u),
  crm: relatedTerms(
    /\b(?:amo)?crm\b|црм|битрикс|sales funnel|vertriebspipeline|embudo de ventas/u,
    /завести|завед[её]|созд|откры|вести|переда|хран|лид|запис|track|follow up|log|creat|record|erfass|anleg|suiv|enregistr|saisir|seguimiento|lleguen|registr/u),
  video: relatedTerms(
    /камер|camera|kamer/u,
    /наблюд|вход|периметр|security|entrance|surveill|einga|entree|acces|entrada|seguridad/u),
  learning: text => /(?:онлайн.?курс|online[ -]?kurse?|online courses?|cours en ligne|cursos? en linea|formaci?on intern[ae]|plateforme de formation|formacion en linea)(?![\p{L}])/u.test(text),
};
const readingFiles = /\b(?:scann?\w*|invoices?|receipts?|forms?|pdfs?|bills?|waybills?|belege?|rechnungen?|factures?|bons? de (?:pesee|livraison)|facturas?|albaran\w*)\b|накладн|скан|счет[ауыо]|отчет|первичк/u;
const transcribe = /\b(?:read|extract\w*|recover|enter|copy|import\w*|sais\w*|recuper\w*|extrair\w*|einles\w*|ausles\w*|erfass\w*|ubertrag\w*|transcrib\w*|volca\w*)\b|распозна|занос|извлеч|извлек|перенос|вноси|ввод/u;
const structuredOutput = /\b(?:fields?|amounts?|dates?|weights?|numbers?|spreadsheets?|sheets?|tabell\w*|betrage?|datum|felder?|date|poids|numero|tableau|campos?|importes?|fechas?|peso|hoja)\b|реквизит|сумм|данны|таблиц|в 1с/u;
const mailMedium = /почт|писем|письм|\b(?:outlook|inbox|e-?mail|mailbox|postfach|courriels?|correos?|buzon(?:es)?|bandeja de entrada)\b/u;
const mailOwnership = relatedTerms(
  /ответственн|назнач|named owner|assign\w*|ownership|zustandig|zuweis|attribu|responsable|asign|repart/u,
  /ответ|писем|входящ|reply|deadline|unanswer|response|antwort|repon|delai|respuest|plazo|contest|buzon|correos?/u);
const incidentalCalls = /\b(?:keep calling|(?:calls?|call) (?:us|the \w+) to (?:tell|say)|appellent pour dire|llaman para avisar)\b/u;
const documentOperation = clause => !operations.hardware(clause) || operations.documents(clause);
const usesWebsite = clause => (viaSite.test(clause) || /(?:^| )(?:в (?:нашем )?интернет.?магазине|у нас интернет.?магазин|покупатели интернет.?магазина)(?![а-я])/.test(clause)) && !siteRequest.test(clause) &&
  !/личн[а-я]* кабинет|портал|\b(?:customer portal|web portal|kundenportal|espace client|portal de clientes)\b/u.test(clause);
// Recording a call or linking an app to an existing CRM is a compatibility
// requirement. Keep the system for scoring, without commissioning a second CRM.
const crmDestination = /(?:запис[а-я]*|фиксаци[а-я]*|сохранени[а-я]*) (?:итог|результат)[а-я]* (?:звонка |обзвона |разговора )?в (?:нашу |текущую )?(?:crm|црм|битрикс)|\b(?:reliee?|connectee?) (?:a ce|au|a notre) crm\b/u;
const warehouseLocation = /\b(?:im lager|at the warehouse|in (?:our|the) warehouse|en el almacen|dans l.entrepot)\b/gu;

function operationTopics(clauses, context = clauses.join(' ')) {
  const ids = new Set(Object.entries(operations)
    .filter(([, operation])=>clauses.some(operation)).map(([id])=>id));
  if (mailMedium.test(context) && clauses.some(mailOwnership)) ids.add('mailRouting');
  if (readingFiles.test(context) && clauses.some(clause=>transcribe.test(clause) && structuredOutput.test(clause))) {
    ids.add('documentData');
  }
  return ids;
}

export function supportsQuotedTopic(id, quote, source, origins) {
  if (describesPastWork(quote)) return false;
  const active = positiveClauseGroups(quote).flat();
  if (!active.length || (id==='voice' && active.every(clause=>incidentalCalls.test(clause)))) return false;
  if (id==='documents' && !origins.some(documentOperation)) return false;
  if (id==='web' && origins.every(usesWebsite)) return false;
  if (id==='stock' && origins.every(c=>warehouseSetting(c))) return false;
  if (id==='crm' && origins.every(c=>onlyDestination(c))) return false;
  const context = positiveSentences(currentWorkText(source));
  return operationTopics(active,context).has(id) || detectTopics(quote).includes(id);
}

// Keep proof on the verified turn without changing the serialized extraction.
const verifiedTurns = new WeakMap();
export function recordVerifiedTopics(extraction, message) {
  verifiedTurns.set(extraction,{message,ids:extraction.needs.slice()});
  return extraction;
}
export function verifiedTopics(extraction, message) {
  const proof=verifiedTurns.get(extraction);
  return proof?.message===message ? proof.ids : [];
}

export function mergeTurnTopics(text, local, verified) {
  if (!verified.length) return local;
  const clauses=positiveClauseGroups(currentWorkText(text)).flat();
  const explicit=operationTopics(clauses);
  const context=clauses.join(' ');
  const fragments=new Set(clauses.flatMap(clause=>[clause,...coordinatedParts(clause)]));
  const independent=new Set();
  for (const fragment of fragments) {
    const detected=detectTopics(fragment);
    const scoped=operationTopics([fragment],context);
    if (!verified.some(id=>detected.includes(id) || scoped.has(id))) {
      for (const id of detected) independent.add(id);
    }
  }
  return [...new Set([...verified,...local.filter(id=>explicit.has(id) || independent.has(id))])];
}

const accountingSpecialties = topics.filter(t=>['stock','documents','documentData','procurement','housing','mes'].includes(t.id));
function separateAccountingSetup(clause) {
  return !isPastWork(clause) && /настро|настра|доработ|внедр|интеграц|интегрир/u.test(clause) &&
    oneC.test(withoutInstalledTool(clause,existingAccounting,oneC)) && !documentDataRequest(clause) &&
    (/обмен[а-я]* (?:данными|между)|синхронизац/u.test(clause) ||
      !accountingSpecialties.some(t=>t.request?.test(clause) || intlIntent[t.id]?.test(clause)));
}
const warehouseSetting = clause => {
  const task=clause.replace(warehouseLocation,' ');
  return task!==clause && !intlIntent.stock.test(task);
};
const onlyDestination = clause => crmDestination.test(clause) &&
  !/(?:внедр|настро|управл|учет заявок|наладить|созд)[а-я ]{0,26}(?:crm|црм|битрикс)/u.test(clause);
function requestTopics(active, raw = active, groups = [[active]], chat = active, technicalContext = groups) {
  const request = active.replace(existingCrm, ' ');
  const networkRequest=networkText(technicalContext);
  const buildWording=withoutBotVersion(request);
  const clauses=groups.flat();
  const explicit = operationTopics(clauses);
  // A contract can be the way to order a manufactured item. Only a separate
  // document operation makes it a document workflow.
  const documentWording=clauses.filter(documentOperation).join(' ');
  const ids = new Set(topics.filter(t => {
    if (t.id==='documentData') return false;
    // "Записали партию. Мастер увидел..." is not a request for appointments.
    if(t.id==='booking')return groups.some(group=>t.request.test(group.join(' ')))||intlIntent.booking?.test(request);
    const text=t.id==='network' ? networkRequest : t.id==='mail' ? raw : t.id==='build' ? buildWording :
      t.id==='documents' ? documentWording : messagingTopics.includes(t.id) ? chat : request;
    return t.request?.test(text) || intlIntent[t.id]?.test(text);
  }).map(t => t.id));
  if(/сообщени|переписк|чат[аеуы]? (?:с )?клиент/.test(chat) &&
    /завален|не успева|уходят|одни и те же|одно и то же|часами|отвеча|отвечу|обрабатыва/.test(chat))ids.add('messages');
  const chatKnowledge=operations.knowledge(chat);
  for (const id of explicit) if (!messagingTopics.includes(id) || chatKnowledge) ids.add(id);
  if (outboundCall.test(request) || inboundCall.test(request)) ids.add('voice');
  if (/запис[ьи] онлайн/.test(request)) ids.add('booking');
  if (messageChannel.test(chat) && (messageWork.test(chat) || botWord.test(chat))) ids.add('messages');
  if (documentDataRequest(request)) ids.add('documentData');
  const installedNeedsSetup = !ids.size && accountingSetup(groups,technicalContext);
  const hasSpecialty=accountingSpecialties.some(t=>ids.has(t.id));
  if (hasSpecialty ? groups.some(clauses=>clauses.some(separateAccountingSetup)) :
      (installedNeedsSetup || oneC.test(withoutInstalledTool(request,existingAccounting,oneC))) &&
        accountingWork.test(request)) ids.add('accounting');
  if (intlIntent.assistant.test(chat) || botRequest.test(chat)) {
    ids.add('knowledge');
  }
  // Only infer a general process when the user has not already described what to automate.
  if (!explicit.has('automation') && (ids.size > 1 || diagnoseRequest(raw).kind)) ids.delete('automation');
  if (ids.has('web') || ids.has('mobile')) {
    if (!/\bmvp\b/.test(request)) ids.delete('build');
  }
  if (['messages','booking','knowledge'].some(id=>ids.has(id)) && clauses.some(usesWebsite) &&
      !clauses.some(clause=>!usesWebsite(clause) && operations.web(clause))) ids.delete('web');
  if (ids.has('messages') && !/(?:внедр|настро|нуж[енаоы]+|купить|вести|интегр|work with|need|implement).{0,18}(?:crm|црм|битрикс)|(?:в|into|dans|en|in) (?:(?:our|a|un|le|el|ein) )?(?:crm|црм|битрикс)/.test(request)) {
    ids.delete('crm');
  }
  if (ids.has('knowledge') && ids.has('messages') && !knowledgeContent.test(chat) && !chatKnowledge) ids.delete('knowledge');
  if (ids.has('crm') && clauses.some(onlyDestination) &&
      !clauses.some(c=>!onlyDestination(c) && operations.crm(c))) ids.delete('crm');
  if (ids.has('stock') && clauses.some(warehouseSetting) && !intlIntent.stock.test(request.replace(warehouseLocation,' ')) &&
      !topics.find(t=>t.id==='stock').request.test(request)) ids.delete('stock');
  if (explicit.size && groups.flat().some(clause=>incidentalCalls.test(clause)) &&
      !groups.flat().some(clause=>!incidentalCalls.test(clause) && (outboundCall.test(clause) ||
        topics.find(t=>t.id==='voice').request.test(clause) || intlIntent.voice.test(clause)))) ids.delete('voice');
  return ids;
}
export function detectTopics(text, {refused = [], refusedTopics = []} = {}) {
  const request=currentWorkText(withoutPrivatePlaceholders(text));
  const scope=requestScope(request);
  const {groups,withPresent}=scope;
  const clauses=groups.flat();
  const systems=[...new Set([...excludedSystems(request),...refused])];
  const rejected=[...excludedTopics(request),...refusedTopics];
  const chat=availableChannelClauses(clauses,systems).join(' ');
  return vetTopics(request,requestTopics(clauses.join(' '),request,groups,chat,withPresent),undefined,{systems,rejected,scope});
}
// Apply constraints to both model suggestions and the fast path, including imported briefs.
export function vetTopics(text, ids, mailResolution, {
  systems=excludedSystems(text),rejected=excludedTopics(text),scope=requestScope(currentWorkText(text)),
} = {}) {
  const active=scope.groups.flat();
  // Keep the delivery verb and a comma-separated list of attachments in one sentence.
  const s=scope.groups.map(group=>group.join(' ')).join('. '), facts=diagnose(s);
  const independent=active.filter(clause=>!diagnose(clause).mail);
  const safe=new Set(ids);
  if(networkFault(networkText(scope.withPresent))&&!facts.pbx)safe.add('network');
  if(ticketFlow(s))safe.add('queue');
  // Use the dictionary to interpret an everyday description before applying
  // existing restrictions on channels, mail, call direction and refusals.
  const unavailable=unavailableTopics(text,systems,rejected);
  if(!facts.mail && !facts.pbx && !mailResolution)scenarioTopics(active,safe,unavailable,scope.groups);
  const {services}=serviceSearch(active,{excluded:systems,rejected:unavailable});
  const main=services[0];
  if (main && !facts.pbx && !mailResolution && !facts.kind) {
    if (safe.size===1) {
      if (main.serviceId==='m10-telephony') safe.delete('voice');
      if (main.serviceId==='m10-mail-search' && !/соглас|подпис/.test(s)) safe.delete('documents');
      if (main.serviceId==='m16-security') safe.delete('servers');
      if (main.serviceId==='m12-neurotech') safe.delete('build');
      if (main.serviceId==='m3-outbound' && !onlineBooking.test(s)) safe.delete('booking');
      if (main.topicIds.length) safe.delete('automation');
    }
    const inferAll=!safe.size;
    for (const {topicIds:[topic],clause,relevance} of services) {
      if (!topic || safe.has(topic) || unavailable.has(topic)) continue;
      if (inferAll || (active.length>1 && relevance>=4 && !requestTopics(clause).size)) safe.add(topic);
    }
  }
  const buildWording=withoutBotVersion(s);
  if (safe.has('build') && buildWording!==s && !hasIndependentBuild(buildWording)) safe.delete('build');
  const mailKind = mailResolution || facts.kind;
  if (facts.mail || mailResolution) {
    if (!/мфц|посетител|visitor|waiting room|salle d.attente|sala de espera|wartezimmer/.test(s)) safe.delete('queue');
    if (mailKind) {
      for (const key of ['mail','mailServer','mailRouting']) safe.delete(key);
      if (mailKind!=='unclearMail') safe.add(mailKind);
      if (!/отдельн.{0,10}сервер|other server|file server|файлов.{0,8}сервер/.test(s)) safe.delete('servers');
      if (!/crm|црм|битрикс|лиды|sales funnel/.test(s)) safe.delete('crm');
      if (!/чат.?бот|faq|chatbot|баз[аеуы] знани|knowledge base/.test(s)) safe.delete('knowledge');
      if (!/договор(?!енност)|документооборот|contracts?/.test(s) &&
          !independent.some(clause=>intlIntent.documents.test(clause) || operations.documents(clause))) safe.delete('documents');
      if (!/курьер|courier|livreur|repartidor|kurier/.test(s)) safe.delete('delivery');
      if (!messageChannel.test(s.replace(/serveurs? de messagerie/g,' '))) safe.delete('messages');
      if (mailKind==='mailRouting' && safe.has('documentData') && !extractFields.test(s) &&
          !clausesOf(text).some(c=>!isRefusal(c) && !diagnose(c).mail && documentDataRequest(c))) safe.delete('documentData');
    }
  }
  if (safe.has('voice') && safe.has('booking') && !safe.has('messages') && !onlineBooking.test(s)) safe.delete('booking');
  if (facts.pbx) {
    safe.delete('voice');
    if (!active.some(clause=>!diagnose(clause).pbx && onlineBooking.test(clause))) safe.delete('booking');
    safe.add('pbx');
  }
  if (!facts.mail && /(?:очеред|queue).{0,14}(?:заяв|звон|задач|сообщ|ticket|task|call)/.test(s))safe.delete('queue');
  if (facts.mes) {safe.delete('factory');safe.add('mes');}
  for (const id of unavailable) safe.delete(id);
  return topics.filter(t=>safe.has(t.id)).map(t=>t.id);
}

const industries = [
  ['Beauty','Салоны красоты', /салон[а-я]* (?:красот|ногт)|парикмахер|барбершоп|маникюрн[а-я]* салон|beauty salon|hair salon|friseur|kosmetikstudio|salon de (?:beaute|coiffure)|salon de belleza|peluqueria/],
  ['Florists','Цветочные магазины', /цветочн[а-я]*|магазин[а-я]* цветов|florist|flower shop|blumenladen|fleuriste|floristeria/],
  ['Hospitality','Кафе и рестораны', /кофейн|кафе|ресторан|общепит|coffee shop|\bcafes?\b|restaurant|gastronom|cafeteria|restaurante/],
  ['Hotels','Гостиницы', /(?<![\p{L}\d])(?:отел[ьяеюи]|гостиниц|хостел|hotels?(?![a-z])|auberge|alojamiento)/u],
  ['Marketplaces','Маркетплейсы', /маркетплейс|вайлдберриз|озон|авито|яндекс.?маркет|\b(?:wildberries|ozon|marketplace)s?\b/],
  ['Healthcare','Медицина', /клиник|поликлиник|медицин|больниц|стоматолог|clinic|hospital|(?:arzt)?praxis|klinik|clinique|sante|clinica|dentista/, /медицин|здравоохран/],
  ['RealEstate','Недвижимость', /недвижим|риелтор|риэлтор|real estate|immobilien|immobilier|inmobiliari/],
  ['Auto','Автосервис', /автосервис|сто для авто|автомо(?:йк|ек)|шиномонтаж|car wash|auto repair|autowerkstatt|waschanlage|lavage auto|garage automobile|autolavado|taller mecanico/],
  ['Agriculture','Сельское хозяйство', /сельск[а-я]* хозяйств|сельхоз|агробизнес|агроферм|фермер|agricultur|landwirtschaft|agropecuari/],
  ['OnlineSchools','Онлайн-школы', /онлайн.?школ|онлайн.?курс|edtech|online school|online.schule|ecole en ligne|escuela en linea/],
  ['Retail','Торговля', /магазин|розниц|ритейл|торговл|продавец|retail|stor(?:e|es)\b|einzelhandel|laden|magasin|tienda/, /ритейл|торговл/],
  ['Fitness','Фитнес', /фитнес|спортзал|fitness|\bgym\b|gimnasio/],
  ['Construction','Строительство', /застройщик|девелоп|строитель|construction|bauprojekt|construccion/, /строитель|девелоп/],
  ['Housing','ЖКХ', /управляющ.{0,8}(компани|организац)|жкх/, /жкх|управляющ/],
  ['Logistics','Логистика', /логистик|транспортн.{0,12}компани|служб.{0,9}доставк/, /логистик|транспорт/],
  ['Education','Образование', /школ[аеу]|образовани|колледж|учебный центр/, /образовани|обучени/],
  ['Manufacturing','Промышленность', /завод|фабрик|производственн.{0,12}предприяти|промышленн/, /промышленн/],
  ['Services','Услуги', /салон|ателье|сфер[ае] услуг|service business/, /услуги/],
  ['Finance','Финансы', /банк|кредитн.{0,12}организац|\bbanks?\b|banque|banco/, /банк|финанс/],
  ['Energy','Энергетика', /энергетик|энергосет/, /энергетик/],
];
function industryFor(text) {
  const phrase=fold(text);
  return industries.find(([, , pattern])=>pattern.test(phrase));
}
export function industryLabel(text) { return industryFor(text)?.[1] ?? ''; }

// Membership records explain where a company was listed. They are never a
// destination for a company link, even when an older admin override uses one.
export function companySite(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || !URL.canParse(value)) return null;
  const url = new URL(value);
  const host = url.hostname.replace(/\.$/, '');
  if (url.username || url.password || !host.includes('.') ||
      /(?:^|\.)(?:ackk-landing\.layero\.app|ackk-landing\.vercel\.app|digitalkuban\.ru|ssbs\.ru)$/i.test(host) ||
      (/(?:^|\.)reg\.ru$/i.test(host) && /^\/domain\/shop\//i.test(url.pathname))) return null;
  return url.href;
}

function averageRating(company) {
  const metric = company.metrics.find(m => /средняя оценка/i.test(m.label) && /из 5/.test(m.unit));
  if (!metric) return null;
  const count = company.metrics.find(m => m.source_url === metric.source_url && /^оцен/.test(m.unit))
    ?? company.metrics.find(m => m.source_url === metric.source_url && /^отзыв/.test(m.unit));
  return {value: metric.value, label: metric.label, scope: metric.scope, publisher: metric.publisher,
    count: count?.value ?? null, unit: count?.unit ?? '', url: companySite(metric.source_url)};
}

export function publicProfile(company) {
  const site = companySite(company.website_url);
  return {id: company.id, name: company.name, task: company.task, group: company.primary_group,
    skills: company.skills, industries: company.industries, rating: averageRating(company),
    logoUrl: Object.hasOwn(brands,company.id) ? '/logos/'+brands[company.id].logo : null,
    profileUrl: site, hasWebsite: Boolean(site),
    email: company.business_email || '',
    note: company.qualification_note};
}

// The published product feature and the supplier's listing are separate sources.
// They do not establish a completed pilot, integration, price or delivery date.
const mailProduct = {
  text:'В «1С:Документообороте» есть поиск писем по теме, тексту и вложениям, а также правила обработки входящих.',
  url:'https://v8.1c.ru/doc8/funktsionalnyy-pochtovyy-klient/',
  offerUrl:'https://portal-yug.ru/catalog/catalog-1s/1s-dokumentooborot/element/1s-dokumentooborot-8-korp/',
};
function mailCriterion(company, records, terms, topic) {
  const product=company.id==='m10' && company.skills.includes('1С');
  const direct=bestRecord(records,topic.evidence,terms)?.source;
  if (product || direct) return {
    source:product ? mailProduct : direct, met:true, partial:false,
    detail:product ? '«Портал-Юг» предлагает «1С:Документооборот». Встроенная почта ищет по тексту писем и вложениям. Уточните, можно ли подключить ваш ящик и сколько будут стоить лицензия и настройка.' : direct.text,
  };
  const semantic=bestRecord(records,/семантическ[а-я]* поиск/u,terms)?.source;
  if (!semantic) return {met:false,partial:false};
  return {met:false,partial:true,partialLabel:'семантический поиск',
    source:{text:semantic.text,url:company.evidence.find(e=>/ассистент поддержки/iu.test(e.project))?.source_url || semantic.url},
    detail:'В каталоге указан поиск по смыслу. Подключение к почте и поиск по старым письмам нужно проверить на демонстрации.'};
}

const sourceCache=new WeakMap();
const stopWords = new Set(('нужно нужен нужна нужны хотим хочу сделать сервис бизнес работа компания клиент задача ' +
  'для наш нас меня чтобы есть сейчас уже который этом этой этом без при еще или через вот надо помочь ' +
  'need want would have help our your can the and for with from that app service make ' +
  'wir und fur mit eine einen nous les des une pour avec los las una para con quiero necesitamos').split(' '));
function searchTerms(text) {
  const words = fold(text).match(/[\p{L}\d]{3,}/gu) || [];
  return new Set(words.filter(word => !stopWords.has(word) && !/^\d+$/.test(word)).map(word => {
    if (/^[а-я]{6,}$/u.test(word)) return word.replace(/(?<=[а-я]{4})(?:иями|ами|ями|ому|ыми|ого|ах|ях|ов|ей|ом|ем|ой|ая|ые|ый|ое|ую|ы|а|и|е|у)$/u, '');
    return word;
  }));
}
function sources(company) {
  if (sourceCache.has(company)) return sourceCache.get(company);
  const site = companySite(company.website_url);
  // Keep actual case studies and product documentation. A home page offered
  // in place of a directory is labelled as such, never as independent proof.
  const reference = (text, source, weight, context = false) => {
    const url = companySite(source) || site;
    return {source:{text, url, companyHome:Boolean(site && url===site)},
      normalized:fold(text), terms:searchTerms(text), weight, context};
  };
  const entries = [
    reference(company.specialization, null, 2),
    reference(company.task, null, 4),
    ...company.skills.map(text => reference(text, null, 3)),
    ...company.catalog_solutions.map(s => reference(s.name + '. ' + s.task, s.source_url, 4)),
    ...company.evidence.map(e => reference(e.project + '. ' + e.summary, e.source_url, 5)),
    ...company.industries.map(text => reference(text, null, 1, true)),
  ];
  sourceCache.set(company,entries);
  return entries;
}

function bestRecord(records, pattern, query) {
  let best, highest = 0;
  for (const record of records) {
    if (record.context || !pattern.test(record.normalized)) continue;
    let overlap = 0;
    for (const term of query) if (record.terms.has(term)) overlap++;
    const relevance = record.weight + Math.min(overlap, 5) / 5;
    if (relevance > highest) { best = record; highest = relevance; }
  }
  return best;
}

function lexicalRelevance(records, query) {
  let score = 0;
  for (const term of query) {
    const highest = records.reduce((weight, record) => record.terms.has(term) ? Math.max(weight, record.weight) : weight, 0);
    score += highest;
  }
  return score;
}

const integrations = [
  ['1С', oneC, 'system1C'],
  ['Битрикс24', /битрикс\s?24|bitrix\s?24/, 'systemBitrix'],
  ['amoCRM', /\bamocrm\b|амо\s?срм/],
  ['CRM', /\bcrm\b|црм/],
  ['Telegram', /\btelegram\b/],
  ['WhatsApp', /\bwhatsapp\b/],
  ['VK', /вконтакте|\b(?:vkontakte|vk)\b/],
  ['YCLIENTS', /(?<![\p{L}\d])(?:yclients|юклаентс|юклиентс|клиентс|(?:уай|вай)[ -]клиентс)(?![\p{L}\d])/u],
  ['МойСклад', /мой\s?склад|\bmoysklad\b/, 'systemMoySklad'],
  ['Excel', /\bexcel\b|эксел/],
  ['Google Таблицы', /\bgoogle[ -]sheets\b|(?:google|гугл)[ -]таблиц/, 'systemGoogleSheets'],
  ['Электронная почта', /почт(?:а|е|у|ой|ы)(?![а-я])|почтов[а-я]* ящик|\b(?:email|courriel|correo|postfach|mailbox)\b/, 'systemEmail'],
  ['Телефония', /(?<![а-я])(?:телефон[а-я]*|звон[а-я]*)|\b(?:phone|calls?|telephone|telefonie|anrufe?|telefonia|telephony|llamadas?)\b/u, 'systemTelephony'],
  ['АТС', /(?:^|[^а-я])атс(?![а-я])|\bpbx\b/, 'systemPbx'],
  ['Сайт', /сайт|\b(?:website|webseite|site web|sitio web)\b/, 'systemWebsite'],
];
export const systemLabels = text => {
  const request=fold(withoutPrivatePlaceholders(text));
  return integrations.filter(([,pattern])=>pattern.test(request)).map(([label])=>label);
};
export function refusalClauses(text) {
  return originalClauseGroupsOf(text).flatMap(parts=>isPastWork(fold(parts.join(' '))) ? [] :
    parts.filter(part=>isRefusal(fold(part))));
}
// A caller can decline one direction while explicitly requesting the other.
const inbound='Входящие звонки', outbound='Исходящие звонки';
export const productionSite='Производственная площадка';
const orderConfirmation = /(?:подтверд|подтвержд)[а-я]*.{0,45}заказ|заказ[а-я]*.{0,45}(?:подтвержд|подтверд)|\b(?:confirm\w*.{0,35}(?:orders?|commandes?|pedidos?)|auftr[a-z]*.{0,35}bestatig\w*|bestatig\w*.{0,35}auftr[a-z]*)\b/u;
export const confirmsOrder = text => orderConfirmation.test(fold(text));
const scopedCall=new RegExp([bothCalls,inboundCall,outboundCall].map(pattern=>pattern.source).join('|'),'gu');
function callLabels(text) {
  if (bothCalls.test(text)) return [inbound,outbound];
  const labels=[];
  if (inboundCall.test(text)) labels.push(inbound);
  if (outboundCall.test(text)) labels.push(outbound);
  return labels;
}
export function callDirection(text,excluded=[]) {
  const active=positiveSentences(currentWorkText(text));
  const wanted=callLabels(active);
  if (!wanted.length && (excluded.includes(outbound) || /напом|обзванива/.test(active))) {
    const {services}=serviceSearch(clausesOf(active));
    if (services.some(doc=>doc.serviceId==='m3-outbound')) wanted.push(outbound);
    if (services.some(doc=>doc.serviceId==='m3-voice')) wanted.push(inbound);
  }
  const incoming=!excluded.includes(inbound) && (wanted.includes(inbound) || callProblem.test(active));
  const outgoing=!excluded.includes(outbound) && wanted.includes(outbound);
  if (outgoing && incoming) return 'both';
  if (outgoing) return 'out';
  if (incoming && (wanted.length || excluded.includes(outbound))) return 'in';
  return excluded.includes(inbound) || excluded.includes(outbound) ? 'none' : 'general';
}
function refusedSystemsIn(text,clauses) {
  const concrete=clauses.filter(clause=>!isToolContrast(clause));
  const wording=concrete.join(' ');
  const definite=systemLabels(wording.replace(scopedCall,' ')).filter(name=>{
    if (name==='Электронная почта') return concrete.some(c=>systemLabels(c).includes(name) && !declinedMailTasks(c).length);
    if (name==='Сайт') return concrete.some(c=>systemLabels(c).includes(name) && !/нов[а-я]+ сайт|редизайн|website redesign|new website/u.test(c));
    return true;
  });
  definite.push(...callLabels(wording));
  if (industrialSite.test(wording)) definite.push(productionSite);
  const contrasted=systemLabels(clauses.filter(isToolContrast).join(' '));
  if (!contrasted.length) return definite;
  // A contrast can describe today's route while a later request names the target.
  const requested=explicitlyRequestedSystems(text);
  return [...new Set([...definite,...contrasted.filter(name=>!requested.includes(name))])];
}
export function excludedSystems(text) {
  return refusedSystemsIn(text,refusalClauses(fold(text)));
}
export function topicsRefusedBySystems(systems) {
  const rejected=new Set();
  if (systems.includes('1С')) rejected.add('accounting');
  if (systems.includes('Сайт')) rejected.add('web');
  if (systems.some(name=>['CRM','amoCRM','Битрикс24'].includes(name))) rejected.add('crm');
  if (systems.includes('Телефония')) rejected.add('voice');
  if (systems.includes('АТС')) rejected.add('pbx');
  if (systems.includes('Электронная почта')) {
    for (const id of ['mail','mailServer','mailRouting']) rejected.add(id);
  }
  return rejected;
}
const messagingVenues = [
  ...integrations.filter(([name])=>['Telegram','WhatsApp','VK'].includes(name)),
  ['Сайт', viaSite],
];
const messagingTopics = ['messages','knowledge'];
export function excludedTopics(text) {
  const clauses = refusalClauses(fold(text));
  if (!clauses.length) return [];
  const systems = refusedSystemsIn(text,clauses);
  const rejected = topicsRefusedBySystems(systems);
  for (const clause of clauses.flatMap(clause=>splitRefusedTools(clause) ?? [clause])) {
    if (isToolContrast(clause) && systemLabels(clause).length) continue;
    const denied=requestTopics(clause);
    for (const id of [...declinedServices(clause),...refusedCases(clause)]) denied.add(id);
    if (callLabels(clause).length) denied.delete('voice');
    // Phone appointments and self-service bookings have separate channels.
    if (denied.has('booking') && /по телефону|by phone|over the phone|par telephone|por telefono|telefonisch/u.test(clause) &&
        !onlineBooking.test(clause)) {
      denied.delete('booking');
      denied.add('voice');
    }
    if (botWord.test(clause) && !denied.has('voice')) {
      denied.add('knowledge');
      denied.add('messages');
    }
    // Declining a client-facing bot does not rule out an internal knowledge base.
    if (botWord.test(clause) && messageChannel.test(clause) && !/баз[а-я]* знани|faq|knowledge base/.test(clause)) {
      denied.delete('knowledge');
    }
    if (messagingVenues.some(([,pattern])=>pattern.test(clause))) {
      for (const id of messagingTopics) denied.delete(id);
    }
    for (const id of denied) rejected.add(id);
    const mailTasks=declinedMailTasks(clause);
    if (mailTasks.length) {
      for (const id of mailTasks) rejected.add(id);
    } else if (mailSubject.test(clause) || /\b(?:courriels?|correos?|postfach)\b/.test(clause)) {
      for (const id of ['mail','mailServer','mailRouting']) rejected.add(id);
    }
  }
  return [...rejected];
}
function availableChannelClauses(clauses,systems) {
  const deniedVenues=messagingVenues.filter(([name])=>systems.includes(name));
  if (!deniedVenues.length) return clauses;
  return clauses.filter(clause=>!deniedVenues.some(([,pattern])=>pattern.test(clause)) ||
    messagingVenues.some(([name,pattern])=>!systems.includes(name) && pattern.test(clause)));
}
export function unavailableTopics(request,systems,topics) {
  const rejected=topicsRefusedBySystems(systems);
  for (const id of topics) rejected.add(id);
  if (systems.includes(inbound) || systems.includes(outbound)) {
    const calls=callLabels(positiveText(request));
    if ((systems.includes(inbound) && systems.includes(outbound)) ||
        (calls.length && callDirection(request,systems)==='none')) rejected.add('voice');
  }
  if (!messagingVenues.some(([name])=>systems.includes(name))) return rejected;
  const active=positiveClauseGroups(currentWorkText(request)).flat();
  const rest=availableChannelClauses(active,systems);
  if (rest.length<active.length) {
    const supported=requestTopics(rest.join(' '));
    for (const id of messagingTopics) if (!supported.has(id)) rejected.add(id);
  }
  return rejected;
}
const linkTools = /интегр|связать|подключ|сохранить|обмен|выгруз|перенос|перенест|занос|занес|внос|внес|загру[зж]|синхрон|должн.{0,14}работать в|integrat|connect|export|import|transfer|verbind|anbind|brancher|conectar|sincroniz/;
const callProblem = /не (?:мог[а-я]* )?дозвон|(?:пропуск|упуск|теря|потеря)[а-я]*.{0,24}звон|звон[а-я]*.{0,24}(?:пропуска|теря|без ответа|не работ)|\b(?:miss(?:ing|ed)?|los[et]|losing) (?:customer |incoming )?calls?\b/;
const nextRequest = /(?<![а-я])(?:нуж[енаоы]+|обязател(?:ен|ьн[аы])|хочу|хотим|хотели бы|надо|требуется|просим|настройте|подключите|настроить|внедрить|разработать|сделать|создать)(?![а-я])|\b(?:need|want|configure|require|build|brauchen|besoin|necesit\w*)\b/u;
const deadline = /(?:(?:начала|конца|следующего|текущего|этого|назначенного|\d{1,2}) ){0,2}(?:срок[а-я]*|дат[а-я]*|недел[а-я]*|месяц[а-я]*|сезон[а-я]*|квартал[а-я]*|года|январ[ья]|феврал[ья]|март[а]?|апрел[ья]|ма[йя]|ию[нл][ья]|август[а]?|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья])/u;
const abandonedPlan = /(?<![а-я])(?:планировал[аи]?|собирал(?:ись|ся|ась)|хотел[аи]?(?! бы(?![а-я])))(?![а-я])/u;
const abandoned = /^(?:(?:но|затем) )?(?:мы )?(?:отказались|отменили)$/u;
const pastWork = new RegExp(String.raw`(?<![а-я])(?:(?<!как можно )раньше(?! ${deadline.source}(?![а-я]))|ранее|прежде|до этого|приходилось|пришлось|использовали|работали|(?:надо|требовалось) было|(?:был нужен|была нужна|было нужно|были нужны|нужен был|нужна была|нужно было|нужны были)|в прошлом (?:году|месяце|квартале))(?![а-я])|\b(?:previously|used to|in the past|last (?:year|month|quarter))\b`,'u');
const yearOfWork = /(?<![а-я])в (\d{4}) году(?![а-я])/gu;
const purposeClause = /(?<![а-я])чтобы(?![а-я])/u;
const hasPastMarker = text => pastWork.test(text) || abandonedPlan.test(text) || abandoned.test(text) ||
  [...text.matchAll(yearOfWork)].some(([,year])=>Number(year)<new Date().getFullYear());
const isPastWork = text => hasPastMarker(text.split(purposeClause,1)[0]);
const currentWork = /(?<![а-я])(?:сейчас|теперь|на данный момент)(?![а-я])|\b(?:now|currently|at the moment)\b/u;
const standaloneWork = /^(?:и )?(?:настройк[аиу]|доработк[аиу]|интегрировать|связать|сохранить|обмениваться|выгрузить|переносить|перенести|заносить|занести|вносить|внести|загружать|загрузить|синхронизировать|записать|записывать|import|connect|export|transfer) /u;
const currentRequest = (clause,tools) => !isRefusal(clause) && !contextOnly(clause) && !isPastWork(clause) &&
  (nextRequest.test(clause) || (!tools && (focusesRequest(clause) || standaloneWork.test(clause) || callProblem.test(clause))));
const requestClauses = (text,tools=false) => clausesOf(currentWorkText(text)).filter(clause=>currentRequest(clause,tools));
const isCurrentGroup = group => group.some(part=>currentWork.test(part) || currentRequest(part,false));
export function currentWorkText(text) {
  if (!hasPastMarker(fold(text))) return text;
  const groups=originalClauseGroupsOf(text).map(group=>group.join(' '));
  const current=groups.filter(group=>!isPastWork(fold(group)));
  if (current.length===groups.length) return text;
  const cancelled=groups.some((group,i)=>abandonedPlan.test(fold(group)) && abandoned.test(fold(groups[i+1])));
  return cancelled || current.some(group=>isCurrentGroup(clausesOf(group))) ? current.join('. ') : text;
}
export function describesPastWork(text) {
  const wording=fold(text);
  if (!hasPastMarker(wording)) return false;
  const groups=originalClauseGroupsOf(wording);
  const history=new Set(groups.filter(group=>isPastWork(group.join(' '))));
  return history.size>0 && !groups.some(group=>!history.has(group) && (isCurrentGroup(group) || group.some(isRefusal)));
}
export const explicitlyRequestedTopics = (text,tools) => detectTopics(requestClauses(text,tools).join('\n'));
export function requestedOnAnotherChannel(text,systems,task) {
  if (!task && !messagingVenues.some(([name])=>systems.includes(name))) return [];
  const clauses=requestClauses(text).filter(clause=>messagingVenues.some(([name,pattern])=>
    !systems.includes(name) && pattern.test(clause)));
  return clauses.length ? detectTopics(task || clauses.join('\n'),{refused:systems}).filter(id=>messagingTopics.includes(id)) : [];
}
export function explicitlyRequestedSystems(text,tools) {
  const request=requestClauses(text,tools).join(' ').replace(existingCrm,' ');
  const systems=[...systemLabels(withoutInstalledTool(request,existingAccounting,oneC)),...callLabels(request)];
  if (industrialSite.test(request)) systems.push(productionSite);
  if (outboundCall.test(request) && !systems.includes('Телефония')) systems.push('Телефония');
  if (callProblem.test(request) && !systems.includes('Телефония')) systems.push('Телефония');
  return systems;
}
function accountingSetup(active, withContext) {
  return active.some(clauses=>clauses.some(clause=>genericSetup.test(clause))) &&
    withContext.some(clauses=>clauses.some(clause=>oneC.test(clause)));
}

function retainedDestination(scope,excluded) {
  const commitments=new Set(scope.retained);
  const linkedWithoutDestination=part=>part.role==='active' && linkTools.test(part.clause) &&
    !systemLabels(part.clause.replace(existingCrm,' ')).length;
  const compatible=scope.clauses.filter(({clause},index)=>{
    if (!commitments.has(clause)) return false;
    // Bind compatibility to the adjacent task, across punctuation if needed.
    const previous=scope.clauses.slice(0,index).findLast(part=>part.role==='active');
    const next=scope.clauses.slice(index+1).find(part=>part.role==='active');
    const task=previous && linkTools.test(previous.clause) ? previous : next;
    return task && linkedWithoutDestination(task);
  });
  const systems=systemLabels(compatible.map(part=>part.clause).join('\n')).filter(label=>!excluded.has(label));
  return systems.length===1 ? systems[0] : '';
}

function requiredSystems(scope, tools, excluded, requested) {
  const active=scope.groups.flat().map(clause=>clause.replace(existingCrm,' '));
  const toolClauses=requestScope(withoutPrivatePlaceholders(tools)).groups.flat();
  const connectedTools=toolClauses.filter(clause=>linkTools.test(clause));
  const work=active.filter(clause=>linkTools.test(clause));
  const linked=work.length>0;
  const retained=retainedDestination(scope,excluded);
  const usesInstalledAccounting = requested.includes('accounting') &&
    accountingSetup(scope.groups,scope.withPresent);
  return integrations.filter(([label, pattern]) => {
    if (excluded.has(label)) return false;
    if (label==='1С' && usesInstalledAccounting) return true;
    if (connectedTools.some(clause=>pattern.test(clause))) return true;
    if (!active.some(clause=>pattern.test(clause)) && retained!==label) return false;
    if (label === 'Электронная почта') return !requested.some(id => id.startsWith('mail')) && linked;
    if (label === 'Телефония' || label === 'АТС') return !requested.includes('voice') && !requested.includes('pbx') && linked;
    if (label === 'Сайт') return !requested.includes('web') && (linked || active.some(clause=>viaSite.test(clause)));
    return true;
  });
}

const relatedEvidence = {
  messages: [/привлечение обращений с crm|создание заявок по запросу клиента/, 'сбор обращений клиентов'],
  booking: [/запись клиентов|запись по телефону/, 'запись клиентов по телефону','voice'],
  documentData: [/учет документов в 1с|доработка 1с под отраслевой учет/, 'учёт документов в 1С'],
  procurement: [/интеграция интернет.каталога с каталогом поставщика/, 'обмен каталогами с поставщиком'],
  automation: [/доработка 1с под отраслевой учет и процессы/, 'настройка рабочих процессов в 1С'],
};
const taskHelp = {
  messages: 'Можно обсудить помощника, который отвечает на вопросы клиентов и собирает заявки.',
  booking: 'Можно обсудить онлайн-запись на свободное время.',
  documentData: 'Можно обсудить, как брать нужные данные из файлов и переносить их в учёт.',
  accounting: 'Можно обсудить настройку 1С и перенос данных из ваших программ.',
  procurement: 'Можно обсудить учёт закупок и заказов поставщикам.',
  automation: 'Можно разобрать один повторяющийся процесс и выяснить, какие шаги получится автоматизировать.',
  knowledge: 'Можно обсудить помощника, который отвечает на вопросы по вашим правилам и материалам.',
  voice: 'Можно обсудить помощника, который отвечает на звонки и записывает клиентов.',
  crm: 'Можно собрать обращения клиентов в одном месте, чтобы сотрудники их не теряли.',
  stock: 'Можно настроить учёт товаров и быстрее замечать расхождения в остатках.',
  build: 'Можно обсудить первую рабочую версию сервиса и проверить её на одной задаче.',
};
const relatedHelp = {
  messages:'У компании есть опыт сбора обращений клиентов. Уточните, сможет ли она настроить ответы в ваших каналах.',
  booking:'Компания умеет записывать клиентов по телефону. Запись через переписку или сайт стоит обсудить отдельно.',
  documentData:'Компания настраивает учёт документов в 1С. Попросите показать, сможет ли она прочитать ваши файлы и перенести нужные поля.',
  automation:'Компания настраивает рабочие процессы в 1С. Спросите, с какой части вашей задачи она предложит начать.',
};
const firstCall = {
  messages: 'Покажите на примере, как помощник ответит клиенту и передаст разговор сотруднику.',
  booking: 'Покажите, как клиент выберет свободное время и что произойдёт при переносе записи.',
  documentData: 'Покажите на наших обезличенных файлах, какие поля можно перенести и как сотрудник проверит ошибки.',
  accounting: 'Покажите пробный обмен с нашей версией 1С. Что увидит сотрудник, если часть данных не перенесётся?',
  procurement: 'Покажите путь от заявки на закупку до заказа у поставщика. Какие шаги ещё нужно делать вручную?',
  automation: 'Какой повторяющийся шаг можно попробовать первым? Как поймём, что сотрудник тратит на него меньше времени?',
  knowledge: 'На какие материалы вы будете опираться? Кому помощник передаст вопрос, если ответа в них нет?',
  voice: 'Можно увидеть запись на свободное время и пример звонка, который нужно передать человеку?',
  crm: 'Что произойдёт, если один клиент напишет дважды через разные каналы?',
  stock: 'Можно проверить на наших товарах, как будут видны расхождения в остатках?',
  build: 'Что войдёт в первую версию и как мы проверим её на примере из нашей работы?',
  mail: 'Можно показать поиск последней договорённости по тексту письма и вложению на обезличенном примере?',
  mailServer: 'Возьмётесь ли вы выяснить, почему письма не доходят? Что нужно подготовить к проверке?',
  mes: 'Как система покажет выпуск по одной смене и получит данные с нашего оборудования?',
};
const alwaysOn = /24\s*\/\s*7|круглосуточ|round.the.clock|rund um die uhr|24\s*h\s*\/\s*24/;
const medicalWork = /медицин|врач|пациент/;

const incomingEvidence=/горячей линии|входящ[а-я]* звон[а-я]*|при[её]м звонков/u;
function evidenceFor(topic,direction) {
  if (topic.id!=='voice') return topic.evidence;
  if (direction==='out') return outboundCall;
  if (direction==='in') return incomingEvidence;
  if (direction==='both') return /обработк[а-я]* звонков.{0,70}обзвон/u;
  return topic.evidence;
}
function topicCriterion(company, records, terms, taskText, needIds, t, rejected, intent) {
  const base = {id:t.id, label:t.label, weight:5};
  if (t.id==='hardware' && company.id==='m18') {
    if (intent.noSite) return {...base,met:false,partial:false};
    return {...base,met:false,partial:true,partialLabel:'площадка и инженерная кооперация',
      source:{text:company.task,url:companySite(company.website_url),companyHome:true},
      detail:'Технопарк может помочь найти площадку и партнёров. Конкретный изготовитель и готовность принять заказ пока не подтверждены.',
      question:'Кто из резидентов сможет изготовить партию по нашим чертежам и подтвердить сроки?'};
  }
  if (t.id==='voice' && intent.calls!=='general') {
    const source=bestRecord(records,evidenceFor(t,intent.calls),terms)?.source;
    const orderQuestion=intent.confirmOrder ? {
      question:'Можно показать исходящий звонок для подтверждения заказа и обновление статуса уже оформленного заказа?',
      questionKey:'verifyVoiceOrder',
    } : {};
    if (!source) return {...base,met:false,partial:false,...orderQuestion};
    if (intent.calls==='in') return {...base,met:true,partial:false,source,label:'Входящие звонки',
      detail:'В каталоге указана обработка обращений на горячей линии. Проверьте, как помощник ответит клиенту и передаст разговор сотруднику.'};
    if (intent.calls==='both') return {...base,met:true,partial:false,source,label:'Входящие звонки и исходящий обзвон',
      detail:'В каталоге указаны обработка звонков и обзвон по сценарию. Проверьте оба направления на примерах.',
      question:'Можно показать входящий звонок и исходящий обзвон на наших сценариях?',...orderQuestion};
    return {...base,met:true,partial:false,source,label:'Исходящий обзвон',
      detail:intent.confirmOrder
        ? 'В каталоге указан исходящий обзвон. Проверьте, как согласие, отказ или недозвон отражаются в уже оформленном заказе.'
        : 'В каталоге указан обзвон по сценарию. Обсудите, как помощник запишет результат разговора.',
      ...(intent.confirmOrder ? {detailKey:'detailVoiceOrder'} : {}),
      question:'Можно показать исходящий обзвон на нашем сценарии и результат звонка в системе?',...orderQuestion};
  }
  if (t.id==='mailServer' && company.id==='m2') return {...base,met:false,partial:true,
    partialLabel:'проектирование почтовых серверов',source:{text:'Почтовые серверы',url:'https://itnovation.pro/infrastructure'},
    detail:'В перечне инфраструктурных услуг есть почтовые серверы. Уточните, возьмёт ли компания диагностику доставки писем для вашей системы.'};
  if (t.id==='mes' && company.id==='m4') return {...base,met:true,partial:false,
    source:{text:'MES / Manufacturing Execution System',url:'https://atiss.ru/automation'},
    detail:'АТИСС описывает MES для управления производством. Проверьте связь с оборудованием и учётной системой цеха.'};
  if (t.id==='mail') return {...base,...mailCriterion(company,records,terms,t)};
  // Product-specific features do not establish that the vendor offers arbitrary development or training.
  const outsideProduct = (company.id === 'm9' && t.id === 'mobile' && !needIds.includes('charging')) ||
    (company.id === 'm12' && t.id === 'learning' && !medicalWork.test(taskText));
  const exact = t.id==='booking' ? /онлайн.?запись/ : t.evidence;
  const source = outsideProduct ? null : bestRecord(records,exact,terms)?.source;
  if (source) {
    const partial = t.id==='crm' && !records.some(r => /битрикс24|привлечение обращений/.test(r.normalized));
    return {...base,met:!partial,partial,source,
      ...(partial ? {partialLabel:'интеграция с CRM',detail:'У компании есть опыт интеграции с CRM. Возможность вести весь поток заявок нужно уточнить.'} : {})};
  }
  const related = relatedEvidence[t.id];
  const adjacent = related && !rejected.has(related[2]) && bestRecord(records,related[0],terms)?.source;
  return adjacent ? {...base,met:false,partial:true,source:adjacent,partialLabel:related[1]} : {...base,met:false,partial:false};
}

const fitLabels = {best:'Лучшее совпадение', good:'Хорошее совпадение', partial:'Частичное совпадение'};
function explainMatch(profile, criteria, requestedCount, score) {
  const tasks = criteria.slice(0,requestedCount);
  const confirmed = tasks.filter(c => c.met);
  const nearby = tasks.filter(c => c.partial);
  const missingSystems = criteria.filter(c => c.system && !c.met).map(c => c.system);
  const scheduleGap = criteria.some(c => c.feature==='alwaysOn' && !c.met);
  const fitLevel = confirmed.length === requestedCount && !missingSystems.length && !scheduleGap && score>=70 ? 'best' :
    confirmed.length && confirmed.length + nearby.length === requestedCount ? 'good' : 'partial';
  const whyList = [...confirmed.map(c => c.label), ...nearby.map(c => 'Смежный опыт · ' + c.partialLabel)];
  const relevant = [...confirmed,...nearby];
  const primary = relevant.find(c=>c.detail) || relevant[0];
  const summary = primary.detail || (primary.met ? taskHelp[primary.id] || profile.task :
    relatedHelp[primary.id] || 'У компании есть опыт по части задачи · ' + primary.partialLabel + '.');
  const verifyPoints = [];
  if (missingSystems.length) verifyPoints.push('Сможете показать работу с тем, чем мы пользуемся (' + missingSystems.join(', ') + ')?');
  if (scheduleGap)
    verifyPoints.push('Как помощник будет работать ночью и в выходные? Кто заметит сбой и восстановит работу?');
  for (const c of [...tasks.filter(c => !c.met), ...confirmed]) {
    const point = c.question || firstCall[c.id] || (c.met ? '' : 'Сможете взять на себя направление «' + c.label.toLowerCase() + '»?');
    if (point) verifyPoints.push(point);
  }
  if (!verifyPoints.length) verifyPoints.push('Можно посмотреть похожий пример и обсудить, что войдёт в пробный запуск?');
  return {fitLevel, fitLabel:fitLabels[fitLevel], plainSummary:summary, whyList, verifyPoints};
}

function selectionCriteria(brief, needIds, {refused = [], refusedTopics = [], context = ''} = {}) {
  const request = [brief.problem,brief.goal,context].join('\n');
  const constraints = [request,brief.tools].join('\n');
  const excluded = [...new Set([...refused, ...excludedSystems(constraints)])];
  const refusedDirections=[...refusedTopics,...excludedTopics(constraints)];
  const rejected = unavailableTopics(request,excluded,refusedDirections);
  const ids = needIds ?? detectTopics(request,{refused:excluded,refusedTopics:refusedDirections});
  const industry = industryFor(brief.business) || industryFor(request);
  const scope=requestScope(currentWorkText(withoutPrivatePlaceholders(request)));
  const taskText=scope.groups.flat().join('. ');
  const calls=ids.includes('voice') ? callDirection(request,excluded) : 'general';
  if (calls==='none') rejected.add('voice');
  const requested = topics.filter(t => ids.includes(t.id) && !rejected.has(t.id));
  const intent={calls,noSite:excluded.includes(productionSite),
    confirmOrder:['out','both'].includes(calls) && confirmsOrder(taskText)};
  const activeNeedIds=requested.map(t=>t.id);
  const systems = requiredSystems(scope,brief.tools,new Set(excluded),activeNeedIds);
  const requireAlwaysOn = alwaysOn.test(taskText) && activeNeedIds.some(id=>['knowledge','messages','voice'].includes(id));
  const refusedEvidence=integrations.filter(([label])=>excluded.includes(label)).map(([,pattern])=>pattern);
  const allowed=text=>!refusedEvidence.some(pattern=>pattern.test(text));
  // A separate demand forecast should neither certify a stock system as a
  // predictor nor suppress a requested phone or mail service.
  const supporting=scope.groups.flat().filter(c=>!activeNeedIds.length || activeNeedIds.includes('stock') ||
    !(/спрос|demand/.test(c) && /прогноз|forecast/.test(c)));
  const semantic=serviceSearch(supporting,{excluded,rejected,allowed:doc=>
    members.some(c=>c.id===doc.companyId) && allowed(fold(doc.text)) &&
    (requested.length ? doc.topicIds.some(id=>activeNeedIds.includes(id)) : !ids.length) &&
    !(doc.serviceId==='m3-voice' && calls==='out') && !(doc.serviceId==='m3-outbound' && calls==='in')});
  return {excluded,rejected,requested,industry,taskText,activeNeedIds,systems,requireAlwaysOn,intent,semantic,allowed};
}

export const semanticContext = (brief,needs,options)=>selectionCriteria(brief,needs,options).semantic;

export function briefCriteriaKey(brief,options) {
  const {excluded,rejected,industry,taskText,activeNeedIds,systems,requireAlwaysOn,intent,semantic}=selectionCriteria(brief,undefined,options);
  return JSON.stringify([activeNeedIds,intent,systems.map(([name])=>name),[...excluded].sort(),[...rejected].sort(),
    semantic.services.map(doc=>[doc.serviceId,doc.unverifiedAI]),semantic.diagnostic?.id,semantic.requirement,
    industry?.[0],requireAlwaysOn,activeNeedIds.includes('learning') && medicalWork.test(taskText+' '+fold(brief.business))]);
}

// A service without a matching rubric has no denominator for a percentage.
export function relatedServices(services) {
  const found=new Map();
  for (const doc of services) {
    const company=members.find(c=>c.id===doc.companyId);
    if (!company || found.has(company.id)) continue;
    const criterion={id:'semantic',label:doc.name,weight:5,met:false,partial:true,
      partialLabel:'похожая услуга, применимость нужно проверить',source:serviceSource(doc)};
    found.set(company.id,{...publicProfile(company),task:doc.summary,criteria:[criterion],
      score:null,earned:0,total:0,matchMethod:'dictionary',coverage:'partial',
      fitLevel:'partial',fitLabel:fitLabels.partial,plainSummary:serviceExplanation(doc),
      whyList:[doc.name],verifyPoints:['Сможете показать работу на нашем примере?',...doc.questions],
      proof:null,reviewCount:0,reviewAverage:null});
  }
  return [...found.values()].slice(0,3);
}

export function rankCompanies(brief, needIds, options) {
  const {excluded,rejected,requested,industry,taskText,activeNeedIds,systems,requireAlwaysOn,intent,semantic,allowed}=selectionCriteria(brief,needIds,options);
  if (!requested.length) {
    const facts=diagnose(taskText);
    return facts.mail || facts.pbx || semantic.diagnostic ? [] : relatedServices(semantic.services);
  }
  const contextText = [taskText,fold(brief.business)].join(' ');
  const terms = searchTerms(contextText);
  const results = [];
  for (const company of members) {
    if (company.id==='m10' && excluded.includes('1С')) continue;
    const records = sources(company).filter(r => allowed(r.normalized));
    const selected=semantic.services.filter(doc=>doc.companyId===company.id);
    const criteria = requested.map(t => {
      const base=topicCriterion(company,records,terms,contextText,activeNeedIds,t,rejected,intent);
      // Supplying equipment or an on-site queue is not proof of these capabilities.
      if(base.met&&t.id==='network'&&networkFault(taskText))return {...base,met:false,partial:true,
        partialLabel:'сетевое оборудование или подключение',
        detail:'У компании есть опыт работы с сетями. Диагностику обрывов действующего подключения нужно подтвердить.',
        question:'Можете локализовать обрывы между устройством, локальной сетью и линией провайдера и показать результаты замеров?'};
      if(base.met&&t.id==='queue'&&slotBooking(taskText))return {...base,met:false,partial:true,
        partialLabel:'электронная очередь',detail:'Подтверждён опыт с электронной очередью. Предварительную запись на время и выдачу талона нужно проверить.',
        question:'Покажете бронирование свободного времени, выдачу талона и защиту от двойной записи?'};
      const doc=selected.find(service=>service.topicIds.includes(t.id));
      if (!doc) return base;
      if (doc.unverifiedAI) return {...base,met:false,partial:true,source:serviceSource(doc),
        partialLabel:'использование ИИ не подтверждено',detail:serviceExplanation(doc),
        question:'Какие шаги выполняет ИИ и как сотрудник сможет проверить результат?'};
      // Keep specialized evidence for a particular direction of a call or
      // mail product. Search relevance is never added to the earned points.
      if (base.detail && base.source) return {...base,source:{...base.source,serviceId:doc.serviceId}};
      return {...base,source:serviceSource(doc),detail:serviceExplanation(doc),
        met:!base.partial,partial:Boolean(base.partial)};
    });
    if (!criteria.some(c => c.met || c.partial)) continue;
    if (!semantic.supports(fold(criteria.map(c=>c.source?.text).join(' ')))) continue;
    for (const [label, pattern, systemKey] of systems) {
      const source = bestRecord(records,pattern,terms)?.source;
      criteria.push({label: 'Подключение · ' + label, system:label, systemKey, weight:2, met:Boolean(source), source});
    }
    if (requireAlwaysOn) {
      const source = bestRecord(records,alwaysOn,terms)?.source;
      criteria.push({label:'Круглосуточная работа', feature:'alwaysOn', weight:2, met:Boolean(source), source});
    }
    if (industry) {
      const [id,name,requestPattern,evidencePattern=requestPattern] = industry;
      const source = records.find(r => r.context && evidencePattern.test(r.normalized))?.source;
      criteria.push({label: 'Опыт в отрасли «' + name + '»', industryKey:'industry'+id, weight:2, met:Boolean(source), source});
    }
    const covered = requested.filter((t, i) => criteria[i].met);
    const evidence = company.evidence.map(item => {
      const description = fold(item.project + '. ' + item.summary);
      return {item, relevance:allowed(description) ? covered.filter(t=>evidenceFor(t,intent.calls).test(description)).length : 0};
    }).filter(e => e.relevance > 0).sort((a, b) => b.relevance - a.relevance);
    criteria.push({label: 'Опубликован похожий проект или отзыв', feature:'publishedProject', weight:2, met:Boolean(evidence.length)});
    const earned = criteria.reduce((n, c) => n + (c.met ? c.weight : c.partial ? 2 : 0), 0);
    const total = criteria.reduce((n, c) => n + c.weight, 0);
    const reviews = evidence.map(e => e.item).filter(e => ['organization_review', 'user_review'].includes(e.type));
    const scored = reviews.filter(e => Number.isFinite(e.rating) && e.rating_scale_max === 5);
    const reviewAverage = scored.length ? scored.reduce((sum, e) => sum + e.rating, 0) / scored.length : null;
    const profile=publicProfile(company);
    const mail=criteria.find(c=>c.id==='mail' && (c.met || c.partial));
    if (mail) {
      profile.note=mail.met
        ? 'Для проверки возьмите две обезличенные цепочки писем с одинаковой темой. Убедитесь, что сотрудник находит последнюю договорённость с нужным клиентом.'
        : 'Задайте вопрос своими словами и попросите показать исходное письмо. Проверьте, что сотрудник видит только доступную ему переписку.';
      if (requested.length===1) profile.task=mail.detail;
    }
    const proof=evidence[0]?.item;
    const score = Math.round(100 * earned / total);
    const card = {...profile, criteria, score, earned, total,
      proof:proof ? {...proof,source_url:companySite(proof.source_url)} : null, reviewCount: reviews.length, reviewAverage,
      ...explainMatch(profile,criteria,requested.length,score)};
    results.push({card, affinity:selected[0]?.relevance || 0, lexical:lexicalRelevance(records,terms)});
  }
  const specific=requested.length===1 && semantic.services.length>0;
  return results.sort(({card:a,affinity:ah,lexical:al}, {card:b,affinity:bh,lexical:bl}) =>
    (specific && (Number(b.criteria[0].met)-Number(a.criteria[0].met) || bh-ah)) || b.earned - a.earned || bh-ah || bl - al
    || Number(b.reviewCount > 0) - Number(a.reviewCount > 0)
    || (b.reviewAverage ?? 0) - (a.reviewAverage ?? 0) || a.name.localeCompare(b.name, 'ru')).slice(0,options?.allCandidates?members.length:5).map(result => result.card);
}
