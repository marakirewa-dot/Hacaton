import { detectTopics, industryLabel, isMailTask, normalize, rankCompanies, topics, vetTopics } from './matching.mjs';
import {diagnose,fold,languages,negative,clausesOf} from './language.mjs';
import {say,localPrompt,otherSkip,wantsOptions,foreignFacts,fieldNames,localizedMatches,askMail} from './dialogue.mjs';

export const labels = {problem: 'Задача', business: 'Сфера бизнеса', goal: 'Желаемый результат',
  tools: 'Как работаете сейчас', budget: 'Бюджет', timing: 'Сроки'};
export const unknown = 'Уточним с исполнителем';
const skip = /^(пока )?(не знаю|не определил[аи]?сь|не решили|не определен[оы]?|позже|обсудим позже|пропустить|уточним с исполнителем|пока обсуждаем)[.!]?$/i;
export const isSkip = text => skip.test(normalize(text))||otherSkip(text);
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
  return text.normalize('NFKC').replace(/[\0-\x08\x0b\x0c\x0e-\x1f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').trim()
    .replace(/[\p{L}\d_.%+-]{1,80}@[\p{L}\d.-]{1,180}\.[\p{L}]{2,}/gu, '[почта]')
    .replace(/\+(?:[1-9][\s().-]*)?(?:\d[\s().-]*){8,14}\d(?!\d)/g,'[телефон]')
    .replace(/(?<!\d)(?:(?:\+?7|8)[\s(-]*)?\(?[3489]\d{2}[\s)-]*\d{3}[-\s]*\d{2}[-\s]*\d{2}(?!\d)/g, '[телефон]')
    .replace(/(?:AQV[NME]|sk-|github_pat_|ghp_)[\w-]{16,}/g, '[ключ]');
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
    if (state.needs.includes('mail') && field==='goal') {
      prompt='Что сейчас отнимает больше всего времени при работе с письмами?';
      answers=['Долго ищем нужное письмо','Разбираем входящие вручную','Пропускаем важные письма'];
    }
    if (state.needs.includes('mail') && field==='tools') {
      prompt='Как сотрудники сейчас разбирают входящие и находят переписку?';
      answers=['Ищем вручную в общем ящике','У каждого свой ящик','Используем папки и фильтры'];
    }
    choices = answers.map(text => ({label: text, text}));
  }
  state.generatedChoices = false;
  if (state.language && state.language!=='ru') ({prompt,choices}=localPrompt(state,field));
  if (model?.field === field && model.question && (!state.language || state.language==='ru')) {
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

const previousEmpty='В каталоге пока нет подтверждённого решения по этому описанию. Можно уточнить задачу или скопировать бриф для самостоятельного поиска.';
function recommendation(state,matches) {
  const top = matches[0];
  const coversAll = top && top.criteria.filter(c => c.weight === 5).every(c => c.met);
  const t=k=>say(state.language,k);
  if (!top && state.needs.includes('mailRouting')) return t('routingGap');
  if (!top && state.needs.includes('pbx')) return t('pbxGap');
  if (top && state.needs.length===1 && state.needs[0]==='mailServer') return top.name+' · '+t('serverGap');
  if (state.language && state.language!=='ru') {
    if (!top) return t('nomatch');
    const tasks=top.criteria.filter(c=>c.id && (c.met||c.partial)).map(c=>t(c.id));
    return tasks.join(' / ')+' · '+(coversAll?t('start').replace('{name}',top.name):t('partial'));
  }
  if (state.needs.length===1 && state.needs[0]==='mail' && top) {
    const example=/автомо(?:йк|ек)|салон|автосервис|клиник|запис[ьи]/iu.test([state.brief.business,state.brief.problem].join(' '))
      ? 'Например, клиент перенёс запись. Сможет ли сотрудник быстро найти последнее подтверждённое время, если тема письма не изменилась?'
      : 'Проверьте, сможет ли сотрудник найти последнюю договорённость в длинной цепочке писем.';
    const route=coversAll ? 'У компании «'+top.name+'» стоит запросить демонстрацию поиска писем.' :
      'У компании «'+top.name+'» есть смежный опыт. Возможность поиска именно в почте ещё нужно подтвердить.';
    return 'Сначала проверьте поиск в вашем почтовом ящике. '+example+' '+route+' Попросите отдельно оценить стоимость и срок пробного запуска.';
  }
  return !top
    ? 'Пока не нашёл подтверждённого решения в каталоге. Уточните, что сотрудник получает на входе и какой результат должен получить. Остальные условия останутся в брифе.'
    : coversAll ? 'Я бы начал с компании «' + top.name + '». В каталоге подтверждено ' +
      (state.needs.length === 1 ? 'направление «' : 'несколько направлений — «') +
      top.criteria.filter(c => c.weight === 5).map(c => c.label).join('», «') +
      '». Перед выбором можно обсудить условия или составить план проверки.'
    : 'В каталоге есть частичные совпадения. Перед выбором проверьте, кто закроет каждую часть задачи. Я могу подсказать, что спросить.';
}

export function showMatches(state, addUserMessage = false) {
  if (addUserMessage) state.messages.push({role:'user',text:say(state.language,'match')});
  if (state.clarify) {
    state.messages.push({role:'assistant',text:state.pendingQuestion});
    return;
  }
  state.stage = 'results';
  delete state.pendingQuestion;
  state.field = null;
  state.choices = [];
  state.messages.push({role:'assistant',text:recommendation(state,rankCompanies(state.brief,state.needs))});
}

// Re-evaluate only older, unsuccessful searches. Never replace a client's words
// or change the chat id, revision, or the association between a lead and a chat.
export function refreshEmptySelection(state) {
  if (state.stage!=='results' || state.needs.length || !state.messages.some(m=>m.role==='assistant' && m.text===previousEmpty)) return;
  if (!isMailTask([state.brief.problem,state.brief.goal].join('\n'))) return;
  if (state.messages.some(m=>m.role==='user' && /(?:не нуж|не хот|отказ).{0,35}(?:почт|писем)|(?:почт|писем).{0,20}не нуж/iu.test(m.text))) return;
  const matches=rankCompanies(state.brief,['mail']);
  if (!matches.length) return;
  state.needs=['mail'];
  delete state.pilot;
  const old=state.messages.findLast(m=>m.role==='assistant' && m.text===previousEmpty);
  old.text=recommendation(state,matches);
}

// Accept the exact format produced by the site's copy button. Use the actual
// problem and goal as evidence, never a pasted company name or a score.
export function importBrief(state,text) {
  const lines=text.replace(/\\[ \t]*(?=\r?\n|$)/g,'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const locale=languages.find(l=>say(l,'title')===lines[0]);
  if (!locale) return false;
  const entries=Object.entries(fieldNames(locale));
  if (lines.length!==entries.length+1 && !(lines.length===entries.length+2 && lines.at(-1).startsWith(say(locale,'topics')+' — '))) return false;
  const brief={};
  for (const [i,[field,label]] of entries.entries()) {
    const prefix=label+' — ', line=lines[i+1];
    if (!line.startsWith(prefix) || !line.slice(prefix.length).trim()) return false;
    const value=line.slice(prefix.length).trim();
    if (value!==say(locale,'unknown')) brief[field]=value;
  }
  if (!brief.problem) return false;
  delete state.clarify;
  state.language=locale;
  state.brief=brief;
  state.needs=detectTopics([brief.problem,brief.goal].join('\n'));
  delete state.resultRevision;
  delete state.pilot;
  if (diagnose([brief.problem,brief.goal].join(' ')).kind==='unclearMail') {
    state.stage='intake';
    askMail(state,brief.problem);
    return true;
  }
  state.messages.push({role:'user',text});
  showMatches(state);
  return true;
}
export function beginRevision(state) {
  delete state.clarify;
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
  const intl=state.language && state.language!=='ru';
  const mailRequest = (askingProblem || field==='goal') && isMailTask(text);
  if (model) {
    // An empty field can be deliberate, e.g. monthly losses are not a budget.
    // Keep only verified quotes and intents on a successful model turn.
    Object.assign(brief, model.facts);
    if(askingProblem && !brief.problem && detectTopics(text).length)brief.problem=text;
    if (mailRequest && askingProblem && !brief.problem) brief.problem=text;
    if (skipped && !askingProblem && field) brief[field] = unknown;
    const inferred=model.needs.filter(id=>{
      if (id==='mail') return mailRequest;
      // Generic question answering or CRM are different from looking up a letter.
      if (mailRequest && ['knowledge','crm','documents'].includes(id)) return detectTopics(text).includes(id);
      return true;
    });
    if (brief.problem) state.needs = [...new Set([...state.needs, ...inferred])];
  } else {
    const previous = {...brief};
    if(intl)foreignFacts(brief,text,field);
    else extractLocal(brief, text, field);
    // A CRM that is already in use is context. Keep explicit requests to work with leads.
    const request = text.replace(/(?:вед[её]м(?: запись)?|работаем|пользуемся) (?:в )?(?:crm|црм|битрикс\s?24)|(?:crm|црм|битрикс\s?24) (?:у нас )?(?:уже )?есть/giu, ' ');
    const intentIds = detectTopics(request);
    if (askingProblem) {
      const vague = !intentIds.length &&
        (/не (?:знаю|понимаю)|хочу ии|нужен ии|с чего начать|^привет|^здравствуйте|^помогите[.!]?$/i.test(text)
          || (industryLabel(text) && text.length < 45 && !/теря|долго|проблем|нужно|не успев/i.test(text)) ||
          /^(?:i (?:want|need) ai|we need ai|ich brauche ki|je veux (?:une |de l.)?ia|quiero ia|ai|ki|ia|ии|помогите|нужна помощь)[.!?]*$/i.test(fold(text)));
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
  if (mailRequest && brief.problem && !state.needs.includes('mail')) state.needs.push('mail');
  if (brief.problem && (askingProblem||field==='goal')) {
    const positive=clausesOf(text).filter(c=>!negative.test(c)).join(' ');
    const hard=detectTopics(text);
    if (model && !model.needs.length) state.needs=[...new Set([...state.needs,...hard])];
    if(field==='goal' && state.needs.some(id=>id.startsWith('mail'))){
      const combined=diagnose([brief.problem,brief.goal].join(' '));
      if(combined.kind==='mailRouting'||combined.kind==='mailServer'){
        state.needs=state.needs.filter(id=>!id.startsWith('mail')&&id!=='queue');
        state.needs.push(combined.kind);
      }
    }
    state.needs=vetTopics(positive,state.needs);
  }
  if (skipped && intl && !askingProblem && field) brief[field]=say(state.language,'skip');
  for (const part of clausesOf(text).filter(c=>negative.test(c))) {
    const excluded=detectTopics(part.replace(negative,' '));
    state.needs=state.needs.filter(k=>!excluded.includes(k));
  }
  // Withdraw a service the customer has explicitly ruled out in a later reply.
  for (const part of clausesOf(text)) {
    if (/не (?:нуж[неноаы]+|требуется|интересует|хотим|хочу)|отказываемся от/iu.test(part)) {
      const excluded = detectTopics(part.replace(/не |отказываемся от/giu, ''));
      if (/почт[ауые]|писем|письм[ао]/iu.test(part)) excluded.push('mail');
      state.needs = state.needs.filter(id => !excluded.includes(id));
    }
  }
  if (brief.problem && (asksForOptions(text)||wantsOptions(text))) return showMatches(state);
  const next = Object.keys(labels).find(key => !brief[key]);
  if (next) question(state, next, model);
  else showMatches(state);
}

export function publicInterview(state) {
  return {brief: state.brief, messages: state.messages, choices: state.choices, stage: state.stage, topicIds:state.needs,
    language:state.language||'ru', field: state.field, revision: state.revision, mode: state.mode,
    canMatch: Boolean(state.brief.problem && !state.clarify),
    requested: state.needs.map(id => state.language && state.language!=='ru' ?say(state.language,id):topics.find(t => t.id === id)?.label).filter(Boolean),
    matches: state.stage === 'results' ? localizedMatches(state,rankCompanies(state.brief,state.needs)) : []};
}
