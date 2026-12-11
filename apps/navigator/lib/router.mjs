import {applyAnswer, showMatches, isSkip, importBrief} from './interview.mjs';
import {normalize} from './matching.mjs';

// Match the entire message. "Привет, нужна CRM" and "До 100 000, если…"
// contain business context, even when they start like a quick reply.
const key = text => normalize(text).trim().replace(/\s+/g,' ').replace(/[.!?…]+$/u, '').trim();
const greeting = /^(?:привет(?:ствую)?|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|здравствуйте всем|доброго времени суток|hello|hi)$/u;
const thanks = /^(?:спасибо(?: большое)?|большое спасибо|благодарю|ок(?:ей)?[, ]+спасибо|понятно[, ]+спасибо)$/u;
const help = /^(?:помощь|помогите|с чего начать|что (?:ты|вы) уме(?:ешь|ете)|что можно сделать|как (?:это работает|начать|пользоваться сервисом)|хочу ии|нужен ии)$/u;
const match = /^(?:покажи(?:те)?|подбери(?:те)?|показать|найти|подобрать|предложи(?:те)?) (?:мне |нам )?(?:варианты|компани(?:ю|и)|решения|исполнител(?:я|ей)|подрядчик(?:а|ов))$/u;
const standalone = {
  business: /^(?:розничный магазин|магазин|розница|торговля|фитнес(?:[ -](?:клуб|центр))?|стоматология|клиника|медицина|строительство|жкх|логистика|образование|производство|услуги|салон красоты|ресторан|кафе|отель|автосервис|автомойка)$/u,
  tools: /^(?:1с(?::\s?бухгалтерия)?|excel|эксель|таблицы(?: excel)?|google sheets|гугл таблицы|crm|битрикс ?24|amocrm|бумажный журнал|(?:все )?вручную)$/u,
  budget: /^(?:(?:от|около|до) )?\d{1,9}(?: \d{3}){0,2}(?: ?[-–—] ?\d{1,9}(?: \d{3}){0,2})? ?(?:тыс\.?|тысяч|млн\.?)? ?(?:₽|руб\.?|рублей|рубля|рубль)$/u,
  timing: /^(?:(?:за|через|в течение) (?:\d{1,3} )?(?:день|дня|дней|недел(?:ю|и|ь)|месяц(?:а|ев)?|квартал(?:а|ов)?)|в (?:этом|следующем) (?:месяце|квартале|году)|до конца (?:недели|месяца|квартала|года))$/u,
};

function nextStep(state) {
  if (state.stage === 'results') return state.needs.length
    ? 'Можно обсудить подбор или спросить, как проверить решение.'
    : 'Уточните задачу или посмотрите каталог участников.';
  return state.pendingQuestion || 'Опишите задачу бизнеса или выберите один из примеров.';
}

export function serviceReply(state, text) {
  const phrase = key(text);
  if (greeting.test(phrase)) return 'Здравствуйте! ' + nextStep(state);
  if (thanks.test(phrase)) return 'Пожалуйста! ' + nextStep(state);
  if (help.test(phrase)) return 'Я помогу описать задачу, выбрать исполнителя из каталога АЦРКК и подготовить проверку решения. ' + nextStep(state);
  if (/^(?:как считается совпадение|что значит процент совпадения|откуда берутся проценты)$/u.test(phrase))
    return 'Процент показывает, какую долю критериев подтверждает каталог. В карточке видно, какие услуги, интеграции и примеры работ нашлись. Стоимость и сроки нужно согласовать с исполнителем.';
  if (/^(?:как (?:оставить|отправить|оформить) заявку|куда (?:ввести|вписать) контакты)$/u.test(phrase))
    return 'Выберите компанию в результатах подбора. В форме укажите имя, фамилию, почту и телефон, затем подтвердите передачу данных и отправьте заявку. В чате контакты не нужны.';
  if (/^(?:\[(?:почта|телефон|ключ)\][ ,;]*)+$/u.test(phrase))
    return 'Контакты укажите в форме после выбора исполнителя. Не отправляйте пароли или ключи в чат. ' + nextStep(state);
  return '';
}

// Return false without mutating state so the model sees the original brief,
// current field and history exactly once.
export function tryLocalIntake(state, text) {
  if (importBrief(state,text)) return true;
  const reply = serviceReply(state,text);
  if (reply) {
    state.messages.push({role:'user',text}, {role:'assistant',text:reply});
    return true;
  }
  const phrase = key(text);
  if (match.test(phrase)) {
    state.messages.push({role:'user',text});
    if (state.brief.problem && state.field !== 'refine') showMatches(state);
    else state.messages.push({role:'assistant',text:'Для подбора нужна задача. ' + nextStep(state)});
    return true;
  }
  const field = state.field;
  const selected = !state.generatedChoices && state.choices.some(item => item.text === text);
  if (isSkip(text) && ['problem','refine'].includes(field)) {
    state.messages.push({role:'user',text}, {role:'assistant',text:'Вспомните один случай, когда вы потеряли время или клиента. Что произошло?'});
    return true;
  }
  // Only accept a short answer in the field it belongs to. In particular,
  // an existing CRM is a tool, not a request to buy one.
  if (standalone[field]?.test(phrase)) {
    applyAnswer(state,text,{facts:{[field]:text}, needs:[]});
    return true;
  }
  if (selected || isSkip(text) ||
      (['problem','refine'].includes(field) && /^(?:сверяем остатки вручную|пропускаем звонки|теряем заявки|долго согласуем договоры)$/u.test(phrase))) {
    applyAnswer(state,text);
    return true;
  }
  return false;
}
