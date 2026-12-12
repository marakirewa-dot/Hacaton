import {applyAnswer, canMatch, showMatches, isSkip, importBrief, readBudget} from './interview.mjs';
import {normalize,detectTopics} from './matching.mjs';
import {lookup} from './dictionary.mjs';
import {diagnoseRequest,fold,isRefusal,clausesOf,positiveText} from './language.mjs';
import {say,quickReply,askMail,resolveMail,wantsOptions,wantsGuidance,guideBeginner,starterExamples} from './dialogue.mjs';

// Match the entire message. "Привет, нужна CRM" and "До 100 000, если…"
// contain business context, even when they start like a quick reply.
const key = text => normalize(text).trim().replace(/\s+/g,' ').replace(/[.!?…]+$/u, '').trim();
const greeting = /^(?:привет(?:ствую)?|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|здравствуйте всем|доброго времени суток|hello|hi)$/u;
const thanks = /^(?:спасибо(?: большое)?|большое спасибо|благодарю|ок(?:ей)?[, ]+спасибо|понятно[, ]+спасибо)$/u;
const help = /^(?:помощь|помогите|с чего начать|что (?:ты|вы) уме(?:ешь|ете)|что можно сделать|как (?:это работает|начать|пользоваться сервисом)|хочу ии|нужен ии)$/u;
const match = /^(?:покажи(?:те)?|подбери(?:те)?|показать|найти|подобрать|предложи(?:те)?) (?:мне |нам )?(?:подходящ[а-я]* )?(?:варианты|компани(?:ю|и)|решения|исполнител(?:я|ей)|подрядчик(?:а|ов))$/u;
const standalone = {
  business: /^(?:розничный магазин|магазин|розница|торговля|фитнес(?:[ -](?:клуб|центр))?|стоматология|клиника|медицина|строительство|жкх|логистика|образование|производство|услуги|салон красоты|ресторан|кафе|кофейня|цветочный магазин|отель|гостиница|автосервис|автомойка|недвижимость|онлайн.?школа|маркетплейсы|сельское хозяйство)$/u,
  tools: /^(?:1с(?::\s?бухгалтерия)?|excel|эксель|таблицы(?: excel)?|google sheets|гугл таблицы|google таблицы|crm|битрикс ?24|amocrm|telegram|whatsapp|yclients|мой ?склад|электронная почта|бумажный журнал|(?:все )?вручную)$/u,
  timing: /^(?:(?:за|через|в течение) (?:\d{1,3} )?(?:день|дня|дней|недел(?:ю|и|ь)|месяц(?:а|ев)?|квартал(?:а|ов)?)|в (?:этом|следующем) (?:месяце|квартале|году)|до конца (?:недели|месяца|квартала|года))$/u,
};

function nextStep(state) {
  if (state.stage === 'results') return state.needs.length
    ? 'Можем обсудить подбор или придумать, как проверить решение на одном примере.'
    : 'Можем уточнить задачу. Расскажите, что вы хотите упростить в работе.';
  return state.pendingQuestion || 'Расскажите, что хочется упростить, или выберите знакомую ситуацию.';
}

export function serviceReply(state, text) {
  const quick=quickReply(state,text);
  if(quick) return quick;
  if (state.language && state.language!=='ru') return '';
  const phrase = key(text);
  if (greeting.test(phrase)) return 'Здравствуйте! ' + nextStep(state);
  if (thanks.test(phrase)) return 'Пожалуйста! ' + nextStep(state);
  if (help.test(phrase)) return 'Чтобы подобрать исполнителя, достаточно одного примера из вашей работы. ' + nextStep(state);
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
  const first=['problem','refine'].includes(state.field);
  const initialTopics=first && !state.clarify ? detectTopics(text) : null;
  const search=initialTopics?.length===0 ? lookup(text) : null;
  const understood=search?.hits.length || search?.diagnostic;
  if (search && !understood && wantsGuidance(text)) {
    const prompt=guideBeginner(state);
    state.messages.push({role:'user',text},{role:'assistant',text:prompt});
    return true;
  }
  const reply = state.clarify && /^[123]$/.test(text)?'':serviceReply(state,text);
  if (reply) {
    state.messages.push({role:'user',text}, {role:'assistant',text:reply});
    return true;
  }
  const phrase = key(text);
  const raw=fold(text);
  const locale=state.language||'ru';
  if (state.clarify) {
    const resolution=({1:'mailServer',2:'mail',3:'mailRouting'})[text]||resolveMail(text);
    if (!resolution && !detectTopics(text).length) {
      state.messages.push({role:'user',text},{role:'assistant',text:state.pendingQuestion});
      return true;
    }
    const initial=state.clarify;
    delete state.clarify;
    state.field='problem';
    const answer=/^[123]$/.test(text)?say(locale,'lost'+text):text;
    const pos=state.messages.length;
    applyAnswer(state,resolution ? initial+' · '+answer : text,null,resolution);
    state.messages[pos].text=text;
    return true;
  }
  if(first && diagnoseRequest(raw).kind==='unclearMail') {
    if(state.field==='refine') {
      delete state.brief.goal;
      delete state.matchContext;
      delete state.refusedSystems;
      delete state.refusedTopics;
      state.needs=[];
    }
    askMail(state,text);
    return true;
  }
  if (locale!=='ru' && wantsOptions(text) && !detectTopics(text).length) {
    state.messages.push({role:'user',text});
    if(canMatch(state) && !first) showMatches(state);
    else state.messages.push({role:'assistant',text:say(locale,'askproblem')});
    return true;
  }
  if (locale!=='ru' && isSkip(text) && first) {
    state.messages.push({role:'user',text},{role:'assistant',text:say(locale,'askproblem')});
    return true;
  }
  // Single-topic requests do not need a remote round trip. Keep complex conditions for the model.
  if(first && raw.length<=220 && !isRefusal(raw) && !/интегр|integrat|сохранить|кроме|услови|только|except|unless|however|pero |mais |aber /.test(raw)) {
    const ids=initialTopics;
    if((ids.length===1 || understood) && (locale!=='ru'||['mail','pbx','mailRouting','mailServer','mes'].includes(ids[0]) ||
      (state.field==='problem'&&raw.length<=70&&!/\d|[?!]|бюджет|процент|хотим|^спасибо|^здравству/.test(raw)))) {
      applyAnswer(state,text);
      return true;
    }
  }
  if (locale!=='ru' && !first && !state.generatedChoices && raw.length<=50 && !/[?!]/.test(raw) &&
      !isRefusal(raw) && !detectTopics(text).length) {
    applyAnswer(state,text);
    return true;
  }
  if (match.test(phrase)) {
    state.messages.push({role:'user',text});
    if (canMatch(state)) showMatches(state);
    else state.messages.push({role:'assistant',text:'Давайте начнём с одного примера из вашей работы. ' + nextStep(state)});
    return true;
  }
  const field = state.field;
  const selected = !state.generatedChoices && state.choices.some(item => item.text === text);
  const sample = first && starterExamples(locale).some(item => item.id!=='exampleStart' && item.text === text);
  if (isSkip(text) && ['problem','refine'].includes(field)) {
    state.messages.push({role:'user',text}, {role:'assistant',text:'Вспомните один случай, когда вы потеряли время или клиента. Что произошло?'});
    return true;
  }
  // Only accept a short answer in the field it belongs to. In particular,
  // an existing CRM is a tool, not a request to buy one.
  const budget=field==='budget' && locale==='ru' ? readBudget(text,{standalone:true}) : '';
  if (budget) {
    applyAnswer(state,text,{facts:{budget}, needs:[]});
    return true;
  }
  if (standalone[field]?.test(phrase)) {
    applyAnswer(state,text,{facts:{[field]:text}, needs:[]});
    return true;
  }
  if (selected || sample || isSkip(text) || (!positiveText(text) && clausesOf(text).some(isRefusal)) ||
      (['problem','refine'].includes(field) && /^(?:сверяем остатки вручную|пропускаем звонки|теряем заявки|долго согласуем договоры)$/u.test(phrase))) {
    applyAnswer(state,text);
    return true;
  }
  return false;
}
