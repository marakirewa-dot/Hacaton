import {readFileSync} from 'node:fs';
import {fold,positiveClauseGroups,withoutPrivatePlaceholders} from './language.mjs';

const market=JSON.parse(readFileSync(new URL('../public/ai-market.json',import.meta.url),'utf8'));
const companies=new Map(market.companies.map(c=>[c.id,c]));
const scenarios=new Map(market.scenarios.map(s=>[s.id,s]));
export const caseNames=Object.fromEntries(market.scenarios.map(s=>[s.id,s.name]));

// A symptom opens a conversation. A scenario supplies a question and a shortlist
// for independent contact, never a membership, launch date or price.
const routes = {
  S01: {topic:'messages', category:'chat', words:[/авито|avito/,/пиш|напис|чат|сообщ|обращ|переписк|ответ|общаться|отвеча/],
    choices:['Не успеваем ответить','После расчёта забываем о клиенте']},
  S02: {topic:'knowledge', category:'chat', words:[/гост[еияью]|отел|гостиниц|санатор/,/объясня|одни и те же|доехать|с собакой|частые вопросы|условия заселения/],
    choices:['Отвечать об условиях проживания','Проверять свободные даты']},
  S03: {topic:'voice', category:'phone', words:[/звон|дозвон|трубк/,/пропуска|не бер|не успева|не могут|не дозв|не отвеча/],
    choices:['Принимать звонки','Записывать клиентов','Передавать вопрос администратору']},
  S04: {category:'phone', words:[/запис|визит|прием|процедур/,/не приходят|неявк|забыва|пропускают|не являются|сорванн/],
    choices:['Нужно напоминать о визите по телефону','Дать возможность перенести запись онлайн']},
  S05: {topic:'documentData',category:'docs', words:[/бумаж[ек]|бланк|счет[ауыо]? |накладн|скан|pdf|изображени[а-я]* документ/,/перенос|перепис|перебив|вбива|забива|распозна|вручную ввод|извле/],
    choices:['Бумага или скан','Таблица от поставщика','Документ с готовыми полями']},
  S06: {topic:'procurement', category:'docs',words:[/поставщик|прайс[а-я]*|коммерческ[а-я]* предлож|(?<![а-я])кп(?![а-я])/,/свед|свож|свести|свод|сравн|сопостав|разн[а-я]* формат/],
    choices:['Сопоставить позиции','Сравнить цены с доставкой']},
  S07: {category:'speech',words:[/разговор|звон[ко]|по телефону|наговорил|речев[а-я]* аналитик|запис[ьи] оператор/,/слуш[аи]|расшифр|контрол[ья] качеств|анализ|аналитик|по скрипту|разбор|разбира|соблюд[а-я]* скрипт/],
    choices:['Разбирать записи разговоров','Отвечать на входящие звонки']},
  S08: {topic:'knowledge',category:'knowledge',words:[/нович|новы[ех] сотрудник|стажер|коллег|инструкци|регламент/,/дерга|спрашива|отвлека|одинаков[а-я]* вопрос|поиск по базе|поиск по инструкц|ответ[а-я]* по (?:регламент|инструкц)/],
    choices:['Есть общая база инструкций','Ответы только у опытных коллег','Документы в разных папках']},
  S09: {category:'content',words:[/товар|маркетплейс|озон|ozon|wildberries|вайлдбер/,/описани|карточ[ек]|тексты для|контент/],
    choices:['Писать описания по характеристикам','Собирать характеристики','Загружать готовые карточки']},
  S10: {category:'forecast',words:[/спрос|товар|продаж|запас|потребност/,/прогноз|сколько купят|предсказ|не хватает.{0,60}лежат|залежива|перезакуп|излишк/],
    choices:['Нужен прогноз спроса','Нужно сверять остатки на складе']},
  S11: {category:'vision',words:[/вагон|контейнер/,/номер|маркиров/,/распозна|считыва|перепис|камер|видео|вручн|учет/],
    choices:['Номера плохо видны ночью','Нужна сверка с учётом','Пока сверяем вручную']},
  S12: {topic:'crm',category:'crm',words:[/менеджер|сотрудник|продавец|битрикс|crm/,/забыл[аи]? перезвон|забыва[а-я]* перезвон|контрол[ья].{0,14}перезвон|просроченн[а-я]* задач|не перезв[а-я]*/],
    choices:['Менеджер обещал и забыл','Пропускаем входящие звонки']},
  S13: {category:'reports',words:[/таблиц|excel|эксел|файл|выгруз/,/собира|свож|свод|скле|объедин|свести|собрать|консолидир/,/цифр|отчет|сводк|данны|показател|воедино|все в одн/],
    choices:['Столбцы одинаковые','Структура каждый раз разная','Нужно читать комментарии']},
  S14: {category:'agro',words:[/урожай|полях|полям|посевн|сельск[а-я]* хозяйств|поля[хм]? /,/отдач|затрат|эффективност|урожайност|сезон/],
    choices:['Есть история по полям','Есть данные только за сезон','Собираем данные впервые']},
  S15: {topic:'learning',category:'training',words:[/нейросет|промпт|(?<![а-я])ии(?![а-я])|искусственн[а-я]* интеллект/,/обуч|науч|курс|тренинг/],
    choices:['Готовить документы','Анализировать данные','Отвечать клиентам']},
  speech1c:{category:'speech',words:[/распознав[а-я]* речи|диктовк|голосов[а-я]* ввод/,/1с/],
    id:'speech1c',name:'Распознавание речи в 1С',candidates:['C03'],question:'Какие данные сотрудник должен надиктовать в 1С?',
    choices:['Текст комментария','Данные для документа'],caveat:'Проверьте поддержку вашей конфигурации 1С.'},
};
const declinedCases={
  S01:/авито|avito/, S07:/аналитик[аиу] (?:звонков|разговоров)|речев[а-я]* аналитик|разбор[а]? записей/,
  S09:/описани[а-я]* товар|карточ[ек]/, S10:/прогноз|спрос/, S11:/вагон|контейнер/,
  S13:/сводк|отчет/, S14:/урожайн|аналитик[а-я]* полей/, speech1c:/распознаван[а-я]* речи/,
};
export const refusedCases=clause=>Object.keys(declinedCases).filter(id=>declinedCases[id].test(clause));
export const caseTopic=id=>routes[id]?.topic;

const hypotheses=market.hypotheses.map(h=>({
  id:h.id, name:h.name, question:h.root_cause_checks[0], alternative:h.non_ai_alternatives[0],
  examples:[h.problem,...h.user_phrasings].map(t=>fold(t).replace(/[.!?]+$/u,'')),
}));
const hypothesisWords={
  video_archive_search:[/видео|кадр|отснят|записей/,/момент|фрагмент|таймкод|реплик/],
  rental_damage_compare:[/поврежден|царапин|сравнив[а-я]* фото/,/выдач|возврат|прокат|осмотр/],
  sponsor_exposure_evidence:[/спонсор|логотип/,/мелька|показ|эфир/],
  itinerary_conflicts:[/ваучер|трансфер/,/свер|поездк|билет/],
  legal_redaction:[/договор|документ/,/обезлич|скры[тв]|замаза/,/данны|подпись|реквизит/],
  listing_image_text_mismatch:[/фото|картинк/,/описани|заголов/,/разны|не совпада|не соответств/],
  interview_evidence_coding:[/интервью/,/по темам|цитат|раскладыв|классифицир/],
  cloud_cost_release_anomalies:[/биллинг|расход[ыа]|затрат/,/релиз|после обновлен/],
};

export function discover(text) {
  const clean=fold(withoutPrivatePlaceholders(text));
  if(!/[а-я]/u.test(clean))return;
  const active=positiveClauseGroups(clean).map(group=>group.join(' '));
  return findCase(active,clean);
}
function findCase(active,clean) {
  if(!active.length)return;
  const matches=words=>active.some(sentence=>words.every(pattern=>pattern.test(sentence)));
  for(const item of hypotheses) {
    if(item.examples.some(e=>clean.includes(e)) || (hypothesisWords[item.id] && matches(hypothesisWords[item.id])))
      return {...item,hypothesis:true,choices:[]};
  }
  for(const [id,route] of Object.entries(routes)){
    if(matches(route.words))return {...scenarios.get(id),...route};
  }
}

// Avoid attributing a generic offer to a narrower, different job.
const conflicts={
  S07:['voice','booking'], S09:['catalog'], S10:['stock'], S11:['video','fleet'], S12:['voice'],
};
export function scenarioTopics(clauses, result, rejected, groups) {
  if(!result.size && !rejected.has('procurement') &&
     groups.some(group=>group.length>1 && routes.S06.words.every(pattern=>pattern.test(group.join(' ')))))result.add('procurement');
  // People who miss appointments have already booked. Ask how to remind
  // them before assuming that they need a new booking system.
  if(result.has('booking') && groups.some(group=>routes.S04.words.every(pattern=>pattern.test(group.join(' ')))) &&
      !clauses.some(s=>/онлайн|запис[ьи] через|запис[ьа]ть|переносить запись|перенести запись/.test(s)))result.delete('booking');
  for(const clause of clauses){
    if(!/[а-я]/u.test(clause))continue;
    const item=findCase([clause],clause);
    if(!item || item.hypothesis || rejected.has(item.id))continue;
    for(const id of conflicts[item.id]||[]){
      if(!clauses.some(c=>c!==clause && independentTask(id,c)))result.delete(id);
    }
    if(item.id==='S01' && !clauses.some(c=>/\bcrm\b|црм|битрикс|воронк/.test(c)))result.delete('crm');
    if(item.topic && !rejected.has(item.topic) && (['S01','S12'].includes(item.id)||!result.size))result.add(item.topic);
  }
  if(clauses.some(s=>/после расчета.{0,30}забыва[а-я]* о клиент/.test(s)) && !rejected.has('crm')){
    result.delete('messages');
    result.add('crm');
  }
  return result;
}
const independentTask=(id,s)=>({
  stock:/остатк|инвентаризац/, voice:/пропуск[а-я]* звон|обзвон|принимат[а-я]* звон|входящ/,
  booking:/онлайн.?запис/,catalog:/интеграц[а-я]* каталог/,video:/видеонаблюдени/,fleet:/мониторинг транспорт/,
})[id]?.test(s);

export function currentCase(state) {
  if(state.language && state.language!=='ru')return;
  const {problem,goal}=state.brief;
  const item=discover([problem,state.matchContext?.problem].filter(Boolean).join('\n')) ||
    discover([goal,state.matchContext?.goal].filter(Boolean).join('\n')) ||
    (routes[state.confirmedCase] && {...scenarios.get(state.confirmedCase),...routes[state.confirmedCase]});
  if(!item || item.hypothesis)return item;
  const activeGoal=fold(goal);
  if(item.id==='S10' && /свер[ия]|инвентаризац|видеть остатки/.test(activeGoal))return;
  if(['S07','S12'].includes(item.id) && /входящ|пропуск[а-я]* звон/.test(activeGoal))return;
  if(item.id==='S04' && state.needs.length)return;
  if(item.id==='S01' && /после расчета|забываем о клиенте/.test(activeGoal))return;
  if(item.topic && (state.refusedTopics?.includes(item.topic) || !state.needs.includes(item.topic)))return;
  if(state.refusedTopics?.includes(item.id) || state.refusedTopics?.includes('m11-reports') && item.id==='S13')return;
  return item;
}

const evidence={
  S01:/авито|avito/, S02:/гост[ея]|отел/, S05:/документ/, S06:/сверк[аи] документ|извлечени[ея] данных из документ/,
  S07:/анализ разговор|речев[а-я]* аналитик/, S08:/инструкц|поиск по документ|внутренн[а-я]* материал/,
  S09:/карточ[ек][а-я]* товар/, S10:/прогноз[а-я]* спрос/, S11:/номер[а-я]* вагон/,
  S12:/crm/, S13:/отчет/, S15:/обучени|навык/, speech1c:/распознаван[а-я]* речи.{0,30}1с/,
};
export function marketSelection(state,matches) {
  const item=currentCase(state);
  if(!item || item.hypothesis || !item.candidates.length)return;
  // A real member with direct evidence is the primary route. Show specialised
  // market alternatives for gaps and partial coverage in a separate section.
  if(item.id==='S03' && matches.length)return;
  const names=new Set(matches.map(m=>fold(m.name)));
  const excluded=state.refusedSystems || [];
  const cards=[];
  const imageFields=item.id==='S05' && /изображени|скан|распозна[вт]/.test(fold([state.brief.problem,state.brief.goal].join(' ')));
  const preferred=imageFields ? (/изображени/.test(fold(state.brief.problem))?['R33','R32']:['R32','R33']) : [];
  const extra=['S07','S09','S10','S11'].includes(item.id)?market.companies
    .filter(c=>c.topics.includes(item.category)).map(c=>c.id):[];
  for(const id of new Set([...preferred,...item.candidates,...extra])){
    const c=companies.get(id);
    if(!c || names.has(fold(c.name)) || !/^https:\/\//.test(c.offer_url))continue;
    if(excluded.some(name=>fold(c.offer).includes(fold(name))))continue;
    if(evidence[item.id] && !evidence[item.id].test(fold(c.offer)))continue;
    if(item.id==='S03' && (excluded.includes('Входящие звонки') || excluded.includes('Телефония')))continue;
    cards.push({id:c.id,name:c.name,offer:c.offer,source:c.offer_url,region:market.geo[c.geo],question:c.question,checked:c.checked_on});
    if(cards.length===3)break;
  }
  if(cards.length)return {id:item.id,name:item.name,category:item.category,caveat:item.caveat,cards,
    priority:!matches.length || imageFields || ['S01','S02','S07','S09','S10','S11','speech1c'].includes(item.id)};
}
