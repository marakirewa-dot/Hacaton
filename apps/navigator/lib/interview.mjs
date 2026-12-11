import { detectTopics, industryLabel, normalize, rankCompanies, topics } from './matching.mjs';

export const labels = {problem: 'Задача', business: 'Сфера бизнеса', goal: 'Желаемый результат',
  tools: 'Как работаете сейчас', budget: 'Бюджет', timing: 'Сроки'};
export const unknown = 'Уточним с исполнителем';
const skip = /^(пока )?(не знаю|не определил[аи]?сь|не решили|не определен[оы]?|позже|обсудим позже|пропустить|уточним с исполнителем|пока обсуждаем)[.!]?$/i;
export const isSkip = text => skip.test(normalize(text));
const starters = [
  {label: 'Сверяем остатки вручную', text: 'У меня магазин. Сверяем остатки вручную, и цифры часто расходятся.', icon: 'box-seam'},
  {label: 'Пропускаем звонки', text: 'У нас фитнес-центр. Пока администратор занят, клиенты не могут дозвониться и записаться.', icon: 'telephone'},
  {label: 'Теряем заявки', text: 'Заявки от клиентов приходят из разных каналов и теряются в переписке.', icon: 'chat-left-dots'},
];
const prompts = {
  business: ['В какой сфере вы работаете?', ['Розничный магазин', 'Услуги', 'Производство']],
  goal: ['По какому изменению вы поймёте, что задача решена?', ['Меньше ручной работы', 'Меньше ошибок', 'Быстрее отвечаем клиентам']],
  tools: ['Чем сейчас пользуетесь для этой работы?', ['Таблицы Excel', '1С', 'Всё делаем вручную']],
  budget: ['Есть ориентир по бюджету, который стоит передать исполнителю?', ['До 100 000 ₽', '100 000–500 000 ₽', 'Пока не знаю']],
  timing: ['Когда хотелось бы попробовать первое решение?', ['В течение месяца', 'В этом квартале', 'Пока не знаю']],
  refine: ['Как бы вы сформулировали уточнённую задачу?', []],
};
export function newInterview() {
  return {brief: {}, needs: [], stage: 'intake', field: 'problem', messages: [], choices: starters,
    revision: 0, mode: 'local', lastRequest: null};
}
export function cleanMessage(text) {
  return text.trim().replace(/[\p{L}\d_.%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/gu, '[почта]')
    .replace(/(?<!\d)(?:(?:\+?7|8)[\s(-]*)?\(?[3489]\d{2}[\s)-]*\d{3}[-\s]*\d{2}[-\s]*\d{2}(?!\d)/g, '[телефон]')
    .replace(/(?:AQVN|sk-)[\w-]{20,}/g, '[ключ]');
}
export const asksForOptions = text => /(?:покаж|подбер|подобрать|найти|посовету|дайте|предложи|ищ[уе])[а-яё]*\s+(?:мне |нам |уже |сразу |подходящ[а-я]+ |одного |первого )*(?:вариант|компани|исполнител|подрядчик|решени)|кто (?:сможет|поможет|может|возьм[её]тся|подойд[её]т)|к кому обратиться|без (?:дополнительных )?вопросов/iu.test(text)
  && !/не (?:показывай|подбирай|предлагай|ищ[уи])/iu.test(text);
function question(state, field, model) {
  let prompt, choices;
  if (field === 'problem') {
    const retail = industryLabel(state.brief.business) === 'Торговля';
    prompt = retail
      ? 'Вспомните вчерашний день в магазине. Что отняло больше всего времени или пошло не так?'
      : 'Вспомните последний рабочий день. На что ушло много времени или где возникла ошибка?';
    choices = retail ? [starters[0], starters[2], {label: 'Согласуем документы', text: 'Долго согласуем договоры с поставщиками.'}] : starters;
  } else {
    const [defaultQuestion, options] = prompts[field];
    prompt = defaultQuestion;
    if (field === 'tools' && state.needs.includes('voice')) {
      prompt = 'Как сейчас отвечаете на звонки и где ведёте запись клиентов?';
    } else if (field === 'tools' && state.needs.includes('stock')) {
      prompt = 'Где сейчас видно, сколько товара должно быть в магазине?';
    } else if (field === 'goal' && state.needs.includes('stock')) {
      prompt = 'Что важнее улучшить в учёте товаров в первую очередь?';
    } else if (field === 'goal' && state.needs.includes('voice')) {
      prompt = 'Что в первую очередь должен уметь помощник на звонке?';
    }
    let answers = options;
    if (field === 'goal' && state.needs.includes('voice')) answers = ['Записывать клиентов', 'Отвечать на частые вопросы', 'Передавать звонок администратору'];
    if (field === 'goal' && state.needs.includes('stock')) answers = ['Точнее видеть остатки', 'Быстрее проводить приёмку', 'Сократить ручной ввод'];
    choices = answers.map(text => ({label: text, text}));
  }
  state.generatedChoices = false;
  if (model?.field === field && model.question) {
    prompt = model.question;
    if (model.options.length) {
      state.generatedChoices = true;
      choices = model.options.map(text => ({label: text, text}));
    }
  }
  state.field = field;
  state.pendingQuestion = prompt;
  state.messages.push({role: 'assistant', text: prompt});
  state.choices = choices;
}

function extractLocal(brief, text, field) {
  const industry = industryLabel(text);
  if (industry && !brief.business) brief.business = industry;
  const tools = text.match(/(?:[Ee]xcel|[Ээ]ксел[ьея]*|[Гг]угл[- ]таблиц[а-я]*|[Бб]итрикс\s?24|1[СCсc]|amoCRM|CRM|бумажн[а-я ]{0,12}журнал[а-я]*|вручную)/giu);
  if (tools && !brief.tools && (field === 'tools' || /сейчас|работаем|вед[ёе]м|пользуемся|вручную|уже есть|в (?:excel|эксел|таблиц|1[сc]|crm|битрикс)/i.test(text))) {
    brief.tools = [...new Set(tools)].join(', ');
  }
  const goal = text.match(/(?:чтобы|наша цель\s*[—-]?|хотим добиться)\s+([^.!?]{4,160})/iu);
  if (goal && !brief.goal) brief.goal = goal[1].trim();
  const budgetText = text.split(/[,;!?\n]|\.\s+/u)
    .filter(part => !/теряем|потер[ияь]|убыт|оборот|выручк|зарплат|недополуч/iu.test(part)).join(' ');
  const money = budgetText.match(/(?:бюджет\S*\s*|до\s+|около\s+|от\s+)?\d[\d \u00a0]*(?:[–—-]\s*\d[\d \u00a0]*)?\s*(?:тыс[а-я.]*|млн\.?|миллион[а-я]*|руб[а-я.]*|₽)(?:\s*(?:₽|руб[а-я.]*))?/iu);
  if (money) brief.budget = money[0].trim();
  const date = text.match(/(?:за|через|в течение|к концу|до конца)\s+(?:\d+\s*)?(?:[а-я]+\s+)?(?:недел[а-я]*|месяц[а-я]*|квартал[а-я]*|дней)|(?:в этом|в следующем)\s+(?:месяце|квартале|году)/iu);
  if (date) brief.timing = date[0];
}

export function showMatches(state, addUserMessage = false) {
  if (addUserMessage) state.messages.push({role: 'user', text: 'Показать варианты'});
  const matches = rankCompanies(state.brief, state.needs);
  state.stage = 'results';
  delete state.pendingQuestion;
  state.field = null;
  state.choices = [];
  const top = matches[0];
  const coversAll = top && top.criteria.filter(c => c.weight === 5).every(c => c.met);
  const answer = !top
    ? 'В каталоге пока нет подтверждённого решения по этому описанию. Можно уточнить задачу или скопировать бриф для самостоятельного поиска.'
    : coversAll ? 'Я бы начал с компании «' + top.name + '». В каталоге подтверждено ' +
      (state.needs.length === 1 ? 'направление «' : 'несколько направлений — «') +
      top.criteria.filter(c => c.weight === 5).map(c => c.label).join('», «') +
      '». Перед выбором можно обсудить условия или составить план проверки.'
    : 'В каталоге есть частичные совпадения. Перед выбором проверьте, кто закроет каждую часть задачи. Я могу подсказать, что спросить.';
  state.messages.push({role: 'assistant', text: answer});
}
export function beginRevision(state) {
  delete state.resultRevision;
  delete state.pilot;
  state.stage = 'intake';
  question(state, 'refine');
}
export function applyAnswer(state, text, model = null) {
  const field = state.field;
  state.messages.push({role: 'user', text});
  if (state.brief.problem && field !== 'refine' && /^(покаж[иь]|подбер[иь]|показать|найти)\s+(варианты|компани[ию]|исполнител[яей]*)[.!?]?$/i.test(text)) {
    showMatches(state);
    return;
  }
  const brief = state.brief;
  const skipped = isSkip(text);
  if (field === 'refine') {
    delete brief.problem;
    delete brief.goal;
    state.needs = [];
  }
  const askingProblem = field === 'problem' || field === 'refine';
  if (model) {
    // An empty field can be deliberate, e.g. monthly losses are not a budget.
    // Keep only verified quotes and intents on a successful model turn.
    Object.assign(brief, model.facts);
    if (skipped && !askingProblem && field) brief[field] = unknown;
    if (brief.problem) state.needs = [...new Set([...state.needs, ...model.needs])];
  } else {
    const previous = {...brief};
    extractLocal(brief, text, field);
    // A CRM that is already in use is context. Keep explicit requests to work with leads.
    const request = text.replace(/(?:вед[её]м(?: запись)?|работаем|пользуемся) (?:в )?(?:crm|црм|битрикс\s?24)|(?:crm|црм|битрикс\s?24) (?:у нас )?(?:уже )?есть/giu, ' ');
    const intentIds = detectTopics(request);
    if (askingProblem) {
      const vague = !intentIds.length &&
        (/не (?:знаю|понимаю)|хочу ии|нужен ии|с чего начать|^привет|^здравствуйте|^помогите[.!]?$/i.test(text)
          || (industryLabel(text) && text.length < 45 && !/теря|долго|проблем|нужно|не успев/i.test(text)));
      if (vague || skipped) {
        question(state, 'problem');
        return;
      }
      brief.problem = text;
    } else if (field) {
      const answeredElsewhere = Object.keys(brief).some(k => k !== field && previous[k] !== brief[k]);
      if (skipped) brief[field] = unknown;
      else if (!answeredElsewhere || brief[field] !== previous[field]) {
        brief[field] = brief[field] !== previous[field] && field !== 'business' ? brief[field] : text;
      }
    }
    if (askingProblem || field === 'goal') state.needs = [...new Set([...state.needs, ...intentIds])];
  }
  // Withdraw a service the customer has explicitly ruled out in a later reply.
  for (const part of text.split(/[,.!?;\n]|\s+(?:но|зато|а)\s+/iu)) {
    if (/не (?:нуж[неноаы]+|требуется|интересует|хотим|хочу)|отказываемся от/iu.test(part)) {
      const excluded = detectTopics(part.replace(/не |отказываемся от/giu, ''));
      state.needs = state.needs.filter(id => !excluded.includes(id));
    }
  }
  if (brief.problem && asksForOptions(text)) return showMatches(state);
  const next = Object.keys(labels).find(key => !brief[key]);
  if (next) question(state, next, model);
  else showMatches(state);
}

export function publicInterview(state) {
  return {brief: state.brief, messages: state.messages, choices: state.choices, stage: state.stage,
    field: state.field, revision: state.revision, mode: state.mode, canMatch: Boolean(state.brief.problem),
    requested: state.needs.map(id => topics.find(t => t.id === id)?.label).filter(Boolean),
    matches: state.stage === 'results' ? rankCompanies(state.brief, state.needs) : []};
}
