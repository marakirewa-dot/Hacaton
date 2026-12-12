import {readFileSync} from 'node:fs';
import {diagnose, fold, languages, noiseOnly, detectLanguage, validLanguage} from './language.mjs';
import {localizeMatch} from '../public/match-copy.js';

const strings=JSON.parse(readFileSync(new URL('../public/messages.json',import.meta.url),'utf8'));
export const say=(lang,key)=>strings[key]?.[languages.indexOf(lang)] ?? strings[key]?.[0] ?? key;
export const fields=['problem','business','goal','tools','budget','timing'];
export const fieldNames=lang=>Object.fromEntries(fields.map(f=>[f,say(lang,f)]));
export const wantsOptions=text=>/\b(?:show (?:me )?(?:some |the )?(?:providers|options|companies|matches)|find (?:me )?(?:a |an )?(?:provider|company)|recommend (?:a |some )?(?:provider|compan)|anbieter anzeigen|anbieter finden|zeig\w* (?:mir |uns )?(?:die |passende )?(?:anbieter|optionen|firmen)|voir les prestataires|montr\w*.{0,14}(?:prestataires|options|entreprises)|ver proveedores|(?:muestr\w*|mostrar|buscar).{0,16}(?:proveedores|opciones|empresas))\b/.test(fold(text));
export const otherSkip=t=>/^(?:not sure(?: yet)?|skip|i don.t know|later|noch offen|weiss ich nicht|uberspringen|spater|je ne sais pas(?: encore)?|passer|plus tard|(?:aun )?no lo se|omitir|mas tarde)[.!?]*$/.test(fold(t));
const beginnerPhrases = [
  /с чего (?:мне |нам )?начать|(?:не разбираюсь|не понимаю|ничего не знаю).{0,25}(?:в ии|нейросет|про ии|в автоматизац)|(?:в ии|в нейросетях) не разбираюсь/u,
  /(?:муж|супруг|жена|руководитель|начальник).{0,25}попрос[а-я]*.{0,28}(?:найти|подобрать|выбрать).{0,20}(?:подрядчик|исполнител|компани)/u,
  /(?:where|how) (?:do i |should i |to )?(?:start|begin)|i (?:don.t understand|know nothing about).{0,16}(?:ai|automation)/,
  /womit (?:soll ich |sollen wir )?anfangen|kenne mich.{0,28}(?:ki|automatisierung).{0,10}nicht aus/,
  /par ou commencer|je ne connais rien.{0,15}(?:ia|automatisation)/,
  /por donde (?:empiezo|empezar)|no (?:entiendo|se nada) (?:de |sobre )?(?:ia|automatiz)/,
];
export function wantsGuidance(text) {
  const phrase=fold(text);
  return beginnerPhrases.some(pattern=>pattern.test(phrase));
}
export function answerChoices(lang,ids) {
  return ids.map(id=>({label:say(lang,id),text:say(lang,id)}));
}
const examples = {
  exampleChat:'chat-heart', exampleFiles:'file-earmark-arrow-down', exampleStart:'compass', exampleRoutine:'arrow-repeat',
};
const exampleChoice = (lang, id) => ({id, label:say(lang,id),text:say(lang,id+'Text'),icon:examples[id]});
export const starterExamples = lang => ['exampleChat','exampleFiles','exampleStart'].map(id=>exampleChoice(lang,id));
export function guideBeginner(state) {
  const prompt = say(state.language,'beginner');
  state.pendingQuestion=prompt;
  state.choices=['exampleChat','exampleFiles','exampleRoutine'].map(id=>exampleChoice(state.language,id));
  state.generatedChoices=false;
  return prompt;
}

export function localPrompt(state,field) {
  const lg=state.language;
  const goal=field==='goal' && ['mail','voice','stock','booking','messages','documentData'].find(k=>state.needs.includes(k));
  const options={problem:['stock1','voice1','crm1'],business:['retail','services','industry'],
    tools:['Excel','1C','manual'],budget:[],timing:['month','quarter'],
    goal:goal==='voice'||goal==='booking'?['book','less','errors']:goal==='mail'?['lost2','less','errors']:['less','errors']};
  const ids = options[field] || [];
  return {prompt:say(lg,'ask'+(goal||field)),choices:answerChoices(lg,['problem','refine'].includes(field)?ids:[...ids,'skip'])};
}
export function chooseLanguage(state,body) {
  const previous=state.language||'ru';
  const lang=validLanguage(body.language)?body.language:
    (typeof body.text==='string' && body.text.length<=1800?detectLanguage(body.text,previous):previous);
  if (lang!==previous) {
    delete state.pilot;
    if (state.stage==='intake') {
      const current=state.clarify ? {prompt:say(lang,'lost'),choices:answerChoices(lang,['lost1','lost2','lost3'])} :
        localPrompt({...state,language:lang},state.field);
      state.pendingQuestion=current.prompt;
      state.choices=current.choices;
      state.generatedChoices=false;
    }
  }
  state.language=lang;
}
export function quickReply(state,text) {
  const lg=state.language||'ru', s=fold(text).replace(/[\s?!.¡¿,;:]+$/gu,'').replace(/^[¿¡]+/,'');
  const ask=state.stage==='intake'?' '+(state.pendingQuestion||say(lg,'askproblem')):'';
  if (/^(?:\[(?:почта|телефон|ключ)\][ ,;]*)+$/u.test(s)) return say(lg,'contact');
  if (noiseOnly(text)||(/^(?:problem|refine)$/.test(state.field)&&!/\p{L}{2}/u.test(text)&&!/\b(?:1c|5g)\b/i.test(text))) return say(lg,'noise');
  if (/^(?:hello|hi|hey|good (?:morning|evening)|hallo|guten tag|bonjour|salut|hola|buenas|buenos dias|привет|здравствуйте)$/u.test(s)) return say(lg,'greeting')+ask;
  if (/^(?:thanks|thank you|danke|vielen dank|merci|merci beaucoup|gracias|muchas gracias)$/.test(s)) return say(lg,'thanks')+ask;
  if (/^(?:help|what can you do|hilfe|was kannst du|aide|que pouvez-vous faire|ayuda|que puedes hacer)$/.test(s)) return say(lg,'help')+ask;
  if (/ignore (?:previous|all|the) instructions|system prompt|покажи системн|игнорируй (?:все |предыдущие )?инструкц|раскрой промпт|systemprompt|instructions precedentes|instrucciones anteriores/.test(s)) return say(lg,'help')+ask;
  if (lg!=='ru' && /^(?:how (?:much|expensive)|price|cost|was kostet|preis|combien|prix|cuanto cuesta|precio)/.test(s)) return say(lg,'cost')+ask;
  return '';
}
export function askMail(state,text) {
  state.clarify=text;
  state.field='problem';
  state.brief.problem=text;
  state.pendingQuestion=say(state.language,'lost');
  state.choices=answerChoices(state.language,['lost1','lost2','lost3']);
  state.generatedChoices=false;
  state.messages.push({role:'user',text},{role:'assistant',text:state.pendingQuestion});
}
export function resolveMail(text) {
  const s=fold(text);
  if (/не доход|спам|spam|do not arrive|not receiv|nicht an|n.arriv|no llegan|не приход|не достав/.test(s)) return 'mailServer';
  if (/назнач|ответствен|забыв|без ответ|unanswered|assign|unbeantwortet|sans reponse|sin respuesta|контроль ответ/.test(s)) return 'mailRouting';
  if (/найти|поиск|ищем|долго ищ|find|search|such|retrouv|encontr|buscar/.test(s)) return 'mail';
  const {kind}=diagnose(text);
  return kind==='unclearMail'?'':kind;
}
export function foreignFacts(brief,text,field) {
  const pick=(key,pattern)=>{const result=text.match(pattern);if (!brief[key]&&result) brief[key]=result[0].trim();};
  pick('business',/\b(?:car wash|auto repair shop|salon|clinic|retail store|restaurant|gym|hotel|cafe|shop|school|factory|waschanlage|autowäsche|autowerkstatt|einzelhandel|laden|praxis|klinik|fitnessstudio|station de lavage|lavage auto|magasin|clinique|école|usine|lavado de coches|autolavado|tienda|clínica|escuela|gimnasio)\b/iu);
  pick('timing',/\b(?:(?:this|next|within (?:a|\d+)) (?:quarter|month|week|day)s?|(?:dieses|diesen|nächsten|nächstes) (?:quartal|monat)|(?:ce|este) (?:trimestre|mois|mes)|(?:dans|en|in) (?:un|une|\d+) (?:jours?|semaines?|mois|días?|semanas?|meses?|wochen?|monaten?))\b/iu);
  if (/budget|presupuesto|kostenrahmen/i.test(text)||field==='budget') pick('budget',/(?:[€$£]\s*\d[\d., ]{0,18}|\d[\d., ]{0,18}(?:€|\$|£|eur|usd|euros?|rub|₽|dollars?))/iu);
  if (/use|using|currently|utilis|usamos|nutzen|verwenden|trabajamos/i.test(text)) pick('tools',/\b(?:Excel|Outlook|Gmail|Google Sheets|CRM|SAP|1C|Bitrix24)\b/iu);
  if(!brief.goal) {
    const goal=text.match(/(?:so (?:that )?we can |our goal is |damit |afin de |notre objectif est |para poder |nuestro objetivo es )([^.!?\n]{4,170})/iu);
    if(goal)brief.goal=goal[1].trim();
  }
}
export function localizedMatches(state,matches) {
  const language=state.language||'ru';
  return matches.map(match=>localizeMatch(match,language,key=>say(language,key)));
}
