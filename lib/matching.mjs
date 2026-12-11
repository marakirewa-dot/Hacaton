import { readFileSync } from 'node:fs';
import { brands } from './brands.mjs';
import {fold, intlIntent, diagnose, clausesOf, negative} from './language.mjs';

const directory = JSON.parse(readFileSync(new URL('../data/contractors.json', import.meta.url), 'utf8'));
export const profiles = directory.companies;
export const members = directory.companies.filter(company =>
  ['landing_member', 'directory_member'].includes(company.listing_category));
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
  const {kind}=diagnose(text);
  if (kind && kind!=='mail') return false;
  if (kind==='mail' && !negative.test(fold(text)) && !mailExclusion.test(normalize(text))) return true;
  return normalize(text).replace(/\[почта\]/gu,' ').split(/[.!?;,\n]|\s+(?:но|зато|а)\s+/u).some(part =>
    mailSubject.test(part) && mailAction.test(part) && !mailExclusion.test(part) &&
    !/не (?:нуж[еннаоы]+|требуется|интересует|хотим|хочу)|отказ(?:ались|ываемся|аться) от/u.test(part));
}

// Each topic has a customer vocabulary and a separate vocabulary for evidence in a profile.
const definitions = [
  ['mailServer','Почтовые серверы и доставка почты', null, /почтовые серверы/],
  ['mailRouting','Назначение ответственных и контроль ответов', null, /назначение ответственных за письма/],
  ['pbx','Настройка и обслуживание АТС', null, /настройка атс|обслуживание атс/],
  ['mes','Управление выпуском продукции в цехе', null, /manufacturing execution system/],
  ['mail', 'Поиск и разбор входящих писем', {test:isMailTask}, /(?:поиск|сортировка|обработка|разбор) (?:по )?(?:входящих |электронных )?писем|обработка (?:входящей |электронной )?почты/],
  ['stock', 'Учёт товаров и остатков', /остатк|инвентаризац|пересорт|учет.{0,15}товар|складск.{0,15}учет|товар.{0,18}(склад|налич)|накладн|номенклатур/, /учет товаров|отраслевой учет|номенклатур|складск.{0,12}учет/],
  ['documents', 'Согласование документов', /договор|документооборот|согласовани.{0,12}докумен|эдо|свер.{0,20}(предложени|кп)|бумажн.{0,10}докумен/, /учет договор|согласование договор|документооборот|договоры и поручения|учет документов|эдо/],
  ['voice', 'Звонки и запись клиентов', /звон[ко]|звонят|звонить|обзвон|телефони|голосов.{0,12}(бот|помощник|ассистент)|не дозв|запис.{0,14}(прием|телефон)/, /голосов.{0,15}(бот|сценарий|помощник)|обработку звонков|запись по телефону|контакт-центр/],
  ['crm', 'Учёт заявок в CRM', /заявк|запросы клиентов|обращения клиентов|лиды|лидов|crm|црм|битрикс|воронк.{0,12}продаж/, /crm|битрикс24|привлечение обращений/],
  ['knowledge', 'Ответы по базе знаний', /баз[аеуы] знани|одни и те же вопрос|(?:одинаков|типов|часты).{0,12}вопрос|чат.?бот|ии.ассистент|рекомендательн|семантическ.{0,10}поиск|ответ.{0,18}по инструкци/, /баз[аеуы] знани|rag|рекомендательн|ассистент поддержки|семантическ.{0,10}поиск/],
  ['web', 'Сайт или личный кабинет', /сайт|интернет.?магазин|личн.{0,6}кабинет|веб.?разработ|веб.?сервис|веб.?продукт|веб.?платформ|портал для клиент/, /сайт|веб.?разработ|личн.{0,6}кабинет|веб.?платформ|веб.?сервис|клиентских single page|веб.?продукт/],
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
  ['housing', 'Расчёты и сервисы ЖКХ', /лицевы[хе] счет|гис жкх|квартплат|начислени.{0,14}(жител|платеж)|квитанци|портал.{0,10}жкх/, /лицевые счета|гис жкх|жкх платформа|портал для жкх/],
  ['charging', 'Зарядные станции', /зарядн.{0,10}станци|электрозаряд|эзс/, /зарядн.{0,10}станци|электро порт|эзс/],
  ['queue', 'Электронная очередь', /электронн.{0,10}очеред|очеред.{0,20}(?:посетител|талон|клиент|мфц|регистратур|врач|отделени)|(?:мфц|посетител|талон).{0,14}очеред|рабоч.{0,12}мест.{0,8}мфц/, /электронная очередь|очередь мфц/],
  ['hardware', 'Производство электроники', /радиоэлектроник|производств.{0,16}электроник|контрактн.{0,12}производств/, /радиоэлектроник|контрактное производство/],
  ['outsourcing', 'Сопровождение ИТ', /аутсорсинг|сопровождени.{0,12}(инфраструктур|ит)|ит.?поддержк/, /аутсорсинг|сопровождение ит/],
];
export const topics = definitions.map(([id, label, request, evidence]) => ({id, label, request, evidence}));
export const normalize = value => String(value ?? '').toLowerCase().replaceAll('ё', 'е').replace(/1c/g, '1с');
export function detectTopics(text) {
  const all=clausesOf(text);
  const clauses=all.filter(c=>!negative.test(c));
  const ids=new Set();
  for (const clause of clauses) {
    const c=clause.replace(/(?:ведем(?: запись)?|работаем|пользуемся) (?:в )?(?:crm|црм|битрикс\s?24)|(?:crm|црм|битрикс\s?24) (?:у нас )?(?:уже )?есть|(?:already (?:use|have)|using|nutzen|verwenden|utilisons|usamos|utilizamos) (?:a |un |ein |our |le )?crm/g,' ');
    for (const t of topics) if (t.request?.test(c)||intlIntent[t.id]?.test(c)) ids.add(t.id);
  }
  const activeText=clauses.length===all.length ? text : clauses.join(' ');
  return vetTopics(activeText,[...ids]);
}
// Apply constraints to both model suggestions and the fast path, including imported briefs.
export function vetTopics(text, ids) {
  const s=fold(text), facts=diagnose(text);
  const safe=new Set(ids);
  if (facts.mail) {
    if (!/мфц|посетител|visitor|waiting room|salle d.attente|sala de espera|wartezimmer/.test(s)) safe.delete('queue');
    if (facts.kind) {
      for (const key of ['mail','mailServer','mailRouting']) safe.delete(key);
      if (facts.kind!=='unclearMail') safe.add(facts.kind);
      if (!/отдельн.{0,10}сервер|other server|file server|файлов.{0,8}сервер/.test(s)) safe.delete('servers');
      if (!/crm|црм|битрикс|лиды|sales funnel/.test(s)) safe.delete('crm');
      if (!/чат.?бот|faq|chatbot|баз[аеуы] знани|knowledge base/.test(s)) safe.delete('knowledge');
      if (!/договор|документооборот|contracts?/.test(s)) safe.delete('documents');
      if (!/курьер|courier|livreur|repartidor|kurier/.test(s)) safe.delete('delivery');
    }
  }
  if (facts.pbx) {safe.delete('voice');safe.add('pbx');}
  if (!facts.mail && /(?:очеред|queue).{0,14}(?:заяв|звон|задач|сообщ|ticket|task|call)/.test(s))safe.delete('queue');
  if (facts.mes) {safe.delete('factory');safe.add('mes');}
  return topics.filter(t=>safe.has(t.id)).map(t=>t.id);
}

const industries = [
  ['Торговля', /магазин|розниц|ритейл|торговл|продавец/, /ритейл|торговл/],
  ['Фитнес', /фитнес|спортзал/, /фитнес/],
  ['Медицина', /клиник|поликлиник|медицин|больниц|стоматолог/, /медицин|здравоохран/],
  ['Строительство', /застройщик|девелоп|строитель/, /строитель|девелоп|недвижим/],
  ['ЖКХ', /управляющ.{0,8}(компани|организац)|жкх/, /жкх|управляющ/],
  ['Логистика', /логистик|транспортн.{0,12}компани|служб.{0,9}доставк/, /логистик|транспорт/],
  ['Образование', /школ[аеу]|образовани|колледж|учебный центр/, /образовани|обучени/],
  ['Промышленность', /завод|фабрик|производственн.{0,12}предприяти|промышленн/, /промышленн/],
  ['Услуги', /салон|ателье|автосервис|автомо(?:йк|ек)|сфер[ае] услуг/, /услуги|автобизнес/],
  ['Финансы', /банк|кредитн.{0,12}организац/, /банк|финанс/],
  ['Энергетика', /энергетик|энергосет/, /энергетик/],
];
function industryFor(text) { return industries.find(([, pattern]) => pattern.test(normalize(text))); }
export function industryLabel(text) { return industryFor(text)?.[0] ?? ''; }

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
function mailCriterion(company, records, taskText, topic) {
  const declines1C=/(?:без|кроме|without|ohne|sans|sin|не (?:хочу|хотим|нужна|нужен|предлагать|предлагайте))\s+1с|1с.{0,18}не (?:подходит|нужн|предлагать)/u.test(taskText);
  const product=company.id==='m10' && company.skills.includes('1С') && !declines1C;
  const direct=records.find(r=>topic.evidence.test(normalize(r.text)));
  if (product || direct) return {
    source:product ? mailProduct : direct, met:true, partial:false,
    detail:product ? '«Портал-Юг» предлагает «1С:Документооборот». Встроенная почта ищет по тексту писем и вложениям. Уточните, можно ли подключить ваш ящик и сколько будут стоить лицензия и настройка.' : direct.text,
  };
  const semantic=records.find(r=>/семантическ[а-я]* поиск/u.test(normalize(r.text)));
  if (!semantic) return {met:false,partial:false};
  return {met:false,partial:true,partialLabel:'семантический поиск',
    source:{text:semantic.text,url:company.evidence.find(e=>/ассистент поддержки/iu.test(e.project))?.source_url || semantic.url},
    detail:'В каталоге указан поиск по смыслу. Подключение к почте и поиск по старым письмам нужно проверить на демонстрации.'};
}

const sourceCache=new WeakMap();
function sources(company) {
  if (sourceCache.has(company)) return sourceCache.get(company);
  const site = companySite(company.website_url);
  // Keep actual case studies and product documentation. A home page offered
  // in place of a directory is labelled as such, never as independent proof.
  const reference = (text, source) => {
    const url = companySite(source) || site;
    return {text, url, companyHome:Boolean(site && url===site)};
  };
  const entries = [
    reference(company.task),
    ...company.catalog_solutions.map(s => reference(s.name + '. ' + s.task, s.source_url)),
    ...company.skills.map(text => reference(text)),
    ...company.evidence.map(e => reference(e.project, e.source_url)),
  ].map(item=>Object.defineProperty(item,'normalized',{value:normalize(item.text)}));
  sourceCache.set(company,entries);
  return entries;
}

const integrations = [
  ['1С', /1с/], ['Битрикс24', /битрикс\s?24|bitrix\s?24/], ['CRM', /crm|црм|битрикс/], ['Excel', /excel|эксел/],
];
function requiredSystems(brief) {
  const clauses = normalize([brief.problem, brief.goal, brief.tools].join('. ')).split(/[.;\n]/)
    .filter(s => /интегр|связать|сохранить|обмен|выгруз|синхрон|должн.{0,14}работать в/.test(s));
  return integrations.filter(([, pattern]) => clauses.some(s => pattern.test(s)));
}

export function rankCompanies(brief, needIds) {
  const requested = topics.filter(t => needIds.includes(t.id));
  if (!requested.length) return [];
  const industry = industryFor(brief.business || brief.problem);
  const systems = requiredSystems(brief);
  const taskText = normalize([brief.problem, brief.business, brief.goal].join(' '));
  const results = [];
  for (const company of members) {
    const records = sources(company);
    const criteria = requested.map(t => {
      if (t.id==='mailServer' && company.id==='m2') return {id:t.id,label:t.label,weight:5,met:false,partial:true,
        partialLabel:'проектирование почтовых серверов',source:{text:'Почтовые серверы',url:'https://itnovation.pro/infrastructure'},
        detail:'В перечне инфраструктурных услуг есть почтовые серверы. Уточните, возьмёт ли компания диагностику доставки писем для вашей системы.'};
      if (t.id==='mes' && company.id==='m4') return {id:t.id,label:t.label,weight:5,met:true,partial:false,
        source:{text:'MES / Manufacturing Execution System',url:'https://atiss.ru/automation'},
        detail:'АТИСС описывает MES для управления производством. Проверьте связь с оборудованием и учётной системой цеха.'};
      if (t.id==='mail') return {id:t.id,label:t.label,weight:5,...mailCriterion(company,records,taskText,t)};
      // These catalog products are vertical solutions. Their feature lists alone
      // do not establish that the vendor develops an arbitrary app or training course.
      const outsideProduct = (company.id === 'm9' && t.id === 'mobile' && !needIds.includes('charging')) ||
        (company.id === 'm12' && t.id === 'learning' && !/медицин|врач|пациент/.test(taskText));
      const source = outsideProduct ? null : records.find(r => t.evidence.test(r.normalized));
      const partial = Boolean(source && t.id === 'crm' && !records.some(r => /битрикс24|привлечение обращений/.test(normalize(r.text))));
      return {id:t.id,label:t.label,weight:5,met:Boolean(source) && !partial,partial,source,
        ...(partial ? {partialLabel:'интеграция с CRM',detail:'У компании есть опыт интеграции с CRM. Возможность вести весь поток заявок нужно уточнить.'} : {})};
    });
    if (!criteria.some(c => c.met || c.partial)) continue;
    for (const [label, pattern] of systems) {
      const source = records.find(r => pattern.test(r.normalized));
      criteria.push({label: 'Работа с ' + label, weight: 2, met: Boolean(source), source});
    }
    if (industry) criteria.push({label: 'Опыт в отрасли «' + industry[0] + '»', weight: 2,
      met: company.industries.some(s => industry[2].test(normalize(s)))});
    const covered = requested.filter((t, i) => criteria[i].met);
    const evidence = company.evidence.map(item => ({
      item, relevance: covered.filter(t => t.evidence.test(normalize(item.project + '. ' + item.summary))).length,
    })).filter(e => e.relevance > 0).sort((a, b) => b.relevance - a.relevance);
    criteria.push({label: 'Опубликован похожий проект или отзыв', weight: 2, met: Boolean(evidence.length)});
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
    results.push({...profile, criteria, score: Math.round(100 * earned / total), earned, total,
      proof:proof ? {...proof,source_url:companySite(proof.source_url)} : null, reviewCount: reviews.length, reviewAverage});
  }
  return results.sort((a, b) => b.earned - a.earned || Number(b.reviewCount > 0) - Number(a.reviewCount > 0)
    || (b.reviewAverage ?? 0) - (a.reviewAverage ?? 0) || a.name.localeCompare(b.name, 'ru')).slice(0, 5);
}
