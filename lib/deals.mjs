import {balance,begin,commands,labels,money,quote,transition} from './settlement.mjs';
import {randomUUID} from 'node:crypto';
import {planFor} from './decision.mjs';
import {emptySubmission} from './task-context.mjs';
import {findMatches} from './interview.mjs';
import {detectTopics,excludedTopics,excludedSystems,systemLabels} from './matching.mjs';
import {dealMail,deadline} from './deal-mail.mjs';
import {elementPilot} from './element.mjs';
import {trialPartner} from './trial-partner.mjs';
import {officeViewer} from './office-view.mjs';
import {createManagerWorkflow,makeDemoAgreement} from './manager-workflow.mjs';
import {createMediator} from './mediator-workflow.mjs';
import {fail,field,upload,documentRecord,contract,makeProof} from './deal-files.mjs';

const names={...labels,waiting:'Ждём ответа',chat:'Чат с менеджером',offer:'Предложены условия',agreed:'Условия согласованы',
  signing:'На подписи',signed:'Договор подписан в демо',files:'Получены подписи',done:'Работа завершена',cancel:'Заявка отозвана',decline:'Компания отказалась'};
const title=stage=>names[stage]||'Заявка';
const day=86400000;
// A follow-up can replace a proposed solution. Keep the interview intact and
// present the revised task for review when it explicitly rules out the first one.
export function dealBrief(state){
  const b=state.brief||{};
  if(!b.goal||!b.problem||!state.needs?.length)return b;
  const rejected=new Set([...(state.refusedTopics||[]),...excludedTopics(b.goal)]);
  const systems=new Set([...(state.refusedSystems||[]),...excludedSystems(b.goal)]);
  if(!rejected.size&&!systems.size)return b;
  const conflict=detectTopics(b.problem).some(k=>rejected.has(k))||systemLabels(b.problem).some(k=>systems.has(k));
  if(!conflict||!detectTopics(b.goal).some(k=>state.needs.includes(k)))return b;
  const task=b.goal.replace(/\s+(?:кого|какую компанию|какого исполнителя|кого из них) (?:теперь )?(?:выбрать|посоветуете|подскажете)\?\s*$/iu,'').trim();
  return {...b,problem:task,goal:''};
}
export function dealMatch(match){
  const clean={...match,email:null,profileUrl:null,hasWebsite:false};
  for(const key of ['proof','rating']){
    if(clean[key])clean[key]={...clean[key],url:null,source_url:null};
  }
  clean.criteria=(match.criteria||[]).map(c=>c.source?{...c,source:{...c.source,url:null,offerUrl:null}}:c);
  return clean;
}
function offer(body,rate,partner=false){
  if(partner)body={...body,price:field(body.price,150,true)||'После обсуждения',duration:field(body.duration,160,true)||'После обсуждения'};
  const fields={scope:800,result:600,price:150,duration:160,place:300,slot:16};
  const item=Object.fromEntries(Object.entries(fields).map(([k,n])=>[k,field(body[k],n)]));
  const when=Date.parse(item.slot+':00+03:00');
  if(!Number.isFinite(when)||when<=Date.now()||new Date(when+10800000).toISOString().slice(0,16)!==item.slot)
    fail(422,'Выберите будущее время встречи по Москве.');
  if(partner)return {...item,when,plan:null};
  const plan=quote(item.price,body.count??1,rate);
  if([body.sample,body.minimum].some(n=>n!=null&&n!=='')){
    if(![body.sample,body.minimum].every(n=>['number','string'].includes(typeof n)&&/^[1-9]\d{0,4}$/.test(n))||+body.minimum>+body.sample)
      fail(422,'Укажите объём испытаний и порог от 1 до 99 999. Порог не может превышать объём.');
    item.kpi={sample:+body.sample,minimum:+body.minimum};
  }
  return {...item,when,price:money(plan.total),plan};
}
export function createDeals(db,env,transport,journey,testConfig,convertOffice,agentConfig={}){
  const preview=officeViewer(convertOffice);
  if(env.DEAL_DEMO!=='1')return null;
  db.exec(`CREATE TABLE IF NOT EXISTS deals(
    id TEXT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    chat TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, company TEXT NOT NULL, name TEXT NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0, stage TEXT NOT NULL DEFAULT 'waiting',
    client TEXT NOT NULL, manager TEXT NOT NULL DEFAULT '', brief TEXT NOT NULL,
    events TEXT NOT NULL DEFAULT '[]', files TEXT NOT NULL DEFAULT '[]', stamp INTEGER NOT NULL DEFAULT 1,
    created INTEGER NOT NULL, updated INTEGER NOT NULL, source TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS deal_one ON deals(chat) WHERE closed=0;
    CREATE INDEX IF NOT EXISTS deal_ip ON deals(source,created);
    CREATE TABLE IF NOT EXISTS deal_data(id TEXT PRIMARY KEY,deal TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,bytes BLOB NOT NULL);
    CREATE INDEX IF NOT EXISTS deal_docs ON deal_data(deal);
    CREATE TRIGGER IF NOT EXISTS demo_cleanup AFTER DELETE ON sessions BEGIN
      DELETE FROM leads WHERE session=OLD.id AND status LIKE 'demo_%';
    END;`);
  db.exec('CREATE TABLE IF NOT EXISTS demo_tariff(id INTEGER PRIMARY KEY, rate INTEGER NOT NULL)');
  const rate=()=>sql('SELECT rate FROM demo_tariff WHERE id=1').get()?.rate??500;
  const autonomous=env.DEAL_AI_MANAGER==='1';
  const element=elementPilot(db,autonomous);
  const testPartner=trialPartner(testConfig,autonomous);
  const mail=dealMail(db,env,transport);
  const sql=s=>db.prepare(s);
  db.exec(`CREATE TABLE IF NOT EXISTS demo_proofs(
    deal TEXT PRIMARY KEY REFERENCES deals(id) ON DELETE CASCADE,
    company TEXT NOT NULL, scenario TEXT NOT NULL, date INTEGER NOT NULL,
    sample INTEGER NOT NULL, minimum INTEGER NOT NULL, passed INTEGER NOT NULL, version INTEGER NOT NULL)`);
  function results(){
    const records=Object.create(null);
    for(const {company,...result} of sql(`SELECT company,scenario,date,sample,minimum,passed,version FROM
        (SELECT *,row_number() OVER (PARTITION BY company ORDER BY date DESC,rowid DESC) AS position FROM demo_proofs)
        WHERE position<=3 ORDER BY date DESC`).all()){
      (records[company]??=[]).push(result);
    }
    return records;
  }
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const r=fn();db.exec('COMMIT');return r}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  const parse=r=>r&&({...r,files:JSON.parse(r.files),events:JSON.parse(r.events)});
  const get=id=>parse(sql('SELECT * FROM deals WHERE id=?').get(id));
  const agent=createManagerWorkflow(db,env,{get,atomic,journey,...agentConfig,
    replied:id=>mediator.mark(get(id),'autoReply',true)});
  const mediator=createMediator(db,env,{get,atomic,agent,...agentConfig});
  const latest=chat=>parse(sql('SELECT * FROM deals WHERE chat=? ORDER BY rowid DESC LIMIT 1').get(chat));
  const active=chat=>sql('SELECT id,stage FROM deals WHERE chat=? AND closed=0').get(chat);
  const addBytes=(id,deal,bytes)=>sql('INSERT INTO deal_data VALUES (?,?,?)').run(id,deal,bytes);
  const readBytes=(id,deal)=>sql('SELECT bytes FROM deal_data WHERE id=? AND deal=?').get(id,deal)?.bytes;
  function show(row,doc=''){
    if(!row)return null;
    const {id,company,name,stage,manager,brief,files,events,created,updated,stamp,client}=row;
    const base={id,name,stage,label:title(stage),created,updated,stamp,partner:element.invited(id)};
    if(doc){
      const f=files.find(f=>f.id===doc&&f.delegated&&!f.archived);
      if(!f)fail(403,'Документ недоступен для подписания.');
      return {...base,files:[f],events:[]};
    }
    base.mediation=mediator.view(row,agent.view(id).autoManaged);
    const last=sql("SELECT max(updated) ts FROM deal_mail WHERE deal=? AND kind='invite'").get(id).ts;
    return {...base,...agent.view(id),noResend:base.partner&&autonomous,balance:balance(row),rate:rate(),client,company,manager,brief,files:files.map(f=>f.delegated?{...f,delivery:mail.status(id,'director',f.id)}:f),events,
      closed:!!row.closed,delivery:mail.status(id),due:deadline(created,9),resendAt:last+60000};
  }
  function history(items){
    const find=sql('SELECT name,stage,manager,closed FROM deals WHERE chat=? ORDER BY rowid DESC LIMIT 1');
    for(const it of items){
      const r=find.get(it.id);
      if(r){
        it.deal=r.name+' · '+title(r.stage);
        it.company=r.name;it.manager=r.manager;it.status=r.stage;it.ongoing=!r.closed;
      }
    }
  }
  function notifications(owner){
    const rows=sql("SELECT l.id,l.status,json_extract(l.payload,'$.name') name,d.stage,l.session chat FROM leads l "+
      "JOIN sessions s ON s.id=l.session LEFT JOIN deals d ON d.id=l.id WHERE s.owner=? ORDER BY max(l.updated,coalesce(d.updated,0)) DESC LIMIT 15").all(owner);
    for(const row of rows)if(row.stage&&row.stage!=='waiting')row.detail=title(row.stage);
    return rows;
  }
  function create(req,ctx,state,body,authorized=false){
    const chat=ctx.chat;
    const trial=testPartner.preview(state);
    const match=state.stage==='results' && (trial
      ? !authorized && trial.id===body.companyId && trial
      : findMatches(state).find(m=>m.id===body.companyId));
    if(!match||state.revision!==body.revision)fail(409,'Подбор изменился. Проверьте ТЗ.');
    if(body.consent!==true)fail(422,'Подтвердите передачу ТЗ в демонстрационный кабинет.');
    const client=field(body.name,90),brief=field(body.brief,3000);
    testPartner.checkText(client,brief);
    if(emptySubmission(brief))fail(422,'В ТЗ не хватает конкретной задачи. Опишите, что происходит сейчас и какой результат нужен.');
    const automatic=autonomous&&!authorized;
    if(automatic&&(body.partnerVersion||body.partnerConsent||body.elementTicket||trial))
      fail(409,'Режим отправки изменился. Откройте демонстрационную заявку заново.');
    const testAddress=!automatic&&trial&&testPartner.recipient(trial,body);
    if(client.includes('\n'))fail(422,'Введите имя в одну строку.');
    const source=env.TRUST_PROXY==='1'&&req.headers['x-real-ip']||req.socket.remoteAddress||'local';
    const id='КВ-'+randomUUID().replaceAll('-','').slice(0,10).toUpperCase(), now=Date.now();
    const old=latest(chat);
    if(old&&!old.closed){
      if(old.company===match.id&&old.brief===brief)return;
      fail(409,'По этой задаче уже есть активная заявка.');
    }
    if(old?.company===match.id&&now-old.updated<30000)fail(429,'Подождите 30 секунд перед повторной отправкой этой же компании.');
    if(sql('SELECT COUNT(*) n FROM deals WHERE source=? AND created>?').get(source,now-3600000).n>=20||
        sql('SELECT COUNT(*) n FROM deals WHERE created>?').get(now-day).n>=120)fail(429,'Достигнут лимит заявок демонстрационного стенда.');
    if(authorized&&(match.id!=='m11'||match.name!=='Пятый Элемент'))fail(409,'Проверьте выбранного исполнителя.');
    const payload={brief:{problem:brief},contacts:{name:client,company:authorized?'Пилот с представителем':automatic?'Демо · ИИ-менеджер':'Демо'},name:match.name,score:match.score,
      consentAt:new Date(now).toISOString(),criteria:match.criteria?.map(c=>({label:c.label,met:c.met}))||[]};
    const bytes=Buffer.from(brief);
    const f=documentRecord([],'brief','ТЗ '+id+'.txt',bytes,'client');
    atomic(()=>{
      // Negative revisions and demo_* statuses cannot enter the real lead transport.
      sql('INSERT INTO leads(id,session,revision,company,payload,status,updated) VALUES(?,?,?,?,?,?,?)')
        .run(id,chat,-now,match.id,JSON.stringify(payload),'demo_queued',now);
      sql('INSERT INTO deals(id,chat,company,name,client,brief,files,created,updated,source) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(id,chat,match.id,match.name,client,brief,JSON.stringify([f]),now,now,source);
      addBytes(f.id,id,bytes);
      if(automatic)agent.register(id,match.id,brief);
      else if(testAddress)sql('INSERT INTO element_invitations VALUES(?,?)').run(id,testAddress);
      else element.bind(chat,id,body,authorized);
      mail.queue(id,'invite');
      if(!automatic&&!element.invited(id)){mail.queue(id,'remind','',deadline(now,2));mail.queue(id,'overdue','',deadline(now,9))}
    });
    mail.wake();
    if(automatic)agent.wake();
  }
  function resend(row,doc=''){
    const kind=doc?'director':'invite';
    const recent=sql('SELECT count(*) n,max(updated) ts FROM deal_mail WHERE deal=? AND kind=? AND doc=? AND updated>?')
      .get(row.id,kind,doc,Date.now()-day);
    if(recent.n>=5||recent.ts>Date.now()-60000)fail(429,'Повтор доступен через минуту, до пяти писем за сутки.');
    sql('DELETE FROM deal_links WHERE deal=? AND doc=? AND device IS NULL').run(row.id,doc);
    mail.queue(row.id,kind,doc);
  }
  function validate(row,body,role,doc){
    if(row.closed)fail(409,'Заявка закрыта.');
    if(row.events.length!==body.version)fail(409,'Есть обновления. Проверьте последние сообщения.');
    if(row.events.length>=500&&!commands.includes(body.action))fail(409,'Достигнут лимит сообщений.');
    if(role==='director'&&(!doc||body.file!==doc||body.action!=='sign'))fail(403,'Доступно только подписание назначенного документа.');
  }
  async function change(row,role,doc,body,authorize){
    const {id,events,files}=row, action=body.action;
    testPartner.checkText(body.text);
    const partner=element.invited(id);
    const {autoManaged,autoDemo,thinking}=agent.view(id);
    if(partner&&autonomous&&action==='resend')fail(409,'Повторная отправка партнёрам на время демонстрации отключена.');
    if(partner&&!['resend','cancel','decline','join','message','offer','confirm','revise'].includes(action)&&
      !(action==='upload'&&body.kind==='file'))fail(422,'В этом пилоте доступны переписка, вложения и согласование встречи.');
    validate(row,body,role,doc);
    const client=role==='client', manager=role==='manager', waiting=row.stage==='waiting';
    if(autoManaged){
      if(thinking&&client&&['confirm','revise','proposal'].includes(action))fail(409,'Дождитесь ответа по последнему уточнению и проверьте условия.');
      const allowed=client&&(['message','proposal','confirm','revise','cancel','sign'].includes(action)||
        action==='resend'&&['rejected','verify'].includes(mail.status(id))||
        action==='upload'&&body.kind==='file');
      if(!allowed&&!(manager&&action==='takeover'))fail(409,'Заявку ведёт ИИ-менеджер. Чтобы отвечать вручную, примите диалог.');
    }
    const item={type:action,role,at:Date.now()};
    const attachments=[];
    if(body.attachments!==undefined){
      if(!['join','message'].includes(action)||!Array.isArray(body.attachments)||!body.attachments.length||body.attachments.length>10)
        fail(422,'В одном сообщении можно отправить от 1 до 10 файлов.');
      let total=0;
      item.attachments=body.attachments.map(input=>{
        const {bytes,name}=upload({name:input?.name,data:input?.data,kind:'file'});
        if((total+=bytes.length)>6*1024*1024)fail(413,'На одно сообщение доступно 6 МБ.');
        testPartner.checkText(name);
        if(/\.(txt|md|csv|tsv|json|xml)$/i.test(name))testPartner.checkText(bytes.toString('utf8'));
        const f=documentRecord(files,'file',name,bytes,role);
        f.inline=true;
        files.push(f);attachments.push([f.id,id,bytes]);
        return f.id;
      });
    }
    const target=files.find(f=>f.id===body.file&&!f.archived&&!f.inline);
    let insert,notification,delegate,agreement;
    if(action==='resend'&&client){
      atomic(()=>{resend(row);sql('UPDATE deals SET stamp=stamp+1 WHERE id=?').run(id)});
      mail.wake();return;
    }
    if(action==='takeover'&&autoManaged&&manager){
      row.manager=field(body.manager,70);
      if(row.manager.includes('\n'))fail(422,'Введите имя в одну строку.');
      item.text=field(body.text,1800);
      item.name=row.manager;
    }else if(action==='proposal'&&autoManaged&&client){
      Object.assign(item,agent.propose(row,body));
      row.stage='offer';
    }else if(action==='cancel'&&client&&(waiting||autoManaged&&['chat','offer'].includes(row.stage)) || action==='decline'&&manager&&waiting){
      row.stage=action;row.closed=1;
    }else if(action==='join'&&manager&&waiting){
      row.manager=field(body.manager,70);
      if(row.manager.includes('\n'))fail(422,'Введите имя в одну строку.');
      if(body.text||partner)item.text=field(body.text,1800,attachments.length>0);
      row.stage='chat';notification='joined';
    }else if(waiting)fail(409,'Сначала менеджер должен принять заявку.');
    else if(commands.includes(action)){
      if(action==='reserve'&&row.stage==='signing')fail(409,'Завершите согласование договора до резерва.');
      Object.assign(item,transition(balance(row),role,action,body));
      const agreed=events.findLast(e=>e.type==='confirm');
      const kpi=agreed&&events[agreed.offerIndex].offer.kpi;
      const before=balance(row);
      if(kpi&&before.accepted===before.count-1){
        if(action==='submitWork'){
          if(!['string','number'].includes(typeof body.passed)||!/^(0|[1-9]\d{0,4})$/.test(body.passed)||+body.passed>kpi.sample)
            fail(422,'Укажите число успешных проверок от 0 до '+kpi.sample+'.');
          item.passed=+body.passed;
          item.share=body.share===true;
          item.note+=' · Пройдено '+item.passed+' из '+kpi.sample+'. Порог '+kpi.minimum+'.';
        }else if(action==='acceptWork'){
          const submission=events.findLast(e=>e.type==='submitWork');
          const passed=submission?.passed;
          if(!Number.isInteger(passed)||passed<kpi.minimum)fail(409,'Порог не достигнут. Верните этап на доработку или откройте спор.');
          if(body.publish===true&&submission.share)item.proof={...kpi,passed,version:events.filter(e=>e.type==='submitWork'&&e.passed!=null).length};
        }
      }
      row.stage=item.balance.status;
    }else if(action==='message'&&(client||manager)){
      item.text=field(body.text,1800,attachments.length>0);
      if(mediator.addressed(row,item.text,!!autoManaged))item.forMediator=true;
    }else if(action==='offer'&&manager&&['chat','offer'].includes(row.stage)){
      if(body.rate!==undefined&&body.rate!==rate())fail(409,'Ставка изменилась. Обновите страницу.');
      item.offer=offer(body,rate(),partner);row.stage='offer';
      if(!events.some(e=>e.type==='offer'))notification='offer';
    }else if(['confirm','revise'].includes(action)&&client&&row.stage==='offer'){
      const ix=events.findLastIndex(e=>e.type==='offer');
      if(ix!==body.offer)fail(409,'Проверьте последнюю версию предложения.');
      if(action==='confirm'&&events[ix].offer.when<=Date.now())fail(422,'Время встречи прошло. Запросите новые условия.');
      if(action==='confirm'&&events[ix].offer.plan)item.balance=begin(events[ix].offer.plan);
      item.offerIndex=ix;row.stage=action==='confirm'?'agreed':'chat';if(action==='confirm')notification='confirm';
      if(action==='confirm'&&autoManaged){
        agreement=await makeDemoAgreement(row,events[ix].offer);
        authorize();
        files.push(agreement.file);
        row.stage='signing';
      }
    }else if((action==='upload'||action==='contract')&&(client||manager)){
      const agreed=events.findLast(e=>e.type==='confirm');
      if(action==='contract'&&(!manager||!agreed))fail(409,'Сначала согласуйте условия сделки.');
      const data=action==='contract'?contract(row,events[agreed.offerIndex].offer,body):upload(body);
      if(balance(row)&&balance(row).status!=='ready'&&data.kind!=='file')fail(409,'После резерва можно прикреплять только материалы работы.');
      if(data.kind==='contract'&&(!agreed||!manager||['signed','files','done'].includes(row.stage)))fail(409,'Договор направляет менеджер после согласования. К подписанному договору добавьте соглашение.');
      if(data.kind==='act'&&!['signed','files','done'].includes(row.stage))fail(409,'Сначала подпишите договор.');
      if(data.kind!=='file'){
        for(const f of files.filter(f=>f.kind===data.kind&&!f.archived)){
          if(f.signatures.length===2)fail(409,'Нельзя заменить подписанный документ.');
          f.archived=true;
        }
      }
      const f=documentRecord(files,data.kind,data.name,data.bytes,role);
      if(partner)f.inline=true;
      if(data.kind==='contract')row.stage='signing';
      files.push(f);item.file=f.id;insert=[f.id,id,data.bytes];
    }else if(action==='delegate'&&manager&&target&&!target.signatures.some(s=>s.by==='manager')){
      target.delegated=true;delegate=target.id;item.file=target.id;
    }else if(action==='sign'&&target){
      if((autoManaged||target.simulated)&&(!client||!target.simulated||target.kind!=='contract'||body.method!=='demo'||row.stage!=='signing'))
        fail(409,'Подписать можно только актуальный учебный договор в деморежиме.');
      const side=client?'client':'manager';
      if(target.signatures.some(s=>s.by===side)||manager&&target.delegated||role==='director'&&!target.delegated)
        fail(409,'Проверьте подписанта и актуальную версию документа.');
      const {sig,bytes}=await makeProof(env,id,target,side,body,key=>readBytes(key,id));
      authorize();
      sig.director=role==='director';
      target.signatures.push(sig);insert=[sig.id,id,bytes];item.file=target.id;item.method=sig.method;
      if(target.signatures.length===2){
        if(target.kind==='contract'){row.stage=sig.method==='demo'?'signed':'files';notification='signed'}
        if(target.kind==='act'&&!balance(row))row.stage='done';
      }
    }else fail(422,'Это действие недоступно для выбранной роли или версии документа.');
    if(balance(row)&&balance(row).status!=='ready'&&!item.balance)row.stage=balance(row).status;
    const version=events.length;
    events.push(item);
    if(agreement)events.push(...agreement.events);
    atomic(()=>{
      const now=Date.now();
      if(!sql(`UPDATE deals SET events=?,files=?,manager=?,stage=?,closed=?,updated=?,stamp=stamp+1
        WHERE id=? AND json_array_length(events)=? AND closed=0`).run(JSON.stringify(events),JSON.stringify(files),row.manager,row.stage,row.closed,now,id,version).changes)
          fail(409,'Заявка изменилась. Проверьте обновления.');
      if(insert)addBytes(...insert);
      if(agreement)for(const entry of agreement.entries)addBytes(...entry);
      for(const args of attachments)addBytes(...args);
      if(autoDemo&&!item.forMediator)agent.mark(row,action,role);
      mediator.mark(row,action,!!autoManaged);
      if(item.proof){
        const scenario=planFor(JSON.parse(sql('SELECT state FROM sessions WHERE id=?').get(row.chat).state));
        sql('INSERT INTO demo_proofs VALUES (?,?,?,?,?,?,?,?)').run(id,row.company,scenario,Math.floor(now/day)*day,item.proof.sample,item.proof.minimum,item.proof.passed,item.proof.version);
      }
      const milestone=action==='join'?'reply':action==='confirm'?'agreed':action==='acceptWork'&&row.stage==='paid'?'accepted':null;
      if(milestone)journey?.log(row.chat,milestone);
      if(delegate)resend(row,delegate);
      if(notification&&!partner&&!autoManaged)mail.queue(id,notification);
      if(autoManaged&&action==='proposal')journey?.log(row.chat,'reply');
      if(row.closed)sql('DELETE FROM deal_links WHERE deal=?').run(id);
      sql('UPDATE sessions SET touched=? WHERE id=?').run(now,row.chat);
    });
    mail.wake();
    if(autoManaged)agent.wake();
  }
  let uploads=0;
  async function handle({req,res,path,json,accounts,readBody,projectPilot=false}){
    if(req.method!=='POST'||!['http://'+req.headers.host,'https://'+req.headers.host].includes(req.headers.origin)||
       req.headers['content-type']?.split(';')[0]!=='application/json')fail(403,'Откройте страницу на сайте.');
    const large=path==='/api/deals/upload';
    if(large&&uploads>=2)fail(429,'Загрузка уже идёт. Повторите через минуту.');
    if(large&&!accounts.read(req)&&!req.headers.cookie?.includes('kv_desk='))fail(403,'Войдите в кабинет.');
    if(large)uploads++;
    try{
      const body=await readBody(req,large?9*1024*1024:18000);
      const withFiles=['message','join'].includes(body.action)&&body.attachments!==undefined;
      if((large&&!['upload','sign','previewDraft'].includes(body.action)&&!withFiles)||(!large&&(withFiles||body.action==='previewDraft')))fail(400,'Недопустимый запрос.');
      let row,role,doc='',items,authorize;
      if(projectPilot){
        const invite=element.invitation();
        if(!autonomous||!invite?.projectPilot||invite.id!==body.id||body.actor!=='client'||
           !['read','download','message','confirm','revise'].includes(body.action))
          fail(403,'Доступен только диалог по приглашению команды проекта.');
        row=get(invite.id);role='client';
        if(row?.stage==='waiting'&&!['read','download'].includes(body.action))
          fail(409,'Дождитесь первого ответа представителя.');
        authorize=()=>{if(element.invitation()?.id!==invite.id)fail(409,'Пилот изменился.')};
      }else if(body.actor==='client'){
        const ctx=accounts.read(req);
        if(!ctx||ctx.chat!==body.chatId)fail(409,'Диалог изменился. Обновите страницу.');
        row=latest(ctx.chat);role='client';
        if(!row||row.id!==body.id)fail(409,'Откройте текущую заявку.');
        authorize=()=>{if(accounts.read(req)?.chat!==ctx.chat)fail(403,'Сессия истекла.')};
      }else if(body.actor==='manager'){
        const access=mail.signin(req,res,body);
        if(access.logout)return json(200,access);
        ({items}=access);({role,doc}=access.current);
        row=get(access.current.id);
        authorize=()=>{mail.signin(req,res,body)};
      }else fail(403,'Не указан участник.');
      if(!row)fail(404,'Заявка недоступна.');
      if(body.action==='credentials'){
        if(role!=='manager'||doc||row.closed)fail(403,'Доступно только менеджеру заявки.');
        return json(200,mail.credentials(row.id));
      }
      if(doc)show(row,doc);
      if(body.action==='mediate'){
        const answer=await mediator.run(row,role,doc,body,authorize);
        if(answer)return json(200,answer);
        return json(200,{deal:show(get(row.id)),role,items});
      }
      const showPDF=async(file,bytes)=>{
        const pdf=await preview(row.id,file,bytes);
        authorize();
        const fresh=get(row.id);
        if(!fresh||fresh.chat!==row.chat||fresh.closed!==row.closed)fail(409,'Заявка изменилась. Откройте её заново.');
        if(doc)show(fresh,doc);
        if(res.destroyed)return;
        res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':pdf.length,
          'Content-Disposition':'attachment; filename="preview.pdf"','Cache-Control':'private, no-store',
          'Content-Security-Policy':"default-src 'none'; sandbox"});
        res.end(pdf);
      };
      if(body.action==='previewDraft'){
        if(doc||role==='director'||row.closed||(role==='client'&&row.stage==='waiting'))fail(403,'Просмотр недоступен.');
        const file=upload({name:body.name,data:body.data,kind:'file'});
        return await showPDF(file,file.bytes);
      }
      if(body.action==='download'||body.action==='preview'){
        const permitted=row.files.filter(f=>!doc||f.id===doc).flatMap(f=>[f,...f.signatures]);
        const file=permitted.find(f=>f.id===body.file);
        if(!file)fail(404,'Файл недоступен.');
        const bytes=readBytes(file.id,row.id);
        if(body.action==='preview')return await showPDF(file,bytes);
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,
          'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name),'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; sandbox"});
        return res.end(bytes);
      }
      if(body.action==='read'&&body.stamp===row.stamp)return json(200,{same:true});
      if(body.action!=='read'){
        await change(row,role,doc,body,authorize);
        row=get(row.id);
      }
      return json(200,{deal:show(row,doc),role,items});
    }finally{if(large)uploads--}
  }
  function finance(){
    const totals={held:0,paid:0,commission:0,returned:0};
    const rows=[];
    for(const row of sql('SELECT id,name,events FROM deals ORDER BY updated DESC').iterate()){
      row.events=JSON.parse(row.events);
      const b=balance(row);
      if(!b)continue;
      for(const k of Object.keys(totals))totals[k]+=b[k];
      rows.push({id:row.id,name:row.name,version:row.events.length,balance:b,label:labels[b.status],
        notes:b.status==='disputed'?row.events.filter(e=>e.note).map(e=>e.role+' · '+e.note):[]});
    }
    return {rate:rate(),totals,rows};
  }
  async function moderate(body){
    if(body.action==='tariff'){
      if(!Number.isInteger(body.rate)||body.rate<0||body.rate>2000)fail(422,'Ставка от 0 до 20%.');
      sql('INSERT OR REPLACE INTO demo_tariff VALUES(1,?)').run(body.rate);
    }else{
      const row=get(body.id);
      if(!row||!['refund','resume'].includes(body.action))fail(409,'Проверьте сделку.');
      await change(row,'admin','',body);
    }
    return finance();
  }
  return {autonomous,element,testPartner,finance,results,moderate,protectedDeal:id=>!!balance(get(id)??{events:[]})||['signing','signed','files'].includes(get(id)?.stage),create,active,notifications,history,handle,view:chat=>show(latest(chat)),stop(){agent.stop();mediator.stop();mail.stop()}};
}
