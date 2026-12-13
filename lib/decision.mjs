import {validNumbers,summary} from '../public/impact.js';
import {paymentCase} from './investigation.mjs';
import {companyAllowed} from './company-choice.mjs';
import {readFileSync} from 'node:fs';

const directory=JSON.parse(readFileSync(new URL('../public/ai-market.json', import.meta.url),'utf8'));
// Keep the units next to the number. A price, a budget cap and a monthly loss are distinct.
export function extract(kind,line) {
  const x={};
  line=line.toLowerCase().replaceAll('ё','е').replace(/(?<=\d)[ \u00a0\u202f](?=\d{3}(?:\D|$))/gu,'');
  function get(pattern){
    const m=[...line.matchAll(pattern)].at(-1);
    if(m)return Number(m[1].replace(',','.'))*(m[2]?.startsWith('тыс')?1000:m[2]==='млн'?1e6:1);
  }
  if(kind==='calls'){
    x.volume=get(/(?:пропуска[а-я]*|пропущено|теря[а-я]*|упуска[а-я]*|не отвеча[а-я]* на)\s+(?:около |до |по )?(\d+)\s*(?:входящих\s+)?(?:звонк|вызов|обращени)/gu)
      ??get(/(\d+)\s+пропущенн[а-я]*\s+(?:входящих\s+)?(?:звонк|вызов|обращени)/gu);
    x.recover=get(/(?:верн[уе]|возвращ|сохрани|перехват|обработа)[а-я ]{0,26}(\d+(?:[.,]\d+)?)\s*%/gu);
    x.conversion=get(/(?:конверсия(?: в [а-я]+)?|приходят|доходит до [а-я]+)[^\d.!?]{0,18}(\d+(?:[.,]\d+)?)\s*%/gu)
      ??get(/(\d+(?:[.,]\d+)?)\s*%\s*(?:клиентов |звонков |из них )?(?:доходят|приходят|приходит|заканчива[а-я]+ визитом)/gu);
    if(/кажд(?:ый|ая) четверт[а-я]* [^.!?]{0,20}(?:приход|визит|прием|покуп)/u.test(line))x.conversion=25;
    if(/кажд(?:ый|ая) пят[а-я]* [^.!?]{0,20}(?:приход|визит|прием|покуп)/u.test(line))x.conversion=20;
    x.margin=get(/марж[аиуы]?(?![^.!?]{0,14}месяц)[^\d.!?]{0,28}(\d+(?:[.,]\d+)?)\s*(тыс[а-я]*\.?|млн)?\s*(?:₽|руб)/gu);
  }else{
    x.volume=get(/(\d+)\s*(?:разных |входящих )?(?:счет[ао]|накладн|заявок|документ|операци|файл|обращени|заказ|писем)/gu);
    x.before=get(/(?:занима[а-я]+|сейчас|тратим|уходит|с|по)\s*(\d+(?:[.,]\d+)?)\s*мин/gu);
    x.after=get(/(?:до|после проверки|цел[ьи]|станет)\s*(\d+(?:[.,]\d+)?)\s*мин/gu);
    x.hour=get(/(?:час|часа|ставка)[^.!?\d]{0,26}(\d+(?:[.,]\d+)?)\s*(тыс[а-я]*\.?)?\s*(?:₽|руб)/gu)??get(/(\d+)\s*(?:₽|руб[а-я.]*)\s*(?:за |в |\/)час/gu);
  }
  if(!/месяц|ежемесяч|\/мес/u.test(line)||/в день|за день|в неделю|ежеднев|за неделю|в год/u.test(line))delete x.volume;
  x.monthly=get(/(?:регулярные расходы|расходы в месяц|подписка|ежемесячные расходы|тариф в месяц|абонплата)[^\d.!?]{0,16}(\d+)\s*(тыс[а-я]*\.?|млн)?\s*(?:₽|руб)/gu);
  x.investment=get(/(?:разовые затраты|разово|цена внедрения|стоимость внедрения)[^\d.!?]{0,12}(\d+)\s*(тыс[а-я]*\.?|млн)?\s*(?:₽|руб)/gu);
  return validNumbers(kind,x);
}

const command=/^(?:пожалуйста,? )?(?:покажи(?:те)? (?:варианты|подходящ|компани|кто|решени)|подбер(?:и|ите) (?:мне |нам )?(?:исполнител|компани|подрядчик|вариант|решени)|предложи(?:те)? (?:\d|вариант|решени|исполнител)|посчитай(?:те)?|оцените? (?:срок окупаемости|выгод)|рассчитай(?:те)?|не знаю, нужен ли тут ии|с чего начать|что (?:можно |нам )?с?делать|как начать безопасно|кто может помочь|кого посоветуете|да, подберите|подскажите,? (?:кто|как|с чего))/iu;
const normPart=s=>(s||'').trim().toLowerCase().replace(/[.!?;]+$/,'');
export function tidyBrief(origin,context={}){
  const b={...origin};
  // Keep the customer's unit of time and property size when the model
  // returns a shorter quote. Never restore an unrelated earlier task.
  const source=context.problem||'';
  const hotel=source.match(/([Оо]тел[еяиюь]|[Оо]телем|[Гг]остиниц[а-я]*)\s+(на \d{1,5} номер[а-я]*(?: в [А-ЯЁ][а-яё-]+)?)/u);
  if(hotel&&/гостиниц|отел/iu.test(b.business||'')&&!/номер/iu.test([b.business,b.problem].join(' ')))
    b.business=(hotel[1].toLowerCase().startsWith('отел')?'Отель':'Гостиница')+' '+hotel[2];
  if(b.problem&&!/месяц/iu.test(b.problem)&&source.toLowerCase().includes('за месяц '+normPart(b.problem))&&
      /пропуска|обрабатыва|теря/iu.test(b.problem))b.problem='За месяц '+b.problem;
  const recorded=new Set([b.tools,b.business,b.budget,b.timing].map(normPart));
  for(const key of ['goal','problem']){
    const source=b[key];if(!source)continue;
    const seen=new Set();
    const parts=source.split(/(?<=[.!?;])\s+|\n+/u).map(s=>{
      s=s.trim();
      const comma=s.indexOf(',');
      if(comma>0&&normPart(s.slice(0,comma))===normPart(b.business))s=s.slice(comma+1).trim();
      return s;
    }).filter(s=>{
      const norm=normPart(s);
      if(!norm||command.test(s)||seen.has(norm)||recorded.has(norm))return false;
      seen.add(norm);
      return !(b.budget&&/^бюджет[а-я ]{0,30}[\d:—]/iu.test(s)&&!/(?:кроме|только|отдельно|без |не |включая)/iu.test(s)&&
        (!/срок/iu.test(s)||b.timing)) && !(b.timing&&/^срок(?:и| запуска)?\s*[—:]?\s*(?:до |за )?\d/iu.test(s));
    });
    const text=parts.join(' ').replace(/[,;]\s*(?:покажите варианты|подберите (?:компанию|исполнител[а-я]*))[\s.!?]*$/iu,'').trim();
    if(text)b[key]=text;
    else if(key==='goal')delete b[key];
  }
  if(normPart(b.goal)===normPart(b.problem))delete b.goal;
  return b;
}

export function isArtwork(text) {
  return /макет[а-я]*/iu.test(text)&&/опечат|брендбук|перед печатью|провер[а-я]* рекламн|ошиб[а-я]* в макет/iu.test(text)
    && !/(?:не (?:нуж[а-я]+ )?(?:провер[а-я]* )?(?:рекламн[а-я]* )?макет|вместо (?:проверки )?(?:рекламных )?макет)/iu.test(text);
}
export function artworkTurn(s,text) {
  const b=s.brief;
  if((s.language&&s.language!=='ru')||!s.guided||s.field==='refine'||s.inquiry||s.proposal||s.clarify)return false;
  const start=!b.problem&&isArtwork(text);
  if(!start&&!s.artwork&&!(isArtwork(b.problem||'')&&s.exploring))return false;
  if(/^(?:другая задача|новая задача|вместо этого|забудь|передумал)/iu.test(text)){delete s.artwork;return false}
  s.artwork=true;s.needs=[];delete s.exploring;
  s.messages.push({role:'user',text});
  const all=start?text:[b.goal,b.tools,text].filter(Boolean).join(' ');
  b.problem||='Проверять рекламные макеты перед печатью';
  if(/рекламн[а-я]+ агентств/iu.test(all))b.business='Рекламное агентство';
  const ask=/покаж|подбер|найди|вариант|исполнител|подрядчик/iu.test(text);
  const known=[...all.matchAll(/(\d+)\s+(?:тестовых |контрольных )?макет/giu)].at(-1)?.[1];
  const count=[...all.matchAll(/(?:минимум |не менее |найти (?:хотя бы )?)?(\d+)\s*(?:ошиб[а-я]*\s*)?из\s*(\d+)/giu)].at(-1);
  const limit=text.match(/(?:не более|не больше|максимум)\s*(\d+|двух|два|одного|трёх|трех)\s*ложн/iu)?.[1]??all.match(/Ложных замечаний не более (\d+)/iu)?.[1];
  const words={двух:2,два:2,одного:1,трёх:3,трех:3};
  const budget=text.match(/(?:бюджет|цена)(?: (?:на )?пилота?)?\s*[—:]?\s*((?:до )?[\d ]+(?:₽|руб[а-я]*))/iu)?.[1];
  const timing=text.match(/срок\s*[—:]?\s*((?:до )?\d+ (?:рабочих )?(?:дней|дня|день|недел[а-я]*|месяц[а-я]*))/iu)?.[1];
  if(budget)b.budget=budget;
  if(timing)b.timing=timing;
  const errors=[/опечат/iu.test(all)&&'опечатки',/цен[ыау]|прайс/iu.test(all)&&'неверные цены',/брендбук/iu.test(all)&&'нарушения брендбука',/контакт/iu.test(all)&&'ошибки в контактах'].filter(Boolean);
  if(errors.length)b.goal='Обнаружить '+errors.join(', ')+'.';
  if(known)b.tools=known+' контрольных макетов'+(/pdf/iu.test(all)?' в PDF':'')+(/таблиц[а-я]* цен|прайс/iu.test(all)?', таблица цен':'');
  if(count&&Number(count[1])<=Number(count[2]))b.goal=(b.goal||'Проверить макеты.')+' Найти не менее '+count[1]+' из '+count[2]+' контрольных ошибок.'+(limit!=null?' Ложных замечаний не более '+(words[limit]??limit)+'.':'');
  if(count&&(+count[1]>+count[2]||!+count[2])){
    s.field='goal';s.choices=[];
    s.pendingQuestion='Число обнаруженных ошибок не может превышать число известных. Укажите порог и объём заново, например «18 из 20».';
    s.messages.push({role:'assistant',text:s.pendingQuestion});
  }else if(start&&!ask&&!count){
    s.field='goal';s.pendingQuestion='Какие ошибки считать критическими и сколько из известных ошибок нужно найти?';
    s.choices=['Опечатки и неверные цены','Нарушения брендбука','Показать варианты'].map(t=>({label:t,text:t}));
    s.messages.push({role:'assistant',text:s.pendingQuestion});
  }else{
    s.stage='results';s.field=null;s.choices=[];delete s.pendingQuestion;
    s.messages.push({role:'assistant',text:'Для оценки автоматической проверки макетов нужны специалисты по заказной разработке. Готовое решение по вашему брифу требует проверки. Для испытания скройте список эталонных ошибок, дайте макеты и прайс. Сверьте найденные ошибки и отдельно посчитайте ложные замечания.'});
  }
  return true;
}

export function kindFor(s){
  if(s.needs?.includes('voice')&&!s.needs.includes('pbx'))return 'calls';
  return 'work';
}
export function planFor(s){
  if(s.dossier?.analyst&&s.dossier.analyst.scope!=='catalog')return 'general';
  const text=[s.brief.problem,s.brief.business,s.brief.goal].join(' ');
  if(s.artwork||isArtwork(text))return 'artwork';
  if(paymentCase(s))return 'reconcile';
  if(kindFor(s)==='calls')return /стомат|врач|при[её]м|медицин|пациент|клиник/iu.test(text)?'clinic':'calls';
  if(s.needs?.includes('documentData')||/счет[ао]|счёт[ао]|накладн/iu.test(text))return 'docs';
  if(/гостиниц|отел[еяиюь]|санатори/iu.test(text)&&s.needs.some(id=>['knowledge','messages'].includes(id)))return 'hotel';
  if(s.needs.includes('crm'))return 'crm';
  return 'general';
}

export function assessment(s){
  const kind=kindFor(s);
  const inputs=s.estimate?.kind===kind?s.estimate.inputs:{};
  return {kind,inputs,plan:planFor(s),summary:summary(kind,inputs)};
}
export function updateEstimate(s,text,reset=false){
  if(!s.guided||s.language!=='ru')return;
  const kind=kindFor(s);
  const old=reset||s.estimate?.kind!==kind?{}:s.estimate.inputs;
  const values=extract(kind,text);
  if(Object.keys(values).length||reset||s.estimate?.kind!==kind)s.estimate={kind,inputs:{...old,...values}};
}

export function compareOptions(s,interview) {
  if(s.dossier?.kind==='orders')return;
  if(interview.matches.some(m=>m.matchService))return;
  if(s.language!=='ru'||s.artwork||s.preferredCompany||s.selectionPrompt||!interview.matches.length||interview.matches.length>=3||s.inquiry)return;
  const ids={
    clinic:['C17'],calls:['C17'],hotel:['C14','C12'],docs:['C07','R32','R33'],crm:['C06','C12']
  }[planFor(s)]||[];
  const seen=new Set([...interview.matches,...(interview.market?.cards||[])].map(c=>c.name.toLowerCase()));
  const count=3-seen.size;
  if(count<=0)return;
  const cards=[];
  for(const id of ids){
    const c=directory.companies.find(c=>c.id===id);
    if(!c||!companyAllowed(s,c.name)||seen.has(c.name.toLowerCase())||!c.offer_url?.startsWith('https://'))continue;
    if(s.refusedSystems?.some(name=>c.offer.toLowerCase().includes(name.toLowerCase())))continue;
    if(s.refusedTopics?.length)continue;
    cards.push({id,name:c.name,offer:c.offer,region:directory.geo[c.geo],source:c.offer_url,question:c.question});
    if(cards.length===count)break;
  }
  return cards.length?cards:undefined;
}
