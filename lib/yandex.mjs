import {readFileSync} from 'node:fs';
import {labels} from './interview.mjs';
import {topics, normalize} from './matching.mjs';

const instructions = readFileSync(new URL('../agent-instructions.md', import.meta.url), 'utf8');
const fields = Object.keys(labels);
const typeString = {type: 'string'};
const topicIds = topics.map(t => t.id);
const schema = {
  type: 'object', additionalProperties: false, required: ['facts', 'needs', 'field', 'question', 'options'],
  properties: {
    facts: {type: 'object', additionalProperties: false, required: fields,
      properties: Object.fromEntries(fields.map(k => [k, typeString]))},
    needs: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['id', 'quote'],
      properties: {id: {type: 'string', enum: topicIds}, quote: typeString}}},
    field: {type: 'string', enum: [...fields, 'ready']}, question: typeString,
    options: {type: 'array', items: typeString},
  },
};

export function yandexSettings(env) {
  if (env.AI_OFFLINE === '1') return {skills:[]};
  let skills = [];
  if (env.YANDEX_SKILLS) {
    try {
      const refs = JSON.parse(env.YANDEX_SKILLS);
      skills = ['brief-interview','service-routing','acrkk-match','pilot-brief'].map(name => {
        const {id, version} = refs[name];
        if (!/^skill_[a-z0-9_-]+$/i.test(id) || !/^[1-9]\d*$/.test(version)) throw Error('skill');
        return {type:'skill_reference', skill_id:id, version:String(version)};
      });
    } catch { console.warn('Проверьте версии навыков. Для плана проверки будет использована модель без инструментов.'); }
  }
  return {key: env.YANDEX_API_KEY?.trim(), folder: env.YANDEX_FOLDER_ID?.trim(),
    model: env.YANDEX_MODEL?.trim() || 'deepseek-v4.1-flash', promptId: env.YANDEX_PROMPT_ID?.trim(), skills};
}
export function validateExtraction(output, message) {
  if (!output?.facts || !fields.every(k => typeof output.facts[k] === 'string') ||
      !Array.isArray(output.needs) || !Array.isArray(output.options) || ![...fields, 'ready'].includes(output.field)) {
    throw new Error('schema');
  }
  const isQuote = value => typeof value === 'string' && value.trim().length > 0 &&
    !/\[(телефон|почта)\]/iu.test(value) &&
    !/\[ключ\]/iu.test(value) && normalize(message).includes(normalize(value.trim()));
  const facts = Object.fromEntries(fields.filter(k => isQuote(output.facts[k]))
    .map(k => [k, output.facts[k].trim().slice(0, 900)]));
  const needs = output.needs.filter(t => t && topicIds.includes(t.id) && isQuote(t.quote)).map(t => t.id);
  const blocked = /https?:|@|[\r\n]|\d\s*%|телефон для связи|номер (?:вашего )?телефона|почт[уы]|фио|парол[ья]|\[(телефон|почта)\]/iu;
  const validQuestion = typeof output.question === 'string' && /^[^?\n]{4,210}\?$/u.test(output.question)
    && !blocked.test(output.question);
  const options = output.options.filter(s => typeof s === 'string' && s.trim() && s.length < 72 &&
    !blocked.test(s)).slice(0, 3);
  return {facts, needs, field: output.field, question: validQuestion ? output.question : '', options};
}

export async function generate(settings, params, fetcher = fetch) {
  const agent = params.prompt ? {} : {
    model:'gpt://' + settings.folder + '/' + settings.model, temperature:0.3,
    ...(settings.model === 'deepseek-v4.1-flash' ? {reasoning:{effort: params.tools ? 'low' : 'none'}} : {}),
  };
  const options = {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(params.tools ? 45000 : 17000),
    headers: {'Content-Type': 'application/json', Authorization: 'Api-Key ' + settings.key,
      'OpenAI-Project': settings.folder, 'x-data-logging-enabled': 'false'},
    body: JSON.stringify({...agent,...params,store:false}),
  };
  const send = () => fetcher('https://ai.api.cloud.yandex.net/v1/responses', options);
  let response;
  try { response = await send(); } catch (error) {
    // Retry only when a connection was never established. Other failures may be billed.
    if (error.cause?.code !== 'UND_ERR_CONNECT_TIMEOUT' || options.signal.aborted) throw error;
    response = await send();
  }
  if (!response.ok) throw new Error('http_' + response.status);
  const data = await response.json();
  if (data.status !== 'completed') throw new Error('incomplete');
  const last = data.output?.findLast(part => part.type === 'message' && part.role !== 'user');
  const answer = last?.content?.filter(part => part.type === 'output_text').map(part => part.text).join('').trim();
  if (!answer) throw new Error('empty');
  return answer;
}

export async function understand(settings, state, message, fetcher = fetch) {
  const input = JSON.stringify({language:state.language||'ru',brief: state.brief, currentField: state.field, selectedDirections: state.needs,
    recentMessages: state.messages.slice(-6), directions: Object.fromEntries(topics.map(t => [t.id, t.label])), message});
  const options = settings.promptId ? {prompt: {id: settings.promptId}} :
    {instructions: [instructions, settings.extraInstructions].filter(Boolean).join('\n\n')};
  const answer = await generate(settings,{...options,input,max_output_tokens:1200,
    text:{format:{type:'json_schema',name:'interview_turn',strict:true,schema}}},fetcher);
  return validateExtraction(JSON.parse(answer), message);
}
