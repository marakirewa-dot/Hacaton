import {generateKeyPairSync,sign} from 'node:crypto';
import {agentName,defaultModel,managerAnswer,managerProfile,localPlan} from './manager-agent.mjs';
import {conversationTurn} from './manager-conversation.mjs';
import {contract,documentRecord,fail,field,makeProof} from './deal-files.mjs';

const hour=3600000,moscow=3*hour;
const localTime=ts=>new Date(ts+moscow).toISOString().slice(0,16);
export function suggestSlot(now=Date.now()){
  // A virtual 30-minute meeting, never an appointment in a supplier's calendar.
  let t=Math.ceil((now+hour)/(hour/2))*(hour/2);
  while(true){
    const date=new Date(t+moscow);
    if(date.getUTCDay()%6!==0&&date.getUTCHours()>=10&&date.getUTCHours()<18)return localTime(t);
    t+=hour/2;
  }
}
function number(input,fallback,min,max){
  if(input==null)return fallback;
  if(!['number','string'].includes(typeof input)||!/^(?:0|[1-9]\d{0,7})$/.test(String(input))||+input<min||+input>max)
    fail(422,'Проверьте учебную сумму и срок в рабочих днях.');
  return Number(input);
}
function appointment(slot,now){
  const when=Date.parse(slot+':00+03:00');
  if(!Number.isFinite(when)||when<=now||when>now+366*24*hour||localTime(when)!==slot)
    fail(422,'Выберите будущее время по Москве в пределах года.');
  return when;
}
// An explicit date and time can update a draft. The user still has to review
// and confirm this version. Never interpret a timestamp in the original brief.
export function requestedSlot(text,prior,now=Date.now()){
  const raw=text.toLowerCase().replaceAll('ё','е').trim();
  if(!/встреч|давайте|удобн|перенес|перенос|подойдет|предлагаю|завтра|сегодня|назнач|сможем|^в \d/u.test(raw))return;
  const times=[...raw.matchAll(/(?:^|\s)(\d{1,2}):(\d\d)(?=$|\s|[,.!?])/gu)];
  if(!times.length)return;
  if(times.length!==1||/(?:не могу|не подходит|неудоб|отмен|местн|utc|gmt|часовому|по (?!моск)|понедельни|вторни|среду|четверг|пятниц|суббот|воскресен|через|следующ|после |до \d|вместо|или )/u.test(raw))return null;
  const time=times[0][1].padStart(2,'0')+':'+times[0][2];
  const today=localTime(now).slice(0,10);
  const relative=raw.match(/послезавтра|завтра|сегодня/u)?.[0];
  const numeric=raw.match(/(?:^|\s)(\d\d?)\.(\d\d)(?:\.(\d{4}))?(?=$|\s|[,!?])/u);
  const monthNames=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const named=raw.match(/(?:^|\s)(\d\d?) (января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?: (\d{4}))?(?=$|\s|[,!?])/u);
  const explicit=numeric||named;
  if(relative&&explicit)return null;
  let date=(prior?.when>now?prior.slot:suggestSlot(now)).slice(0,10);
  if(relative)date=localTime(now+({сегодня:0,завтра:1,послезавтра:2})[relative]*24*hour).slice(0,10);
  else if(explicit){
    const mo=numeric?numeric[2]:String(monthNames.indexOf(named[2])+1).padStart(2,'0');
    const md=mo+'-'+explicit[1].padStart(2,'0');
    const year=explicit[3]||Number(today.slice(0,4))+Number(md<today.slice(5));
    date=year+'-'+md;
  }else if(/\d/.test(raw.replace(times[0][0],'')))return null;
  const slot=date+'T'+time;
  try{appointment(slot,now);return slot}catch{return null}
}
function proposal(row,plan,input={}){
  const now=Date.now();
  const prior=row.events.findLast(e=>e.type==='offer')?.offer;
  const slot=input.slot===undefined?(prior?.when>now?prior.slot:suggestSlot(now)):field(input.slot,16);
  const when=appointment(slot,now);
  const amount=number(input.amount,prior?.amount??0,0,99999999);
  const days=number(input.days,prior?.days??5,1,365);
  const changes=input.changes===undefined?(prior?.changes||''):field(input.changes,450,true);
  return {type:'offer',role:'manager',agent:true,at:now,offer:{
    scope:field(plan.scope,800),result:field(plan.result,600),price:'Учебная сумма · '+amount.toLocaleString('ru-RU')+' ₽',
    duration:'Срок в демо · '+days+' раб. дн.',amount,days,changes,
    slot,when,place:'В чате заявки · 30 минут · демо',plan:null,simulated:true}};
}

// This path is deliberately limited to an agreement constructed here after a
// versioned client confirmation. It does not accept a file or a key as input.
export async function makeDemoAgreement(row,offer){
  if(!offer?.simulated||row.files.some(f=>f.kind==='contract'&&!f.archived))fail(409,'Проверьте текущий договор.');
  const terms=[
    'Демонстрация сервиса «Связка». Компания из каталога не участвует в этой сделке. Оплата и исполнение не требуются.',
    'Встреча в чате заявки — '+offer.slot.replace('T',' ')+' мск, 30 минут. Запись учебная. Приглашения участникам каталога не рассылаются.',
    'Срок отсчитывается с учебного подписания. Заказчик сверяет протокол с критериями пункта 2 и сообщает о расхождениях в чате.',
    ...(offer.changes?['Согласованные уточнения к ТЗ — '+offer.changes]:[]),
    'Демонстрационные подписи относятся к этой версии текста. Они не удостоверяют личность и не создают обязательств участников каталога.'
  ].join('\r\n');
  const data=contract(row,offer,{customer:row.client,vendor:'Учебная сторона «Связки» по профилю «'+row.name+'»',terms});
  const file=documentRecord(row.files,'contract',data.name,data.bytes,'manager');
  file.simulated=true;
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const statement=JSON.stringify(['KV-DEMO-1',row.id,file.id,file.sha,'manager']);
  const proof=await makeProof({},row.id,file,'manager',{
    method:'demo',key:publicKey.export({type:'spki',format:'der'}).toString('base64'),
    signature:sign('sha256',Buffer.from(statement),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')
  });
  proof.sig.automated=true;
  file.signatures.push(proof.sig);
  return {file,entries:[[file.id,row.id,data.bytes],[proof.sig.id,row.id,proof.bytes]],events:[
    {type:'contract',role:'manager',agent:true,file:file.id,at:file.at},
    {type:'sign',role:'manager',agent:true,file:file.id,method:'demo',at:proof.sig.at}
  ]};
}

export function createManagerWorkflow(db,env,{get,atomic,journey,settings,provider,replied}){
  const enabled=env.DEAL_AI_MANAGER==='1';
  const sql=s=>db.prepare(s);
  db.exec('CREATE TABLE IF NOT EXISTS deal_agents('+
    'deal TEXT PRIMARY KEY REFERENCES deals(id) ON DELETE CASCADE,profile TEXT NOT NULL,'+
    'plan TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,pending INTEGER NOT NULL,'+
    'calls INTEGER NOT NULL DEFAULT 0,mode TEXT NOT NULL DEFAULT \'\');'+
    'CREATE INDEX IF NOT EXISTS agent_queue ON deal_agents(active,pending)');
  const record=sql('SELECT * FROM deal_agents WHERE deal=?');
  const view=id=>{
    const a=record.get(id);
    if(!a)return {};
    const plan=JSON.parse(a.plan),profile=JSON.parse(a.profile);
    const service=profile.services.find(s=>s.id===plan.service);
    return {autoDemo:true,autoManaged:!!a.active,thinking:a.active===1&&a.pending>=0,
      serviceTitle:service?.title||profile.title,serviceKind:service?.kind||'Профиль участника',
      fit:plan.fit,replyMode:a.mode};
  };
  function register(id,company,brief){
    const profile=managerProfile(company,brief);
    const plan=localPlan(profile,brief);
    const events=[{type:'join',role:'manager',agent:true,at:Date.now()}];
    sql("UPDATE deals SET stage='chat', manager=?,events=? WHERE id=?").run(agentName,JSON.stringify(events),id);
    sql('INSERT INTO deal_agents(deal,profile,plan,pending) VALUES(?,?,?,?)')
      .run(id,JSON.stringify(profile),JSON.stringify(plan),events.length);
  }
  function propose(row,body){
    const recordData=record.get(row.id);
    if(!recordData?.active||!['offer','chat'].includes(row.stage))fail(409,'Проверьте этап заявки.');
    return proposal(row,JSON.parse(recordData.plan),body);
  }
  function mark(row,action,role){
    if(row.closed||action==='takeover'){
      sql('UPDATE deal_agents SET active=0,pending=-1 WHERE deal=?').run(row.id);
    }else if(role==='client'&&['message','revise','proposal','confirm','sign','upload'].includes(action)){
      const answer=['message','revise','upload'].includes(action);
      sql('UPDATE deal_agents SET pending=? WHERE deal=? AND active=1').run(answer?row.events.length:-1,row.id);
    }
  }
  const inFlight=new Set();
  let stopped=false;
  async function processOne(a){
    const id=a.deal;
    const row=get(id);
    if(!row||row.closed||row.events.length!==a.pending||row.events.at(-1)?.forMediator){
      sql('UPDATE deal_agents SET pending=-1 WHERE deal=? AND pending=?').run(id,a.pending);
      return;
    }
    const profile=JSON.parse(a.profile);
    const config=settings?.()||{};
    const last=row.events.at(-1),prior=row.events.findLast(e=>e.type==='offer')?.offer;
    const turn=conversationTurn(profile,row);
    const slot=turn.slot&&['chat','offer'].includes(row.stage)?requestedSlot(turn.text,prior):undefined;
    const allow=enabled&&env.AI_OFFLINE!=='1'&&a.calls<16&&config.folder&&config.key&&slot===undefined&&last?.type!=='revise';
    const onCloud=()=>sql('UPDATE deal_agents SET calls=calls+1 WHERE deal=?').run(id);
    const selection=slot!==undefined?{
      ...JSON.parse(a.plan),source:'local',next:slot?'offer':'answer',clarification:undefined,
      reply:slot?'Предлагаю '+slot.slice(0,10).split('-').reverse().join('.')+' в '+slot.slice(11)+' мск. Проверьте обновлённые условия и подтвердите время в карточке.':
        'Уточните один будущий день и время по Москве, например «Давайте завтра в 15:30». Встреча ещё не назначена.'}:
      last?.type==='revise'?{
      ...JSON.parse(a.plan),source:'local',next:'answer',
      reply:'Что изменить в предложении? Опишите уточнение или выберите другое время и условия в форме.'}:
      await managerAnswer({profile,row,turn,onCloud,settings:allow?{key:config.key,folder:config.folder,model:env.YANDEX_MANAGER_MODEL||defaultModel}:null,
        fetcher:allow?provider?.(row.source):null});
    if(stopped)return;
    const text=slot!==undefined&&turn.prefix?turn.prefix+' '+selection.reply:selection.reply;
    const marker=selection.aside?{aside:true}:turn.readOnly?{discussion:true}:{};
    const events=[...row.events,{role:'manager',type:'message',agent:true,text,at:Date.now(),...marker}];
    let stage=row.stage;
    if(['chat','offer'].includes(stage)&&selection.next==='offer'){
      events.push(proposal(row,selection,{changes:selection.clarification,slot}));
      stage='offer';
    }
    atomic(()=>{
      // New client text or human takeover supersedes any late model reply.
      if(!sql('SELECT 1 FROM deal_agents WHERE deal=? AND pending=? AND active=1').get(id,a.pending))return;
      if(!sql('UPDATE deals SET events=?,stage=?,stamp=stamp+1,updated=? WHERE id=? AND closed=0 AND json_array_length(events)=?')
        .run(JSON.stringify(events),stage,Date.now(),id,a.pending).changes)return;
      const plan=['signing','signed'].includes(row.stage)||selection.next==='answer'?a.plan:JSON.stringify(selection);
      sql('UPDATE deal_agents SET pending=-1,mode=?,plan=? WHERE deal=?').run(selection.source,plan,id);
      replied?.(id);
      journey?.log(row.chat,'reply');
    });
  }
  function pump(){
    if(stopped||inFlight.size>=6)return;
    for(const job of sql('SELECT * FROM deal_agents WHERE active=1 AND pending>=0 ORDER BY rowid LIMIT 12').all()){
      if(inFlight.has(job.deal))continue;
      inFlight.add(job.deal);
      processOne(job).catch(()=>{
        if(stopped)return;
        // Never retry a failed cloud call in a tight loop.
        console.error('Ошибка обработки демозаявки. Доступно ручное согласование.');
        sql('UPDATE deal_agents SET pending=-1 WHERE deal=? AND pending=?').run(job.deal,job.pending);
        sql('UPDATE deals SET stamp=stamp+1 WHERE id=?').run(job.deal);
      }).finally(()=>{inFlight.delete(job.deal);if(!stopped)setImmediate(pump)});
      if(inFlight.size>=6)break;
    }
  }
  const wake=()=>{if(!stopped)setImmediate(pump)};
  // A pending marker is committed with the client event and survives a restart.
  wake();
  return {enabled,view,register,propose,mark,wake,stop(){stopped=true}};
}
