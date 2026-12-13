import {readFileSync} from 'node:fs';
import {documents} from './knowledge.mjs';
import {fold} from './language.mjs';
import {paymentCase} from './investigation.mjs';
import {provider,regionalServices} from './providers.mjs';
import {solutionForProvider} from './regional-matching.mjs';
import {mentionedIds} from './company-choice.mjs';

// Prices are reviewed independently of semantic search. A budget field, case
// outcome or inferred service must never turn into a quote for a client.
const catalog=JSON.parse(readFileSync(new URL('../data/service-prices.json',import.meta.url),'utf8'));
const byId=new Map(documents.map(d=>[d.serviceId,d]));
const residence={companyId:'m18',serviceId:'m18-residency',name:'Размещение производства в технопарке',
  url:'https://technopark-krd.ru/',summary:'После одобрения заявки компания может выбрать свободное помещение. Условия аренды обсуждаются индивидуально.'};
const prices=new Map();
const checked=Date.parse(catalog.reviewed+'T00:00:00Z');
const verifiedLink=(doc,url)=>{
  const link=new URL(url);
  if(link.protocol!=='https:'||link.origin!==new URL(doc.url).origin||link.username||link.password)
    throw Error('Проверьте источник услуги '+doc.serviceId);
  return link.href;
};
for(const [id,url] of Object.entries(catalog.sources))verifiedLink(byId.get(id),url);
for(const rate of catalog.rates)for(const id of rate.serviceIds){
  const doc=byId.get(id);
  if(!doc||doc.companyId!==rate.companyId||prices.has(id)||!rate.items.length||
      rate.items.some(([label,amount])=>!label||!Number.isSafeInteger(amount)||amount<=0)||
      verifiedLink(doc,rate.source)!==(catalog.sources[id]||doc.url))
    throw Error('Проверьте привязку цены к услуге '+id);
  prices.set(id,rate);
}
const money=n=>new Intl.NumberFormat('ru-RU').format(n).replace(/\s/g,' ')+' ₽';
const displayRates=rate=>rate.items.map(([label,amount,unit,prefix])=>
  ({label,value:[prefix,money(amount),unit].filter(Boolean).join(' ')}));
export function pricing(id,now=Date.now()){
  const rate=prices.get(id);
  if(!rate||!(now>=checked&&now-checked<90*86400000))return null;
  const work=catalog.work;
  const extra=rate.companyId===work.companyId&&work.serviceIds.includes(id);
  return {checked:catalog.reviewed,items:displayRates(rate),note:rate.note,
    work:extra?{items:displayRates(work),note:work.note,source:verifiedLink(byId.get(id),work.source)}:null};
}

const plans={
  reports:['Согласуйте шаблон отчёта и источники для каждого показателя. Программа рассчитает итоговые суммы, а ИИ поможет подготовить пояснения.','Сверьте готовый отчёт с контрольным примером и проверьте, как обрабатываются пропуски в данных.'],
  voice:['Взять записи типовых обращений и составить сценарий звонка. Помощник соберёт данные, а нестандартный вопрос передаст сотруднику.','Проверьте, что по звонку появилась одна правильная запись или задача на обратный звонок.'],
  outgoing:['Собрать список записей для подтверждения и договориться, как фиксировать перенос и отказ.','Проверьте подтверждение, перенос и случай, когда клиент не ответил.'],
  crm:['Пройти путь одной заявки от источника до ответственного. Настроить создание карточки и контроль пропущенных обращений.','Отправьте повторную заявку и проверьте, что менеджер получил задачу без дубля.'],
  knowledge:['Собрать проверенные инструкции. Ассистент сможет искать ответ в них и передавать сотруднику вопросы без источника.','Проверьте ответ по инструкции и один вопрос, ответа на который в ней нет.'],
  documents:['Описать путь документа до согласования. Сначала проверить на копии, как работают роли и возврат на исправление.','Проследите, кому поступил документ и как сохранились замечания.'],
  documentData:['На нескольких разных документах выделить нужные поля. Проверять суммы и реквизиты до записи в рабочую систему.','Сверьте каждое поле с оригиналом и проверьте, что сомнительное значение попадает на ручную проверку.'],
  stock:['Сопоставить приходы, продажи и возвраты по одному товару за период. Вывести операции, по которым остаток расходится.','Сравните расчёт с фактическим остатком и найдите исходную операцию для каждой разницы.'],
  web:['Пройти с клиентом один путь от страницы до целевого действия. Собрать прототип и проверить передачу данных.','Проверьте, что контрольное обращение дошло до сотрудника со всеми полями.'],
  learning:['Выбрать рабочую операцию, дать сотрудникам пример и отработать её на практике.','Дайте новый пример без подсказок и сравните результат с образцом.'],
  booking:['Проверить свободный интервал, запись и перенос на копии расписания.','Проверьте, что старый интервал освободился, а новый занят один раз.'],
  network:['Определить зону подключения, число пользователей и условия доступа. Проверить подключение в одной точке.','Проверьте доступ на нескольких устройствах в часы нагрузки.'],
  mail:['Выбрать несколько рабочих писем и проверить поиск по отправителю, теме и связанному документу.','Сравните найденные письма с заранее известным набором.'],
  video:['Выбрать одну зону наблюдения и описать, какие события важны сотруднику. Проверить на тестовой записи.','Проверьте, можно ли найти нужный фрагмент и отличить событие от похожего случая.'],
};
const cashPlans={
  order:['На одном заказе сопоставить выручку с прямыми затратами по статьям. Вывести маржу и пропущенные расходы.','Сверьте каждую строку с документом и пересчитайте маржу вручную.'],
  cash:['Сверить начальный остаток, поступления и выплаты за один период. Отдельно показать операции без привязки.','Сравните расчётный остаток с фактическим и проверьте каждую разницу.'],
  costs:['Сгруппировать выплаты по статьям и отдельно показать операции без категории.','Сумма статей вместе с неразобранными операциями должна совпасть с исходным списком.'],
  unpaid:['Связать отгрузки с поступлениями, отдельно отметить частичную оплату и долги.','Проверьте на оплаченном и неоплаченном заказе, что задолженность рассчитана верно.'],
  stock:plans.stock,
};
const textOf=b=>fold([b.problem,b.goal,b.tools].filter(Boolean).join(' '));
const outgoing=text=>/обзвон|исходящ|напомн|подтвер[дж].{0,15}(?:визит|запис)/u.test(text)&&!/входящ|не могут дозвониться|пропускаем [\d ]*звон/u.test(text);
export function analyze(state,brief=state.brief){
  const gap=paymentCase(state);
  if(gap)return {
    situation:'Сумма в CRM расходится с оплатой покупателя.'+(gap.example?' Сначала проверьте заказы '+gap.example+'.':''),
    action:'Свяжите выгрузки заказов и платежей по номеру заказа. Сравните оплату с полем оплаты в CRM. Отдельно отметьте возвраты и частичные платежи. Затраты учитывайте при расчёте прибыли.',
    automation:'Разницу сумм считает программа. ИИ может сгруппировать спорные строки и подготовить пояснения для сотрудника.',
    check:'На одном верном и одном спорном заказе проверьте суммы, разницу и переход к исходным строкам. Причина расхождения пока неизвестна.',
    gap:true
  };
  const problem=brief.problem||'';
  const need=state.needs?.find(id=>plans[id]);
  const text=textOf(brief);
  const key=need==='voice'&&outgoing(text)?'outgoing':need==='knowledge'&&/отчетност|подготов.{0,18}отчет/u.test(text)?'reports':need;
  const [action,check]=cashPlans[state.inquiry?.focus]||plans[key]||[
    'Возьмите один обезличенный пример. Зафиксируйте, что сотрудник получает на входе, где возникает затруднение и какой результат нужен.',
    'Сравните результат на обычном случае и на исключении с ручной проверкой сотрудника.'
  ];
  const goal=brief.goal&&!/уточним с исполнителем|пока не знаю/iu.test(brief.goal)?brief.goal:'';
  return {situation:problem,goal:goal!==problem?goal:'',action,check};
}

// Prefer the exact service attached by the matcher. Only use a topic fallback
// if it identifies a single published service of the selected company.
function evidence(match,state){
  if(match.id===residence.companyId)return residence;
  const criteria=(match.criteria||[]).filter(c=>c.id&&(c.met||c.partial));
  const text=textOf(state.brief);
  const own=documents.filter(d=>d.companyId===match.id);
  const ids=new Set(criteria.map(c=>c.id));
  const exact=criteria.map(c=>own.find(d=>d.serviceId===c.source?.serviceId)).filter(Boolean);
  if(exact.length)return exact[0];
  if(match.id==='m15'&&ids.has('crm'))return byId.get('m15-crm');
  if(match.id==='m11'&&ids.has('knowledge')&&/отчетност|подготов.{0,18}отчет/u.test(text))return byId.get('m11-reports');
  if(match.id==='m11'&&ids.has('knowledge')&&/подбор.{0,20}продукт/u.test(text))return byId.get('m11-rag');
  if(match.id==='m3'&&ids.has('voice'))return byId.get(outgoing(text)?'m3-outbound':'m3-voice');
  if(match.id==='m11'&&ids.has('knowledge')&&/поддержк|баз[аеуы] знан|вопрос|отве[тч]/u.test(text))return byId.get('m11-support');
  if(match.id==='m10'&&ids.has('accounting')&&/торгов|склад|остатк|продаж|магазин/u.test(text))return byId.get('m10-trade');
  if(match.id==='m10'&&ids.has('pbx'))return byId.get('m10-telephony');
  const possible=own.filter(d=>d.topicIds.some(key=>ids.has(key)));
  return possible.length===1?possible[0]:null;
}
function describe(doc,brief={}){
  const id=doc.serviceId;
  const source=id==='m15-crm'&&/amocrm|амо ?срм/u.test(textOf(brief))?
    'https://convertme.ru/services/vnedrenie-i-soprovozhdenie-amocrm/':catalog.sources[id]||doc.url;
  const rate=pricing(id);
  const scope=rate?rate.note:id==='m12-neurodoc'?'В карточке и при оформлении указаны разные суммы. Уточните стоимость лицензии у компании.':
    id==='m18-residency'?'Запросите условия аренды для нужной площади и срока.':
    'Подтверждённой цены на вашу задачу нет. Попросите отдельно оценить первый этап, внедрение и поддержку.';
  return {serviceId:id,title:doc.name,kind:doc.verification==='published_case'?'Пример проекта':'Услуга компании',
    fact:doc.summary,source:verifiedLink(doc,source),indexed:['m1-training','dk-alpa-web'].includes(id),scope,rate};
}
export function companyServices(companyId){
  return [...documents,residence].filter(doc=>doc.companyId===companyId).map(doc=>describe(doc))
    .concat(regionalServices(companyId).map(({topics,companyId,...item})=>item));
}
export function solution(match,state,analysis){
  const regional=solutionForProvider(match);
  if(regional)return regional;
  if(match.matchMethod==='requested')return {step:match.verifyPoints[0],source:match.profileUrl,scope:'Для этой задачи услуга и цена не подтверждены. Сначала уточните, сможет ли компания взяться за работу.'};
  const related=match.criteria?.find(c=>c.partial&&['network','queue'].includes(c.id)&&c.question);
  if(related)return {step:related.question,scope:related.detail};
  const doc=evidence(match,state);
  if(!doc)return {step:match.verifyPoints?.[0]||analysis.check,
    scope:'В каталоге есть совпадение по профилю. Подходящую услугу и её стоимость нужно подтвердить у компании.'};
  const id=doc.serviceId;
  if(state.dossier?.kind==='orders')return {...describe(doc,state.brief),step:match.verifyPoints[0]};
  if(state.dossier?.kind==='cash')return {...describe(doc,state.brief),step:'Попросите воспроизвести расхождение на двух обезличенных выгрузках и показать его причину по исходным строкам.'};
  const paymentSteps={
    'm15-crm':'Уточните версию CRM. Попросите проверить, в какое поле попадает сумма и не меняется ли она при передаче из платёжной системы.',
    'm11-reports':'Предложите проверить отчёт на двух выгрузках. Попросите показать, из каких строк взята каждая сумма. Совместимость с вашей CRM нужно проверить.',
  };
  const specific={
    'm11-reports':'Передайте обезличенную выгрузку и пример готового отчёта. Попросите показать, из каких строк собран каждый итог.',
    'm3-voice':'Попросите проиграть тестовый звонок и показать, как сохраняются данные клиента и запрос на обратный звонок.',
    'm3-outbound':'Проверьте на тестовой записи, как обрабатываются подтверждение, перенос и отказ.',
    'm11-support':'Дайте одну инструкцию и два вопроса. В первом ответе проверьте ссылку на нужный пункт, во втором — передачу вопроса сотруднику.',
    'm15-crm':'Попросите провести тестовую заявку по воронке и показать, как назначается ответственный.',
    'm10-trade':'Попросите показать движение одного товара от поступления до продажи в вашей конфигурации 1С.',
    'm10-ecm':'Проверьте согласование одного документа с возвратом автору на исправление.',
    'dk-avanta-wifi':'Проверьте подключение гостя к сети и условия размещения оборудования на одной площадке.',
  };
  return {...describe(doc,state.brief),step:(analysis.gap&&paymentSteps[id])||specific[id]||match.verifyPoints?.[0]||analysis.check};
}

export function supplierReply(state,matches,question){
  const q=fold(question);
  if(state.language!=='ru'||/вместо|теперь (?:нуже|нужна|нужно)|другая задача|новая задача|не нужен|откаж|не хотим/u.test(q))return null;
  const price=/(?:сколько.{0,30}сто(?:ит|ят|ить)|во сколько|сколько.{0,20}(?:обойд|заплат)|почем|стоимост|(?:^| )цен[уаые]|прайс|тариф|смет[ауы]|расценк)/u.test(q)
    &&!/по прайсу|прайс[ -]?лист|цен[уы] товар|сравн.{0,16}цен[уы] поставщик/u.test(q);
  const ids=mentionedIds(question);
  const named=ids.map(provider).filter(Boolean);
  const detail=/что .{0,30}(?:предлага|дела|уме)|какие услуги|как (?:это |они |вы )?(?:решат|решить|помогут|поможет)|разбор (?:задач|тз|бриф)|как (?:вы )?предлагаете реш|что (?:за |умеет )?компани|расскажи.{0,22}(?:компани|услуг)|чем (?:они |он[аи] )?(?:помогут|занимают)|почему (?:именно|эти|выбра|подход)/u.test(q)||
    named.length&&/почему|подробн|расскаж|помож|предлага|решени|услуг|уме[ею]т|занима/u.test(q);
  if(!price&&!detail)return null;
  if(state.privateTest)return 'Это тестовая компания. У неё нет подтверждённых услуг или прайса. '+analyze(state).action;
  if(!matches.length)return price?'Для этой задачи пока нет подтверждённой цены. Уточните объём работ у исполнителя.':null;
  const selected=matches.filter(m=>named.some(n=>n.id===m.id));
  if(named.length&&!selected.length)return 'Этой компании нет в текущем подборе. Подтверждённого предложения по вашей задаче у меня нет.';
  const plan=analyze(state);
  const lines=(selected.length?selected:matches).slice(0,5).map(m=>{
    const item=solution(m,state,plan);
    const amounts=item.rate&&[...item.rate.items,...(item.rate.work?.items||[])].map(r=>r.label+' — '+r.value).join('. ');
    return '«'+m.name+'» — '+(price?
      (amounts?amounts+'. ':item.title?item.title+'. ':'')+item.scope+(item.rate?.work?' '+item.rate.work.note:''):
      (item.fact||(m.matchMethod==='requested'?m.plainSummary+' '+m.task:item.scope))+' '+item.step);
  });
  return (price?'Стоимость проекта согласуйте отдельно с исполнителем.':plan.action)+'\n\n'+lines.join('\n\n');
}
