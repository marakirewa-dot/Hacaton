import {fold,positiveText} from './language.mjs';
import {documents} from './knowledge.mjs';
import {activities,provider,providerProfile,regionalRecords,registration,registryService,publishedServices,searchKey} from './providers.mjs';
import {normalizeRequest,requirement,requestedOperation,sectors,quickPrompt,serviceRequirement,requestedActivity,channels} from './requirements.mjs';

const records=new Map(regionalRecords());
const byCode=new Map();
const byTopic=new Map();
function index(map,key,value){
  const list=map.get(key)||[];
  list.push(value);
  map.set(key,list);
}
for(const [id,row] of records){
  if(row.code)index(byCode,row.code,id);
  for(const item of publishedServices(id))for(const topic of item.topics)index(byTopic,topic,item);
}
const signedServices=new Map(documents.map(doc=>[doc.serviceId,{
  serviceId:doc.serviceId,companyId:doc.companyId,title:doc.name,topics:doc.topicIds,kind:doc.verification==='published_case'?'Пример проекта':'Услуга компании',
  fact:doc.summary,source:doc.url,scope:'Возможность выполнить именно ваше задание, сроки и стоимость уточните у компании.',
}]));
// The same legal entity can already have a service verified by the
// association. Reuse its original proof and refusal ID.
index(byTopic,'buildingInspection',signedServices.get('m6-inspection'));
const serviceTitles=new Map();
for(const item of [...signedServices.values(),...[...records.keys()].flatMap(id=>publishedServices(id))])
  index(serviceTitles,normalizeRequest(item.title),item);
const requestedTitle=value=>{
  const text=normalizeRequest(value);
  return serviceTitles.get(text)||serviceTitles.get(text.replace(/^(?:(?:нам|мне|нуж[а-я]+|требуется|требуются|ищу|найти|заказать|хочу|купить|необходимо|пожалуйста|по) )+/u,''));
};
const unique=items=>[...new Set(items.filter(Boolean))];
const places=new Map();
const towns=[...records.values()].map(row=>row.city).filter(Boolean);
for(const label of unique(towns)){
  if(label==='Краснодарский край')continue;
  const place=searchKey(label.replace(/^(?:г\.|ст-ца|пгт\.|п\.|ст\.|х\.|аул|с\.)\s+/u,''));
  if(place.length<3)continue;
  const last=place.split(' ').at(-1);
  // Only town names, never the region adjective in "Краснодарском крае".
  const basis=place.replace(/(?:ая|ий|ый|а|ь)$/u,'');
  const end=/ая$/u.test(last)?'(?:ая|ой|ую)':/(?:ий|ый)$/u.test(last)?'(?:ий|ый|ом|ем|ого|его|ому)':
    /а$/u.test(last)?'(?:а|у|е|ы|и)':/ь$/u.test(last)?'(?:ь|и|е|я)':/(?:и|о|е|ы|у)$/u.test(last)?'':'(?:[еуа]|ом)?';
  places.set(label,new RegExp('(?:^| )'+basis+end+'(?= |$)','u'));
}
const placesIn=text=>new Set([...places].filter(([,re])=>re.test(text)).map(([label])=>label));
const sectorLookup=new Map(sectors.map(s=>[s.key,s]));
const exceptions=/^(?:стр|для|или|как|всех|форм|част|предприят|услуг|проч|операц|включ|работ|котор|деятельн|обслуживан|связан|торгов|оптов|рознич|производ|област|организац|предоставл|различн|назначен|бизнес|оборудован|товар|продукц|проект|заказ|нуж|друг|средств|подоб|ново|специализир|подрядчик|постав|покуп|приобрет|продаж|материал|систем|компани|требу|объект|издели|обработ|данн|собственн|офис|электронн|строител|изготов|купить|монтаж|ремонт|достав|расход|хранен|подготов|машин|помещ|территор|класс|управлен|состав|информаци|комплекс|здани|сырь|строени|наличи|питани|движени|использован|общег|строит|технич|консультац|пере|получ|готов|специалист)/u;
function termsOf(text){
  return unique(searchKey(text).split(' ').filter(x=>x.length>=5&&!exceptions.test(x)&&!/^\d/u.test(x))
    .map(x=>x.replace(/(?:ыми|ими|ого|ему|ами|ями|ому|ией|ая|ый|ой|ий|ые|ом|ах|ях|ов|ей|ые|ая|ую|ия|ие|ию|ии|ых|ю|ы|и|у|а|е|я|о)$/u,''))
    .filter(x=>x.length>=4));
}
const termIndex=new Map();
for(const [code,label] of Object.entries(activities))for(const term of termsOf(label))index(termIndex,term,code);

// Catch long-tail product names not in the service lexicon. Require a
// distinctive term or several overlapping terms. Common words cannot win.
function activityCodes(text){
  const exact=requestedActivity(text);
  if(exact&&Object.hasOwn(activities,exact))return [exact];
  const scores=new Map();
  for(const term of termsOf(positiveText(text))){
    const codes=termIndex.get(term);
    if(!codes||codes.length>12)continue;
    const weight=term.length>=6&&codes.length<=4?3:1;
    for(const code of codes)scores.set(code,(scores.get(code)||0)+weight);
  }
  const best=Math.max(3,...scores.values());
  return [...scores].filter(([,v])=>v===best).map(([k])=>k).slice(0,4);
}

const practical='Берётесь ли вы за такой заказ в указанном месте? Что войдёт в стоимость и как мы примем результат?';
const prototype='Можно ли проверить ключевую функцию из ТЗ на одном обезличенном примере до заключения договора на весь проект?';
const relatedScope='Это смежная компетенция. Конкретный сценарий из ТЗ требует проверки.';
function itemQuestion(key){
  if(key==='patientTransport')return 'Кто согласует плановую перевозку, маршрут и сопровождение с ответственным медицинским специалистом?';
  if(key==='roof'||key==='roofRepair')return 'Работаете ли вы с такой конструкцией крыши? Возможен ли выезд на осмотр, как согласуются объём и гарантия?';
  if(['industrialBuild','factoryBuild','apartments','warehouseBuild','housingBuild','construction','architecture','foundation','finishing','engineering'].includes(key))
    return 'Покажете похожий объект? Какие этапы, документы, материалы и гарантии вы включите в предложение?';
  if(['moving','loaders','freight','foodFreight','reefer','courier','container','passengers'].includes(key))
    return 'Обслуживаете ли вы этот маршрут и объём? Что потребуется для перевозки и входит ли погрузка в стоимость?';
  if(['nails','hair','beauty','makeup','hotel','resort','clinic','restaurant','conference'].includes(key))
    return 'Доступна ли нужная услуга в выбранном городе на нужную дату и каковы условия записи?';
  if(['printing','concrete','steel','packaging','flexPack','mattress','furniture','tailoring','cardboard','machining','agroEquipment'].includes(key))
    return 'Можете изготовить и доставить нужный объём по спецификации? Как согласовать образец и требования к качеству?';
  return practical;
}
function makeMatch(item,{key,method='offer',question,notice,critical}={}){
  const card=provider(item.companyId);
  if(!card)return;
  const registry=method==='registry';
  const related=method==='competence';
  const fitLabel=registry?'По виду деятельности':related?'Смежная компетенция':['На сайте компании','Услуга компании'].includes(item.kind)?'Услуга на сайте':'По открытым данным';
  const caveat=notice||(related?relatedScope:registry?'Проверьте, принимает ли компания такие заказы.':'Условия заказа нужно согласовать.');
  const summary=registry?'По ОКВЭД — '+item.title.toLowerCase()+'. '+caveat:item.fact+' '+caveat;
  const step=question||itemQuestion(key);
  const source={serviceId:item.serviceId,text:item.fact,url:item.source};
  const criterion={id:registry?'registry':'service',label:item.title,weight:5,met:false,partial:true,partialLabel:fitLabel,source};
  return {...providerProfile(card),criteria:[criterion],score:null,total:0,earned:0,matchMethod:method,
    matchService:item.serviceId,coverage:'partial',fitLevel:'partial',fitLabel,plainSummary:summary,
    whyList:[item.title],verifyPoints:[step,...(critical?['Кто проверяет тревогу, отвечает за реакцию и контролирует пропуски событий?']:[])],
    proof:null,reviewAverage:null,reviewCount:0};
}
export function solutionForProvider(match){
  if(!match.matchService)return;
  const item=[...publishedServices(match.id),registryService(match.id),signedServices.get(match.matchService)]
    .find(doc=>doc?.companyId===match.id&&doc.serviceId===match.matchService);
  if(!item)return;
  const {topics,companyId,...details}=item;
  return {...details,step:match.verifyPoints[0]};
}
const allowed=(state,id)=>!state.refusedCompanies?.includes(id);
function requestedArea(text){
  const towns=placesIn(normalizeRequest(text));
  const strict=towns.size&&/(?:^| )(?:только|строго|исключительно) (?:в |из |по )?(?:городе |города |г )?(\S+(?: \S+)?)/gu;
  const limited=strict&&[...normalizeRequest(text).matchAll(strict)].some(m=>placesIn(m[1]).size);
  return {towns,limited};
}
function inRequestedArea(text,city){
  const {towns,limited}=requestedArea(text);
  return !limited||towns.has(city);
}
function rankRegional(state,topic,codes,text){
  const {towns,limited}=requestedArea(text);
  const options=new Map();
  const add=(id,score,item)=>{
    if(!allowed(state,id))return;
    const row=registration(id);
    const same=towns.has(row.city);
    if(limited&&!same)return;
    // An exact activity (8 points between codes) outranks a secondary
    // activity near the client. A strict town restriction is applied above.
    const value=score+(same?6:0)+(row.approximate?0:1);
    if(!options.has(id)||options.get(id).value<value)options.set(id,{id,value,item});
  };
  // A published offer beats a broad activity or a single project in the
  // press. Locality breaks comparable ties, unless explicitly required.
  if(topic)for(const item of byTopic.get(topic)||[]){
    const evidence=['На сайте компании','Услуга компании'].includes(item.kind)?160:item.kind==='Реестр экспортёров края'||item.kind==='Промышленный портал края'?150:94;
    if(!state.refusedTopics?.includes(item.serviceId))add(item.companyId,evidence,item);
  }
  codes.forEach((code,i)=>{
    // A scheduled urban route does not establish a charter service.
    if(topic==='passengers'&&code==='49.31.21'&&/аренд|заказн|заказать|нанять|чартер/iu.test(text))return;
    for(const id of byCode.get(code)||[]){
      // A known narrow published product must not stand in for all other
      // services under the same general code (packaging ≠ brochure printing).
      const published=publishedServices(id);
      if(topic==='printing'&&published.some(x=>x.topics.includes('packagePrint')))continue;
      if(topic==='furniture'&&published.some(x=>x.topics.includes('railSeats')))continue;
      if(topic==='housingBuild'&&published.some(x=>x.topics.includes('dryMix')))continue;
      add(id,76-8*i);
    }
  });
  return [...options.values()].sort((a,b)=>b.value-a.value||a.id.localeCompare(b.id))
    .slice(0,5).map(({id,item})=>{
      const indirect=['progress-pets','cristanval-windows','cristanval-textile','cristanval-rats','cristanval-disinfection'].includes(item?.serviceId)||item?.serviceId==='rusklimat-service'||item?.serviceId==='uni-roof'&&(topic==='roofRepair'||!/плоск|мембран/u.test(fold(text)));
      return makeMatch(item||registryService(id),{key:topic,method:indirect?'competence':item?'offer':'registry'});
    }).filter(Boolean);
}

function distinct(cards){
  const ids=new Set();
  return cards.filter(c=>c&&!ids.has(c.id)&&ids.add(c.id));
}
function related(state,keys,options){
  return matchItems(state,keys.flatMap(key=>signedServices.has(key)?[signedServices.get(key)]:byTopic.get(key)||[]),options);
}
function matchItems(state,items,options){
  const blocked=new Set(state.refusedTopics||[]);
  const forbidden=new Set(state.refusedSystems||[]);
  const source=channels(evidenceText(state));
  if(!source.camera)blocked.add('video');
  if(state.dossier?.noCRM)blocked.add('crm');
  return distinct(items.filter(item=>allowed(state,item.companyId)&&!blocked.has(item.serviceId)&&
    !item.topics?.some(topic=>blocked.has(topic))&&
    !(forbidden.has('1С')&&['m10','office-bit'].includes(item.companyId))&&
    !(item.serviceId==='bit-crm'&&(blocked.has('crm')||forbidden.has('CRM')||forbidden.has('Битрикс24')))&&
    !(blocked.has('video')&&/video|vision|cameras/.test(item.serviceId))&&
    !(blocked.has('web')&&item.serviceId.endsWith('-web'))&&
    !(blocked.has('voice')&&item.companyId==='m3')&&
    !(blocked.has('crm')&&item.serviceId==='m15-crm')).map(item=>makeMatch(item,{method:'competence',question:prototype,...options})));
}

export function evidenceText(state){
  const f=state.dossier?.facts||{};
  // No assistant messages, generated plan, industry, prompt or prices.
  const goal=f.goal||state.brief.goal, problem=f.problem||state.brief.problem;
  const generic=goal&&goal!==problem&&quickPrompt(problem)?.refine;
  return unique([goal,!generic&&problem,f.detail,f.source,f.rules,f.success]).join('. ');
}
// A copied catalogue title is stronger evidence than a generic category
// inferred from the same words. Use the user's approved order, with all
// refusals and scope controls still in force.
export function exactServices(state){
  const f=state.dossier?.facts||{};
  if(state.dossier?.analyst?.scope==='critical'||state.inquiry||state.artwork)return [];
  const order=f.goal||f.problem||state.brief.goal;
  const items=requestedTitle(order);
  if(!items||requestedActivity(order)||/только (?:в|из)|строго (?:в|из)|исключительно (?:в|из)/u.test(fold(evidenceText(state))))return [];
  return matchItems(state,items,{method:'offer',question:practical});
}
export function businessMatches(state){
  const f=state.dossier?.facts||{};
  const text=evidenceText(state);
  const main=requirement(text);
  const specific=serviceRequirement({...state.brief,...f});
  if(specific.digital||main.digital)return [];
  const topic=specific.sector||main.sector;
  const hint=state.dossier?.analyst?.activity;
  const code=requestedActivity(text);
  const codes=code&&byCode.has(code)?[code]:topic?.codes||activityCodes(text);
  if(!codes.length&&!topic&&hint?.confirmed&&byCode.has(hint.code)&&hint.goal===f.goal&&hint.problem===f.problem)
    return rankRegional(state,null,[hint.code],text);
  if(!codes.length&&!topic)return [];
  return rankRegional(state,code?null:topic?.key,codes,text);
}
export function alternativeCRM(state){
  if(/(?:только|обязательно|исключительно) (?:в )?(?:амо|amo)/u.test(fold(evidenceText(state))))return [];
  return related(state,['crmImplementation'],{method:'offer',
    question:'Покажете, как в Битрикс24 обработать обращение, назначить ответственного и сохранить повторный контакт без дубля?'});
}
export function alternateOrders(state){
  const needsOneC=/(?:^| )1с(?: |$)/u.test(normalizeRequest(evidenceText(state)));
  const lean=/таблиц|excel|эксел|без (?:покупки|новой)|блокнот/u.test(fold(evidenceText(state)));
  const tableOnly=/только (?:в )?(?:excel|эксел|таблиц)|без (?:1с|новых систем)/u.test(fold(evidenceText(state)));
  return related(state,tableOnly?['custom','dk-alpa-web']:needsOneC||!lean?['ordersList','dk-alpa-web','custom']:['dk-alpa-web','custom','ordersList'],{
    notice:'Уточните, можно ли вести заказы в простом списке без внедрения CRM.',
    question:'Покажете на нашем примере, как без покупки CRM записать заказ, назначить следующий шаг и не потерять повторное обращение?'});
}
function advanced(state,raw){
  const text=fold(raw);
  const q=positiveText(text);
  const critical=state.dossier?.analyst?.scope==='critical'&&!requirement(raw).sector||/выз.{0,30}скор[уо]|падени.{0,20}(?:человек|пожил)/u.test(text);
  const available=channels(text);
  const camera=available.camera&&!state.refusedTopics?.includes('video');
  const wearable=available.wearable;
  const sensors=wearable&&/браслет|датчик|(?:^| )носим[а-я]* (?:устройств|средств|гарнитур|гаджет)|акселерометр|трекер|телеметри|умн[а-я]* час[ыа]/u.test(q);
  const image=camera&&/камер|виде[оа]|(?:на |по |с |из |ночн[а-я]* |снят[а-я]* )кадр(?:ам|ах|ов|ы|е)|фотоловуш|запис.{0,16}наблюдени|изображен|фото|по снимк|компьютерн.{0,6}зрен/u.test(q);
  if(critical||/(?:упал|падени).{0,22}(?:человек|пожил)|человек.{0,14}упал/u.test(text)){
    const fall=/падени|упа[дл]|падает|падающ/u.test(text);
    const channels=unique([sensors&&'sensors',image&&'m17-video',image&&'vision',
      fall&&!sensors&&!image&&wearable&&'sensors',fall&&!sensors&&!image&&camera&&'m17-video','digitalPilot']);
    return related(state,channels,{critical:true,notice:'Выполнение критической функции не подтверждено. Нужна проверка на безопасном стенде с участием ответственного специалиста.',
      question:fall?'Можно ли на тестовых данных отличить падение от обычного движения, проверить пропуски и ложные тревоги без реального вызова служб?':
        'Как проверить прототип на тестовых данных под контролем специалиста и не допустить автоматических действий при ошибке?'});
  }
  switch(requestedOperation(normalizeRequest(q))){
    case 'webSync':
      return related(state,['webSync','integration'],{question:'Поддерживается ли обмен между нашими версиями сайта и учётной системы и как исключить дубли?'});
    case 'backup':
      return related(state,['backup'],{method:'offer',question:'Как проверить восстановление копии и допустимое время перерыва на тестовых данных?'});
    case 'fileRecovery':
      return related(state,['m2-it-outsourcing','computerSupport'],{question:'Восстанавливаете ли вы данные с такого носителя и можно ли провести диагностику без записи на него?'});
    case 'voiceSearch':
      return related(state,['speech','m3-voice'],{question:'Можно ли найти нужный фрагмент разговора и проверить качество на тестовых записях?'});
    case 'accountDocs':
      return related(state,['m10-ecm','workflow'],{question:'Как связать документы со сделкой и показать, чего ещё не хватает?'});
    case 'stockWatch':
      return related(state,['m10-trade','oneC'],{question:'Покажете, как настроить контроль запасов по партиям и вовремя предупредить ответственного?'});
    case 'mobileGame':
      return related(state,['m17-mobile','app'],{question:'Есть ли опыт разработки игр для нужной платформы и можно ли начать с прототипа?'});
    case 'marketplace':
      return related(state,['marketplace','integration'],{question:'Поддерживается ли нужная площадка и как проверим, что цены, остатки и заказы передаются без дублей?'});
    case 'reportsAI':
      return related(state,['m11-reports','analytics'],{question:'Покажете, как формируется отчёт и как проверить каждое значение по исходным данным?'});
    case 'instructions':
      return related(state,['m1-training'],{question:'Сможете разработать инструкцию для нашей команды как отдельный материал и проверить её на одном задании?'});
    case 'vision':
      if(camera&&!image)return related(state,['image','vision','m17-video'],{question:'Проверите на размеченных примерах из наших условий, какие объекты система пропустит, а какие отметит ошибочно?'});
      break;
    case 'software':
      if(!/мобильн|веб сайт|(?:^| )1с|сайт|чат бот/u.test(q))
        return related(state,['custom','dk-alpa-web'],{question:'Можно ли заказать у вас разработку по этому ТЗ и начать с одного проверяемого сценария?'});
      break;
    case 'mailSetup':
      if(!/письм|разобрат|сортир|найти|спам|входящ|поиск|рассыл|маршрут/u.test(q))
        return related(state,['m2-mail-infrastructure'],{method:'offer',question:'Можно ли настроить домен, создать почтовые ящики и проверить доставку писем?'});
      break;
    case 'marketingAnalytics':
      return related(state,['marketingAnalytics','analytics'],{question:'Как связать рекламные расходы с продажами и проверить, какой канал привёл конкретное обращение?'});
    case 'analytics':
      return related(state,['analytics'],{method:'offer',question:'Можно показать на примере наших данных, откуда берутся показатели и как часто они обновляются?'});
    case 'companyCheck':
      return related(state,['companyCheck'],{question:'Возможна разовая проверка по ИНН или для этого нужно подключить сервис? Какие сведения будут в результате?'});
    case 'hrSystems':
      return related(state,['hrSystems'],{method:'offer',question:'Покажете, как в системе оформить нужный кадровый документ и проверить табель на примере одной смены?'});
    case 'factoryAccounts':
      return related(state,['factoryAccounts','m4-mes'],{question:'Можно ли проследить движение сырья и выпуск продукции на примере одного производственного заказа?'});
    case 'tableReport':
      if(!/(?:заявк|заказ|лид[ыа]|crm|срм|сверк|касс)/u.test(q))
        return related(state,['analytics','m11-reports','custom'],{question:'Сможете подготовить рабочую таблицу без отдельного внедрения и показать, как проверить формулы и итоговые суммы?'});
      break;
    case 'leak':
      if(available.wearable&&!image)return related(state,['sensors'],{question:'Какие измерения позволят заметить протечку и как проверить на объекте, что уведомление получит дежурный?'});
      break;
    case 'queue':
      if(!/запис[ьи]|очеред.{0,12}(?:сообщен|вызов|звонк|заказ|задач|заявок|обработк)/u.test(q))
        return related(state,['m12-queue'],{method:'offer',question:'Можно ли на одной стойке измерить время ожидания и проверить, как распределяются посетители?'});
      break;
  }
  if(/(?:разработ|созда|сдела|нужно|заказ).{0,24}мобильн.{0,8}приложени|^мобильное приложение$|приложени[ея] (?:на|под|для) (?:android|ios|телефон)/u.test(q)&&!image)
    return related(state,['m17-mobile','app'],{method:'offer',question:'Покажете похожее приложение и предложите, как проверить главный сценарий на нужных устройствах?'});
  if(/(?:wifi|вай фай|вайфай)/u.test(q)&&/гост|посетител|публичн|клиент|кафе|рестора|отел/u.test(q)&&!/отвал|пропада|не работа|не ловит|слаб/u.test(q))
    return related(state,['dk-avanta-wifi'],{method:'offer',question:'Как проверим подключение гостя и работу сети на площадке в часы максимальной нагрузки?'});
  if(/(?:ит|it)[ -]?аутсорсинг|аутсорсинг (?:ит|it)|техподдержк.{0,12}рабочих мест/u.test(q))
    return related(state,['m2-it-outsourcing'],{method:'offer',question:'Какие рабочие места и системы входят в сопровождение, есть ли выезды и как фиксируется время реакции?'});
  if(/(?:обуч|курс).{0,55}(?:программиров|python|питон|информатик|работе с пк|компьютер)/u.test(q))
    return related(state,['m1-training'],{method:'offer',question:'Есть ли программа по этой теме для нашей группы и можно ли проверить навык на рабочем задании?'});
  if(/(?:автоматизир|автоматизац|управлен|систем|программ|планирован).{0,24}(?:логистик|маршрут.{0,8}доставк)|оптимиз.{0,20}маршрут.{0,12}доставк/u.test(q))
    return related(state,['logisticsAutomation'],{method:'offer',question:'Можно ли показать расчёт рейсов с учётом вместимости, маршрутов и времени доставки на наших данных?'});
  if(/(?:1с.{0,6}erp|(?:^| )erp(?: |$))/u.test(q))
    return related(state,['erp'],{method:'offer',question:'Какие участки можно перенести в 1С:ERP и как проверить миграцию на копии данных?'});
  if(/защит.{0,14}ит[ -]инфраструктур|кибербезопасн/u.test(q))
    return related(state,['m16-security','m2-soc'],{method:'offer',question:'С какими системами вы работаете и как согласуем границы работ и критерии приёмки?'});
  if(/(?:автоматизировать|автоматизация) производств[оа](?: |$)/u.test(q))
    return related(state,['m4-mes','automation'],{method:'offer',question:'Какой участок вы предложите автоматизировать первым и как проверить результат на одном заказе?'});
  if(/медицинск.{0,14}информационн.{0,12}систем|(?:^| )мис (?:для|внедр)|(?:внедр|нужн).{0,14}мис(?: |$)/u.test(q))
    return related(state,['medTech'],{method:'offer',question:'Покажете, какие процессы клиники поддерживает система и как организован перенос данных?'});
  if(/субтитр|транскрибац|стенограмм|расшифр.{0,24}(?:звон|реч|аудио|запис|интервью)|(?:голос|аудио|реч[ьи]).{0,22}(?:в текст|распозна[вт])|распозна[вт].{0,15}реч/u.test(q))
    return related(state,['transcription','custom'],{question:'Сможете на записи из наших условий показать качество распознавания, задержку текста и обработку незнакомых слов?'});
  if(image&&!/паспорт|(?:^| )счет[а ]|накладн|(?:^| )акт[аы]? |фактур|(?:^| )чек[аи]? |документ|архив (?:камер|видео)|госномер|пдд/u.test(q)&&
      /дефект|брак|различа|распозн|отлича|отличи|подсчет|счита|посчит|различа|классифиц|определ|идентифиц|выяв|анализ|контрол|провер|обнаруж|детект|отслед|отслежив|количеств/u.test(q))
    return related(state,[/фото|изображен|дефект|брак|кадр(?:ам|ах|ов)/u.test(q)?'image':'m17-video','vision','m17-video','custom'],{
      question:'Покажете на обезличенной выборке из ТЗ, что система находит нужные объекты, не считает их дважды и отмечает спорные случаи?'});
  // Existing trackers are an input to fleet monitoring, not a sensor order.
  if(sensors&&!state.needs?.includes('fleet')&&!/плк|асу тп|свет|освещен|климат|умный дом|управлени.{0,12}здани/u.test(q))
    return related(state,['sensors','custom'],{question:'Какие измерения и частота передачи нужны? Покажете, что произойдёт при потере связи или ошибке измерения?'});
  if(/по интонаци|эмоци[ия].{0,14}(?:звон|реч|голос)|тональност.{0,12}разговор/u.test(q))
    return related(state,['speech','digitalPilot'],{question:'Сможете на обезличенной записи проверить, что интонация распознана верно и нужное действие выполняется без ложного срабатывания?'});
  if(/по походке|по движени|по поведени/u.test(q)&&/определ|выяв|распозна|обнаруж/u.test(q))
    return related(state,['digitalPilot',camera&&'vision'].filter(Boolean));
  if(/по (?:гулу|звуку|шуму)|звуко[вм]|акустическ|сигнал.{0,25}распоз|аудиосигнал/u.test(q))
    return related(state,['digitalPilot'],{question:'Можете проверить распознавание на размеченных записях, включая фоновый шум, и оценить число пропусков?'});
  if(/прогнозир|прогноз.{0,28}(?:спрос|продаж|заказ|остатк|урожа|цен|нагрузк|полом)|предсказыва|предсказа|предиктив/u.test(q))
    return related(state,['dataScience','dk-alpa-web'],{question:'Сможете на прошлых данных построить прогноз, сравнить его с фактом за отдельный период и показать ошибку?'});
  if(/макет.{0,35}(?:провер|ошиб|печат)|(?:провер|ошиб).{0,35}макет|допечатн/u.test(q))
    return related(state,['custom','dk-alpa-web'],{question:'Сможете на макетах с заранее отмеченными ошибками показать, какие проверки можно выполнить автоматически?'});
}
export function specialistMatches(state){
  const text=evidenceText(state);
  const primary=advanced(state,text);
  if(primary?.length)return primary;
  // A phone appointment cannot satisfy self-service. Offer a check of the
  // scheduling module or a prototype, never an unverified ready-made tool.
  if(state.needs?.length===1&&state.needs[0]==='booking'&&
     (state.refusedTopics?.includes('voice')||/онлайн[- ]?запис|сам[аи]? выб[ие]р|самостоятельн.{0,20}запис/iu.test(text))){
    const clinic=/пациент|врач|клиник|медицин|стоматолог|регистратур/iu.test(text+' '+(state.brief.business||''));
    return related(state,clinic?['medTech','custom']:['custom','dk-alpa-web'],{
      question:'Можете показать, как клиент сам выбирает и переносит свободное время без звонка и как исключается двойная запись?'});
  }
  if(state.needs?.length===1&&state.needs[0]==='mailRouting')
    return related(state,['crmImplementation','custom'],{
      question:'Можно ли подключить общий ящик, назначить ответственного за каждое письмо и показать письма без ответа?'});
  return [];
}
export function fallbackMatches(state){
  const text=evidenceText(state);
  const q=normalizeRequest(positiveText(text));
  const match=(...keys)=>related(state,keys);
  if(/1с.?erp|(?:^| )erp(?: |$)/u.test(q))return match('erp','m4-mes');
  if(/(?:^| )1с(?: |$)|автоматизац.{0,18}склад|автоматизир.{0,18}склад|складск.{0,12}учет|(?:^| )wms(?: |$)/u.test(q))
    return match('oneC','m10-trade');
  if(/интеграци[яию] (?:двух |информационных )?систем/u.test(q))return match('integration','dk-alpa-web');
  if(/приложени|android|ios|мобильн.{0,10}(?:сервис|разработ)|аудиогид/u.test(q))return match('m17-mobile','app','dk-alpa-web');
  if(/(?:^| )бот(?:а|ом|у)?(?: |$)|чатбот|ассистент/u.test(q))return match('m17-ai-assistant','m11-support','custom');
  if(/личн.{0,6}кабинет|портал/u.test(q))return match('m17-web','dk-alpa-web');
  if(/сайт|интернет магазин|лендинг|веб серв/u.test(q))return match('m15-web','dk-alpa-web');
  if(/(?:^| )(?:crm|срм|битрикс|amocrm)/u.test(q)&&!state.refusedTopics?.includes('crm'))return [...match('m15-crm'),...alternativeCRM(state)];
  if(/интеграц|связать .{1,35} с |обмен данн|(?:^| )api(?: |$)/u.test(q))return match('integration','dk-alpa-web');
  if(/обучени.{0,18}(?:нейросет|применени.{0,9}ии|искусственн.{0,12}интеллект)/u.test(q))return match('m11-ai-training','m1-training');
  if(/автоматизир|автоматизац/u.test(q))return match('automation','custom','dk-alpa-web');
  if(requirement(text).digital||/алгоритм|цифров|программ[аыу]|обработк[ау] данных|расчет.{0,20}таблиц|выгрузк.{0,20}excel|поиск.{0,20}(?:документ|баз[еы])|электронн.{0,18}сервис/u.test(q))
    return match('custom','dk-alpa-web');
  return [];
}

export function directoryRelevance(query){
  const {sector}=requirement(query);
  const topic=sectorLookup.get(sector?.key);
  const hits=new Set((requestedTitle(query)||[]).map(item=>item.companyId));
  for(const item of byTopic.get(topic?.key)||[])hits.add(item.companyId);
  for(const code of topic?.codes||activityCodes(query))for(const id of byCode.get(code)||[])hits.add(id);
  return hits;
}

// A recovery path for an unfamiliar expression. Only server-owned
// categories with an actual provider are selectable. Nothing typed in the
// search box is included in the brief, the model request or the URL.
const directions=new Map();
for(const items of serviceTitles.values()){
  const {title,serviceId,companyId}=items[0];
  const id='service:'+serviceId;
  directions.set(id,{info:{id,title,sector:registration(companyId)?.sector||'ИТ, связь и медиа'},items});
}
for(const [code,ids] of byCode){
  const id='activity:'+code;
  directions.set(id,{info:{id,code,title:activities[code],sector:registration(ids[0]).sector}});
}
export const publicDirections=[...directions.values()].map(d=>d.info)
  .sort((a,b)=>Number(!!a.code)-Number(!!b.code)||a.title.localeCompare(b.title,'ru'));
export const directionInfo=id=>directions.get(id)?.info;
export function canPickDirection(s){
  return s.stage==='results'&&s.language==='ru'&&s.guided&&s.dossier?.ready&&
    !s.preferredCompany&&!s.selectionPrompt&&!s.privateTest&&!s.artwork&&!s.inquiry&&
    s.dossier.analyst?.scope!=='critical';
}
export function directionMatches(state,id){
  const entry=directions.get(id);
  if(!entry)return [];
  const text=evidenceText(state);
  if(entry.info.code)return rankRegional(state,null,[entry.info.code],text);
  const items=entry.items.filter(item=>inRequestedArea(text,registration(item.companyId)?.city));
  // The chosen service is an explicit search filter. We do not assume all
  // requirements in an unknown brief have been verified against it.
  return matchItems(state,items,{question:practical,method:'competence',
    notice:'Вы выбрали это направление для поиска. Уточните, подходит ли услуга под все условия ТЗ.'}).slice(0,5);
}
const directionTerms=publicDirections.map(info=>[info,termsOf(info.title)]);
export function suggestDirections(state){
  const sought=termsOf(positiveText(evidenceText(state)));
  if(!sought.length)return [];
  return directionTerms.map(([info,terms])=>{
    const score=terms.reduce((total,t)=>total+(sought.some(w=>t===w)?3:
      sought.some(w=>w.length>=5&&t.length>=5&&(t.startsWith(w)||w.startsWith(t)))?1:0),0);
    return {info,score};
  }).filter(x=>x.score).sort((a,b)=>b.score-a.score).slice(0,15)
    .filter(x=>directionMatches(state,x.info.id).length).slice(0,4).map(x=>x.info.id);
}
