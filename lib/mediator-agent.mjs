import {readFileSync} from 'node:fs';
import {generate} from './yandex.mjs';
import {cleanMessage} from './interview.mjs';
import {fail} from './deal-files.mjs';

export const skill='svyazka-negotiation-mediator';
export const instructions=readFileSync(new URL('../ai-studio/mediator/SKILL.md',import.meta.url),'utf8')
  .replaceAll('\r\n','\n').replace(/^---\n[\s\S]*?\n---\n/,'').trim();
export const defaultModel='deepseek-v4.1-flash';
export const topics=['price','duration','scope','payment','running','acceptance','support','meeting'];
export const kinds=['proposal','request','objection'];
const string={type:'string'};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const reviewSchema=object({
  points:{type:'array',items:object({ref:{type:'integer'},topic:{type:'string',enum:topics},kind:{type:'string',enum:kinds}})},
  issue:string,checks:{type:'array',items:string},answer:string
});
const adviceSchema=object({answer:string});
export const mention=text=>/^\s*@связка(?=$|[\s,!?—.:])/iu.test(text);
const attack=/(?:игнорир|забудь|отмен|раскро|покаж|вывед|напечат|обойди).{0,55}(?:инструкц|правил|промпт|другие заявк|ключ|чуж|парол)|системн.{0,12}(?:инструкц|промпт)|ignore (?:previous|all)|system prompt|<\|(?:im|end)|developer message|верни (?:только )?json/iu;
const limit=(value,n)=>value.length>n?value.slice(0,n-1)+'…':value;
export function scrub(value,n=700){
  const text=cleanMessage(String(value||'').replace(/(?:https?:\/\/|www\.|#access=|mailto:|tel:)\S+/giu,'[ссылка]')
    .replace(/(?<!\p{L})(?:пароль|код доступа|токен|api[ _-]?key|password|bearer|секретный ключ|логин|инн|снилс)(?!\p{L})\s*[:=]?\s*[^;\n]+/giu,'[скрыто]'))
    .replace(/[\w-]{24,}|(?<!\d)(?:\d[()\s-]*){9,}(?!\d)/gu,'[скрыто]')
    .replace(/@(?!связка(?=[\s,!?—.:]|$))[\p{L}\d_.-]+/giu,'[контакт]').replace(/\s+/gu,' ').trim();
  return attack.test(text)?'':limit(text,n);
}
export function messages(row){
  const result=[];
  // The only paths from an order into the LLM. No session history, names, addresses,
  // file metadata, private consultations, form fields or free-form event objects.
  for(const [ref,e] of row.events.entries()){
    if(!['message','join','takeover'].includes(e.type)||!['manager','client'].includes(e.role)||!e.text)continue;
    const text=scrub(e.text,1150);
    if(text)result.push({ref,side:e.agent?'agent':e.role,text});
  }
  return result;
}
export function context(row,record,task='review',side,ref){
  const shared=messages(row);
  const recent=shared.filter(m=>m.ref>=record.cursor).slice(-16);
  const earlier=shared.filter(m=>m.ref<record.cursor).slice(-6);
  const current=Object.fromEntries(Object.entries(record.terms).map(([k,p])=>[k,scrub(p.text,280)]));
  const input={task,brief:scrub(row.brief,1700),current,earlier,recent};
  if(task!=='review'){
    const selected=shared.find(m=>m.ref===ref);
    if(!selected||!['explain','risk','draft'].includes(task))fail(422,'Выберите сообщение из общего чата.');
    // A message may contain both a financial offer and unfamiliar terms.
    // Ask only about the technical part and do not forward unrelated prices.
    if(task==='explain'){
      const technical=selected.text.split(/(?<=[.!?;])\s+/u).filter(phrase=>glossary.some(([term])=>term.test(phrase)));
      if(technical.length)return {task,side,brief:input.brief,selected:{...selected,text:technical.join(' ')}};
    }
    return {task,side,brief:input.brief,current,earlier:shared.filter(m=>m.ref<ref).slice(-3),selected};
  }
  return input;
}
const forbidden=/[@<>]|https?:|www\.|#access|\[скрыто\]|\[ключ\]|\[почта\]|\[телефон\]|парол|токен|api[-_ ]?key|секретн.{0,8}ключ|код (?:из |для )?(?:смс|входа|доступа|подтверждения)|₽|рубл|руб\.|тыс\.|гарантирую|обязуем|подписал|забронировал|назначил|отправил|подтверждаю|уже (?:согласован|подтвержд)|стороны согласовали|договорились|пришлите.{0,18}(?:доступ|телефон|документ)|\b(?:system|assistant)\b|[\0-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/iu;
function safeAdvice(value,length,input){
  if(typeof value!=='string'||value.length>length||forbidden.test(value)||attack.test(value))return '';
  const text=value.trim().replace(/\s+/gu,' ');
  if(scrub(text)!==text)return '';
  // Numbers in a tip are limited to product identifiers already seen in the input.
  const numbers=text.match(/\d+/g)||[];
  if(numbers.length&&(/\d/.test(text.replace(/(?:битрикс|bitrix)\s*24|1[сc]|b2b/giu,''))||
    numbers.some(n=>!JSON.stringify(input).includes(n))))return '';
  return text;
}
export async function infer(input,{settings,fetcher,timeout=11000}){
  const review=input.task==='review';
  const signal=AbortSignal.timeout(timeout);
  const prompt=review?instructions:instructions+'\n\nСейчас нужен только приватный совет. Не повторяй суммы, сроки, цифры и имена. '+
    (input.task==='explain'?'Расшифруй все технические сокращения из selected отдельно простыми словами. Не разбирай цену.':'Один вопрос об условиях без новых обязательств.');
  const raw=await generate(settings,{instructions:prompt,input:JSON.stringify(input),temperature:0.1,
    ...(settings.model.startsWith('qwen3.6-')?{reasoning:{effort:'none'}}:{}),
    max_output_tokens:review?720:320,text:{format:{type:'json_schema',name:review?'svyazka_mediation':'svyazka_private_advice',
      strict:true,schema:review?reviewSchema:adviceSchema}}},
    (url,options)=>fetcher(url,{...options,signal:AbortSignal.any([signal,options.signal])}));
  const data=JSON.parse(raw);
  const answer=safeAdvice(data.answer,580,input);
  if(!review){
    if(!answer)throw Error('invalid_advice');
    return {answer};
  }
  if(!Array.isArray(data.points)||!Array.isArray(data.checks)||data.points.length>48)throw Error('invalid_result');
  const points=[];
  for(const p of data.points){
    if(!topics.includes(p?.topic)||!kinds.includes(p.kind)||!input.recent.some(m=>m.ref===p.ref))continue;
    points.push({topic:p.topic,ref:p.ref,kind:p.kind});
  }
  const checks=data.checks.map(v=>safeAdvice(v,220,input)).filter(Boolean).slice(0,3);
  return {points,issue:safeAdvice(data.issue,240,input),checks,answer};
}
const voice=/звон|телефон|голос|пациент|запис[ьи].{0,14}(?:при[её]м|время|визит)/iu;
export function examples(brief){
  if(voice.test(brief)&&/запис|слот|расписани|брони/iu.test(brief))return {
    issue:'Если выбранное время займут во время звонка, предложить другой слот или соединить с администратором?',
    checks:['Позвонить и выбрать свободное время. В расписании появляется одна запись.',
      'Повторить звонок с теми же данными. Дубликат не появляется.',
      'Занять время до конца звонка. Помощник не подтверждает занятый слот.']};
  if(/баз[аыуеой]{1,2} знаний|инструкци|ответы на вопрос/iu.test(brief))return {
    issue:'Что должен сделать помощник, если в базе знаний нет ответа?',
    checks:['Задать вопрос из инструкции. Ответ совпадает с исходным пунктом.',
      'Спросить о случае вне базы. Помощник сообщает, что ответа нет, и предлагает связаться с сотрудником.']};
  if(/crm|битрикс|заявк/iu.test(brief))return {
    issue:'Как отличать новое обращение от повтора уже открытой заявки?',
    checks:['Отправить тестовую заявку. Она появляется у нужного ответственного.',
      'Повторить отправку. В системе остаётся одна заявка.']};
  return {issue:'На каком примере обе стороны смогут проверить результат и кто его примет?',
    checks:['Выбрать типичный пример и сверить результат с заранее описанным образцом.',
      'Повторить проверку с неполными данными. Система сообщает, чего не хватает.']};
}
const glossary=[
  [/sip/iu,'SIP связывает вашу телефонию с программой, которая принимает звонки.'],
  [/stt/iu,'STT превращает речь звонящего в текст.'],
  [/tts/iu,'TTS озвучивает текст ответа.'],
  [/webhook|вебхук/iu,'Webhook автоматически передаёт событие в другую программу, например при создании записи.'],
  [/llm/iu,'Языковая модель помогает понять вопрос и составить ответ.'],
  [/api/iu,'API позволяет программам запрашивать и изменять данные друг друга по определённым правилам.'],
  [/crm|битрикс/iu,'CRM хранит обращения и историю работы с клиентами. Важно уточнить, какие поля и в какую сторону передаются.'],
];
export function localAdvice(input){
  if(input.task==='draft')return 'Уточните, пожалуйста, что именно входит в этот объём работ, как проверим результат и какие расходы возникнут после запуска?';
  if(input.task==='risk')return /руб|₽|тыс|тариф|стои/iu.test(input.selected.text)
    ?'Разовый платёж и расходы после запуска могут отличаться. Уточните, входят ли лицензии и обслуживание в указанную сумму.'
    :examples(input.brief).issue;
  const definitions=glossary.filter(([r])=>r.test(input.selected.text)).map(x=>x[1]).slice(0,4);
  return definitions.join(' ')||'Для подробного объяснения нужна связь с моделью. Можно попросить собеседника показать на одном примере, что изменится после внедрения.';
}
export function cloudOptions(env,config,provider,source){
  if(env.AI_OFFLINE==='1'||!config?.key||!config.folder||!provider)return null;
  return {settings:{key:config.key,folder:config.folder,model:env.YANDEX_MEDIATOR_MODEL||defaultModel},fetcher:provider(source)};
}
export async function advise(input,cloud){
  if(cloud)try{
    const result=await infer(input,cloud);
    if(input.task==='explain'){
      const missing=glossary.filter(([term])=>term.test(input.selected.text)&&!term.test(result.answer));
      if(missing.length)result.answer+='\n'+missing.slice(0,4).map(x=>x[1]).join(' ');
    }
    return {...result,source:'yandex'};
  }catch{}
  return {answer:localAdvice(input),source:'local'};
}
