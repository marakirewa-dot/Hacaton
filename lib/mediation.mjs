import {context,examples,infer,mention,messages,scrub} from './mediator-agent.mjs';
import {field,fail} from './deal-files.mjs';

export const labels={price:'Стоимость',duration:'Срок работ',scope:'Состав работ',payment:'Порядок оплаты',
  extra:'Доплата',running:'Расходы после запуска',acceptance:'Приёмка',support:'Поддержка',meeting:'Встреча'};
export const modes=['assistant','quiet','guide'];
export function blank(){
  return {serial:0,version:0,cursor:0,mode:'assistant',enabled:[],terms:{},votes:[],history:[],notes:[],
    checks:[],issue:'',source:'',delta:[],prev:{},objections:[],pending:false};
}
export function ready(r,demo=false){return r.enabled.includes('client')&&(demo||r.enabled.includes('manager'))}
export function toggle(r,side,on){
  if(typeof on!=='boolean')fail(422,'Выберите режим участия.');
  if(on){if(!r.enabled.includes(side))r.enabled.push(side)}
  else{r.enabled=r.enabled.filter(v=>v!==side);r.pending=false;if(r.history.at(-1)?.version!==r.version)r.votes=[]}
}
const payment=/предоплат|аванс|поэтапн|рассроч|постоплат|оплат.{0,30}(?:после|перед|этап|част)|остаток|при подписании/iu;
const amount=/(?:\d+(?:[.,]\d+)?\s*(?:₽|тр\b|т\.?р\.|тыс|миллион|млн|руб|[кk](?!\p{L})|евро|доллар)|стоимость\s+(?:от )?\d|бесплатно)/iu;
const duration=/(?:\d+|полтор[аы]|од[ину]+|дв[ае]|три|четыре|пять|шесть|семь|восемь|девять|десять|за|через|в течение)\s*(?:(?:рабоч|календарн)\p{L}*\s+)?(?:дн|ден[ья]|недел|месяц|суток|час)|(?:запуск|сдадим|срок|сдача|готово)\s+(?:до|к|в)\s+\S+/iu;
const running=/в месяц|ежемесяч|ежегод|абонент|в год|за минуту|регулярн.{0,10}(?:плат|расход)|после запуска.{0,15}руб/iu;
const extra=/доплат|дополнительно|сверх|плюс|отдельно|добавится к|^\s*\+/iu;
const total=/итого|всего|общая (?:цен|стоимост)|весь проект/iu;
const scope=/интеграц|синхрониз|подключим|включ(?:им|ите|ен|ён|аем|ить)|входит|добав(?:ьте|им|ить|ите)|исключ(?:ите|ить|аем|им)|без (?:crm|интеграц)|настроим|подключ(?:ите|ить)/iu;
const acceptance=/критери|тестов.{0,10}(?:пример|сценари|звон)|провер(?:ить|им|к[ауи]|я[те])|без дубл|не должно|не созда[её]т|считаем .{0,14}успешн/iu;
const objection=/не соглас(?:ен|на|ны|ова)|не договорил|отказыва|отменяем|не подходит|против |не устраивает|отзыва|не подтверд|отмените|не принима/iu;
const wish=/^(?:если|при условии|хотел|нуж|прошу|хоч|можно|было бы|давайте)|включите|добавьте|предлагаю обсудить/iu;
const empty=/^(?:привет|здравствуйте|доброе утро|добрый день|спасибо|хорошо|ладно|да|нет|ок(?:ей)?|верно|договорились|соглас(?:ен|на|ны)|подтверждаю|понятно|принято|отлично|подходит|до связи)[. !,👍]*$/iu;
const time=/(?:завтра|сегодня|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье|встреч|созвон|в\s+\d{1,2}[:.]\d\d)/iu;
const allSet=/^(?:хорошо[,.! ]+|да[,.! ]+)?(?:договорились|соглас(?:ен|на|ны)|подтверждаю|принято|подходит|начинаем|приступаем|можем начинать|по рукам)(?:[.! ,]|$)/iu;
const question=/^(?:сколько|какая|как |когда |что |а (?:за|если|сколько|что)|можно ли|сможете ли|подскажите|входит ли|если бы|например|допустим|предположим|уточните)/iu;
const same=(a,b)=>a?.text===b?.text&&a?.kind===b?.kind&&a?.response?.ref===b?.response?.ref;
const starting=/приступ(?:им|аем|айте)|начина(?:ем|ть)|начн[её]м|стартуем|готовы к старту/iu;

function localTopics(s){
  const found=[];
  if(amount.test(s)&&(!running.test(s)&&!extra.test(s)||total.test(s))&&!payment.test(s))found.push('price');
  if(duration.test(s)&&!running.test(s)&&!/гарант|поддерж|оплат.{0,12}дн/iu.test(s))found.push('duration');
  if(scope.test(s)&&!acceptance.test(s))found.push('scope');
  if(payment.test(s))found.push('payment');
  if(running.test(s))found.push('running');
  if(acceptance.test(s))found.push('acceptance');
  if(/гаранти|техподдерж|сопровождени[ея]|поддержк[аиу]/iu.test(s)&&!running.test(s))found.push('support');
  if(time.test(s)&&/(?:\d|завтра|сегодня|встретимся)/iu.test(s))found.push('meeting');
  return found;
}
function candidates(m,hints){
  if(m.side==='agent'||mention(m.text)||empty.test(m.text)||m.text.includes('…'))return [];
  const sentences=m.text.split(/(?<=[!?])\s+|(?<=[а-яёa-z₽0-9]\.)\s+(?=[А-ЯЁA-Z])/u);
  const items=[];
  for(const s of sentences){
    if(s.includes('?')||question.test(s)||empty.test(s)||!s.trim()||/пока не (?:готов|знаю|решили)|не (?:могу|можем) обещать/iu.test(s))continue;
    const denying=objection.test(s);
    const local=localTopics(s);
    const hintsHere=hints.filter(p=>p.ref===m.ref&&(sentences.length===1||local.includes(p.topic)));
    const extras=extra.test(s)&&!total.test(s)&&(amount.test(s)||/доплат/iu.test(s));
    if(denying&&extras){
      items.push({topic:'extra',point:{text:s.trim(),ref:m.ref,side:m.side,kind:'objection'}});
      continue;
    }
    if(extras&&!denying&&!running.test(s)){
      items.push({topic:'extra',point:{text:s.trim(),ref:m.ref,side:m.side,kind:'proposal'},extras:true});
      continue;
    }
    if(denying&&!local.length){
      if(/оплат|аванс/iu.test(s))local.push('payment');
      else if(/цена|сумм|стоим|доплат/iu.test(s))local.push('price');
      else local.push('scope');
    }
    for(const topic of new Set([...local,...hintsHere.map(p=>p.topic)])){
      if(topic==='price'&&(!amount.test(s)||extras||running.test(s)||payment.test(s))&&!denying)continue;
      if(topic==='duration'&&(!duration.test(s)&&!/(?:срок|сдадим|завершим|до |через |к )/iu.test(s)||running.test(s)))continue;
      if(topic==='meeting'&&!time.test(s))continue;
      if(topic==='payment'&&!payment.test(s)&&!/(?:оплат|оплач|плат[её]ж)/iu.test(s))continue;
      if(topic==='running'&&!running.test(s)&&!/тариф|подписк|периодич/iu.test(s))continue;
      if(topic==='scope'&&local.includes('price')&&!scope.test(s)&&!denying)continue;
      if(topic==='scope'&&total.test(s)&&local.includes('price')&&!/включ|входит|добав|исключ/iu.test(s))continue;
      const hint=hintsHere.find(p=>p.topic===topic)?.kind;
      const kind=denying?'objection':wish.test(s)?'request':hint||'proposal';
      // Only shorten a two-clause quote with unambiguous price and duration.
      // Qualifiers stay next to the value. Always link to the original message.
      let text=s.trim();
      const parts=text.split(/,\s+(?!\d{3}(?:[^\d]|$))/u);
      if(parts.length===2&&local.includes('price')&&local.includes('duration')&&kind==='proposal'&&
        amount.test(parts[0])&&!duration.test(parts[0])&&duration.test(parts[1])&&!amount.test(parts[1])){
        if(topic==='price')text=parts[0];
        if(topic==='duration')text=parts[1];
      }
      items.push({topic,point:{text,ref:m.ref,side:m.side,kind},extras});
    }
  }
  return items;
}
const fields={price:'price',duration:'duration',scope:'scope',result:'acceptance'};
function offerTerms(e,ref){
  const proposals=[];
  for(const [key,topic] of Object.entries(fields)){
    let value=e.offer[key];
    if(key==='scope'&&e.offer.changes)value+='\n'+e.offer.changes;
    const text=scrub(value,1300);
    if(!text||text==='После обсуждения')continue;
    proposals.push({topic,point:{text,ref,side:e.agent?'agent':'manager',kind:'proposal'}});
  }
  if(e.offer.slot)proposals.push({topic:'meeting',point:{text:e.offer.slot.replace('T',' ')+' мск',ref,side:e.agent?'agent':'manager',kind:'proposal'}});
  return proposals;
}
function advance(r,before,objections=[]){
  const delta=Object.keys(labels).filter(k=>!same(r.terms[k],before[k]));
  if(delta.length||objections.length){
    r.delta=delta;
    r.prev=Object.fromEntries(delta.filter(k=>before[k]).map(k=>[k,before[k]]));
    r.version++;r.votes=[];
    r.objections=[...r.objections.filter(item=>!delta.includes(item.topic)),...objections].slice(-5);
  }
  return delta;
}
export function missing(r){
  return ['scope','price','duration','payment','acceptance'].filter(k=>!r.terms[k]);
}
function note(r,ref,text,kind){
  r.notes=[...r.notes,{ref,text,kind,version:r.version}].slice(-12);
}
export function snapshot(r,side,demo=false){
  if(!Object.keys(r.terms).length||r.objections.length||r.pending)fail(409,'Сначала проверьте спорные пункты и дождитесь разбора.');
  if(r.votes.includes(side))fail(409,'Вы уже отметили эту версию.');
  r.votes.push(side);
  if(demo||r.votes.length===2){
    r.history=[...r.history,{version:r.version,terms:structuredClone(r.terms),demo,at:Date.now()}].slice(-8);
    note(r,r.cursor-1,demo?'Вы сохранили учебную версию для себя.':'Обе стороны подтвердили протокол. Для оформления сделки нужно отдельное согласование.','saved');
  }
}
export function edit(r,side,updates){
  if(r.pending||!updates||Array.isArray(updates)||typeof updates!=='object')fail(409,'Дождитесь разбора и проверьте изменения.');
  const before={...r.terms};
  for(const [key,val] of Object.entries(updates)){
    if(!Object.hasOwn(labels,key))fail(422,'Неизвестный пункт.');
    if(typeof val!=='string')fail(422,'Введите текст условия.');
    const text=field(val,1300,true);
    if(text&&scrub(text,1300)!==text)fail(422,'Введите короткую формулировку без ссылок, контактов и кодов доступа.');
    if(text)r.terms[key]={text,side,kind:'proposal',ref:null};
    else delete r.terms[key];
  }
  if(!advance(r,before).length)fail(422,'Измените хотя бы один пункт.');
  note(r,r.cursor-1,'В протокол внесены правки. Сверьте формулировки перед подтверждением.','review');
}
export function summary(r){
  const saved=r.history.at(-1);
  const action=r.objections.length?'Есть возражение. Сначала уточните спорный пункт.':
    !r.version?'Пока нет предложений для протокола.':
    saved?.version===r.version?saved.demo?'Учебная версия сохранена для себя.':'Протокол подтверждён обеими сторонами.':
    r.votes.length?'Одна сторона подтвердила эту версию.':'Условия в черновике, проверьте их вместе.';
  const gaps=missing(r);
  const rows=Object.keys(labels).filter(k=>r.terms[k]).map(k=>{
    const p=r.terms[k];
    return labels[k]+(p.kind==='request'?' (пожелание)':'')+' — '+(p.text.length>180?'см. протокол':p.text)+(p.ref==null?' · правка':' · №'+(p.ref+1));
  });
  if(gaps.length)rows.push('Осталось уточнить — '+gaps.map(k=>labels[k].toLowerCase()).join(', ')+'.');
  return [action,...rows].join('\n');
}
function checkScope({scope,price,duration}){
  // Only insert verbatim values into the question when the whole phrase is
  // unambiguous. Never turn a range, estimate or exclusion into a fixed price.
  const cost=price.kind==='proposal'&&price.text.match(/^(?:за |(?:цена|стоимость)\s*[—:-]?\s*)?(\d[\d ]{0,14}(?:[.,]\d{1,2})?\s*(?:(?:тысяч[аи]?|тыс\.?|млн)\s*)?(?:рублей|рубля|рубль|руб\.?|₽))[.!]?$/iu)?.[1];
  const item=scope.text.match(/^(?:если\s+)?(?:включите|добавьте|добавите)\s+([\p{L}\d][\p{L}\d /()+-]{1,78}?)(?:,\s*(?:то\s+)?(?:меня устраивает|договорились|я соглас(?:ен|на)))?[.!]?$/iu)?.[1];
  if(cost&&item&&!/(?:\d|без |кроме |не |в цен|в стоим|по цен|за |в сумм|отдельно|доплат)/iu.test(item.replace(/битрикс24|bitrix24|1[сc]/giu,''))){
    const time=duration?.kind==='proposal'&&duration.text.length<=65&&duration.ref===price.ref
      ?' В черновике сохранил срок «'+duration.text.replace(/[.!]$/u,'')+'».':'';
    return 'Правильно понимаю, что в '+cost+' вы включили и '+item+'?'+time;
  }
  return scope.text.length<=130?'Как повлияет на итоговую цену это условие из переписки?\n«'+scope.text+'»':
    'Уточните, пожалуйста, какие работы входят в предложенную сумму. Я отметил условие в черновике.';
}
export async function review(row,record,cloud){
  const r=structuredClone(record);
  const input=context(row,r),recent=input.recent;
  let analysis={points:[],checks:[]};
  const latest=recent.at(-1);
  const ask=recent.findLast(m=>mention(m.text));
  const meaningful=recent.some(m=>m.side!=='agent'&&!empty.test(m.text));
  const offer=row.events.slice(r.cursor).some(e=>e.type==='offer');
  const options=(meaningful||offer)&&(typeof cloud==='function'?cloud():cloud);
  if(options){
    try{analysis=await infer(input,options);r.source='yandex'}catch{r.source='local'}
  }else if(!r.source||meaningful||offer)r.source='local';
  const fallback=examples(input.brief);
  if(analysis.checks.length||!r.checks.length)r.checks=analysis.checks.length?analysis.checks:fallback.checks;
  r.issue=analysis.issue||r.issue||fallback.issue;
  const before={...r.terms},objections=[];
  // Read older shared quotes locally too when both users opt into a long chat.
  const batch=new Map((recent.length===16?messages(row):recent).map(m=>[m.ref,m]));
  let extraCharge=false;
  for(let i=r.cursor;i<row.events.length;i++){
    const e=row.events[i];
    const m=batch.get(i);
    // Keep an immediately adjacent reply as evidence only, never as a vote.
    if(m&&m.side!=='agent'&&allSet.test(m.text)&&empty.test(m.text)&&!m.text.includes('?')){
      for(const [key,p] of Object.entries(r.terms)){
        if(p.ref===i-1&&p.side!==m.side&&p.side!=='agent'&&p.kind==='request')
          r.terms[key]={...p,response:{ref:i,text:m.text,side:m.side}};
      }
    }
    for(const {topic,point,extras} of e.type==='offer'?offerTerms(e,i):m?candidates(m,analysis.points):[]){
      if(point.kind==='objection'){objections.push({topic,...point});continue}
      if(extras)extraCharge=true;
      if(!same(r.terms[topic],point))r.terms[topic]=point;
    }
  }
  const delta=advance(r,before,objections);
  const anchor=row.events.length-1;
  r.cursor=row.events.length;r.pending=false;
  const saved=r.history.at(-1);
  const diff=delta.filter(k=>saved?.terms[k]&&!same(saved.terms[k],r.terms[k])||r.prev[k]&&['price','duration','payment'].includes(k));
  const deal=latest&&latest.side!=='agent'&&allSet.test(latest.text)&&!objection.test(latest.text);
  const last=r.notes.at(-1);
  const changed=delta.length>0;
  let kind='review',message='';
  if(ask){
    const query=ask.text;
    if(/провери|при[её]м|тест|сценари/iu.test(query))message='Предлагаю проверить на примерах.\n'+r.checks.map(x=>'• '+x).join('\n');
    else if(/итог|решили|согласов|договорил|услови|резюме|осталось/iu.test(query))message=summary(r);
    else message=analysis.answer||summary(r)+' '+r.issue;
    kind='answer';
  }else if(r.mode!=='quiet'){
    if(objections.length||extraCharge||diff.length){
      kind='conflict';
      const prior=saved?.terms.price||r.prev.price;
      const current=r.terms.price;
      const changedPrice=diff.includes('price')&&prior&&current&&prior.text.length+current.text.length<320;
      message=objections.length?'Вижу возражение. Какую формулировку готовы оставить обе стороны?':
        extraCharge?(current&&current.ref!=null&&current.ref<r.terms.extra.ref&&current.text.length<100?'Ранее обсуждали «'+current.text+'». ':'')+
          'Появилась отдельная доплата. Что в неё входит и какой будет итоговая сумма?':
        changedPrice?'Ранее обсуждали «'+prior.text+'». Теперь предложено «'+current.text+'». Изменился объём работ или только цена?':
        'Изменились условия — '+diff.map(k=>labels[k].toLowerCase()).join(', ')+'. Что изменилось в объёме работ?';
    }else if(latest&&latest.side!=='agent'&&starting.test(latest.text)&&!r.terms.acceptance&&!latest.text.includes('?')){
      message='Перед началом работ стоит уточнить, как проверить результат. '+r.issue;kind='question';
    }else if(deal&&r.version&&saved?.version!==r.version){
      message=last?.kind==='review'&&last.version===r.version?'':r.terms.scope?.response&&r.terms.price?
        checkScope(r.terms):
        'Я собрал условия в черновик. Правильно ли я понял ваши договорённости?';
    }else if(r.mode==='guide'&&(changed||meaningful)&&(!last||anchor-last.ref>=2)){
      message=r.issue;kind='question';
    }else if(changed&&!offer&&r.terms.price&&r.terms.duration&&r.terms.scope?.kind==='proposal'&&!last){
      message='Собрал предложение по стоимости, сроку и составу работ. Проверьте, что входит в сумму.';
    }
  }
  if(message&&(ask||last?.text!==message||last?.version!==r.version))note(r,anchor,message,kind);
  return r;
}
