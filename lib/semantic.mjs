import {documents} from './knowledge.mjs';
import {scanClauses} from './dictionary.mjs';
import {fold,positiveClauseGroups,withoutPrivatePlaceholders} from './language.mjs';

const byId = new Map(documents.map(doc=>[doc.serviceId,doc]));
const aiRequest = /(?<![\p{L}\d])(?:ии|ai|llm|ml)(?![\p{L}\d])|нейросет|искусственн[а-я]* интеллект|machine learning/iu;

// Services without a topic still need to honour a later cancellation.
const serviceObjects = [
  ['m11-reports',/отчет|сводк/], ['m6-inspection',/обследован/],
  ['m11-copilot',/ревью|анализ код/], ['m19-poe',/\bpoe\b|пое[- ]инжектор/],
  ['m8-driver-training',/автодром|экзамен/],
];
export const declinedServices=clause=>serviceObjects.filter(([,test])=>test.test(clause)).map(([id])=>id);

// These are narrower than the catalogue topics. A general website, BIM service,
// training simulator or surveillance system is insufficient evidence.
const specificRequirements = [
  [/макет|баннер|верстк|figma|фигм/, /провер|ошиб|вычит|опечат|сверк|брендбук/, 'проверки макетов'],
  [/bim|бим|building information model/, /генер|эскиз|generat/, 'генерации BIM-модели по эскизу'],
  [/пациент|симптом|patient|symptom/, /диагноз|diagnos/, 'постановки диагноза пациенту'],
  [/царап|дефект|брак|defect|scratch/, /фото|изображ|камер|видео|image|photo|camera/, 'поиска дефектов на изображениях'],
  [/спрос|demand/, /прогноз|forecast/, 'прогноза спроса','S10'],
];

export function serviceSearch(clauses,{excluded=[],rejected=new Set(),allowed=()=>true}={}) {
  const {hits,diagnostic}=scanClauses(clauses);
  const required=specificRequirements.filter(([a,b,,id])=>!rejected.has(id) && clauses.some(c=>a.test(c) && b.test(c)));
  const supports=evidence=>required.every(([a,b])=>a.test(evidence) && b.test(evidence));
  const services=[];
  for (const {id,score,clause} of hits) {
    const doc=byId.get(id);
    if (!doc || rejected.has(id) || !allowed(doc) || !supports(fold(doc.text))) continue;
    if (doc.topicIds.length && doc.topicIds.every(topic=>rejected.has(topic))) continue;
    if (doc.companyId==='m10' && excluded.includes('1С')) continue;
    if (id==='m3-outbound' && excluded.includes('Исходящие звонки')) continue;
    if (id==='m3-voice' && excluded.includes('Входящие звонки')) continue;
    if (id==='m10-telephony' && excluded.includes('Телефония')) continue;
    const unverifiedAI=doc.aiStatus!=='explicit' && aiRequest.test(clause) && !/без ии|без нейросет/.test(clause);
    services.push({...doc,relevance:score,clause,unverifiedAI});
  }
  return {services,diagnostic,supports,requirement:required[0]?.[2]};
}

export function retrieveServices(query,limit=5) {
  const clauses=positiveClauseGroups(withoutPrivatePlaceholders(query)).flat();
  return serviceSearch(clauses).services.slice(0,limit);
}

export function serviceSource(doc) {
  return {serviceId:doc.serviceId, text:doc.text, url:doc.url, verification:doc.verification};
}

// Plain language for the most common questions. The source in the card
// retains the original catalogue wording and the provider's link.
const summaries = {
  'm3-voice':'Голосовой помощник принимает входящие звонки, записывает клиентов и подтверждает визиты.',
  'm3-outbound':'Можно автоматически обзванивать клиентов, напоминать о визите и переносить запись.',
  'm10-trade':'Компания внедряет торговый учёт на базе 1С. Попросите показать, как сверить остатки по одной группе товаров.',
  'm15-crm':'Компания внедряет и сопровождает CRM, в том числе Битрикс24 и amoCRM.',
  'm17-video':'Система анализирует видео с камер и помогает контролировать использование средств защиты. Проверьте, как она распознаёт нарушения на вашем объекте.',
  'm11-reports':'В опубликованном примере ИИ-ассистент собирает и анализирует данные, готовит текст и графики для отчёта.',
  'm6-inspection':'Специалисты обследуют здание и готовят отчёт о его техническом состоянии.',
  'm2-it-outsourcing':'Компания может взять на себя ИТ-поддержку удалённо или с выездом на площадку.',
};
export function serviceExplanation(doc) {
  const qualifier=doc.evidenceScope==='group' ? ' Уточните, какая компания группы возьмёт проект.' : '';
  const ai=doc.unverifiedAI ? ' Применение ИИ для этой задачи нужно подтвердить у исполнителя.' : '';
  return (summaries[doc.serviceId] || doc.summary) + qualifier + ai;
}

const guidance = {
  'm3-voice':'Голосовой помощник может принять входящий звонок и записать клиента, когда администратор занят.',
  'm3-outbound':'Можно настроить исходящий обзвон, чтобы напоминать о визитах и переносить запись.',
  'm10-trade':'Для сверки остатков можно сравнивать фактическое количество товаров с данными учёта. Начать стоит с позиций, по которым часто возникают расхождения.',
  'm15-crm':'В CRM можно собрать обращения клиентов и отслеживать, по каким из них менеджеру пора связаться с клиентом.',
  'm17-video':'Видеоаналитика может помочь контролировать, носят ли сотрудники средства защиты. Точность стоит проверить на записях с ваших камер.',
  'm11-reports':'Сбор данных для сводки можно автоматизировать. Для проверки пригодятся исходные файлы и отчёт, составленный вручную.',
  'm6-inspection':'Для оценки состояния здания в каталоге есть услуга технического обследования с подготовкой отчёта.',
  'm4-mes':'Система управления производством помогает отслеживать выпуск продукции. На демонстрации стоит проверить, как видна выработка за смену.',
  'm2-it-outsourcing':'Поддержку рабочих мест можно передать внешней ИТ-команде. Стоит разделить задачи, которые можно решать удалённо, и те, где нужен выезд.',
};
export function serviceReplyText(doc) {
  const reply=guidance[doc.serviceId] || 'В каталоге есть подходящее направление «'+doc.name+'».';
  return doc.unverifiedAI ? reply+' Использование ИИ в этой услуге пока не подтверждено.' : reply;
}
