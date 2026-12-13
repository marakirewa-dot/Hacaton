import {fail} from './deal-files.mjs';
import {advise,cloudOptions,context,mention} from './mediator-agent.mjs';
import {blank,edit,modes,ready,review,snapshot,toggle} from './mediation.mjs';

export function control(r,side,body,demo){
  if(body.serial!==r.serial)fail(409,'Протокол изменился. Откройте свежую версию.');
  if(body.op==='consent'){
    toggle(r,side,body.on);
    return;
  }
  if(!ready(r,demo))fail(409,'Сначала включите медиатора.');
  if(body.op==='mode'&&modes.includes(body.mode)){r.mode=body.mode;return}
  if(body.op==='vote')return snapshot(r,side,demo);
  if(body.op==='edit')return edit(r,side,body.updates);
  fail(422,'Выберите действие с протоколом.');
}
export function display(r,demo){
  return {...r,active:ready(r,demo),demo};
}
export function createMediator(db,env,{get,atomic,settings,provider,agent}){
  if(env.DEAL_MEDIATOR==='0')return {view:()=>undefined,mark(){},addressed:()=>false,stop(){},
    run(){fail(404,'Медиатор отключён.')}};
  db.exec('CREATE TABLE IF NOT EXISTS deal_mediation('+
    'deal TEXT PRIMARY KEY REFERENCES deals(id) ON DELETE CASCADE,state TEXT NOT NULL,'+
    'pending INTEGER NOT NULL DEFAULT 0,calls INTEGER NOT NULL DEFAULT 0);'+
    'CREATE INDEX IF NOT EXISTS mediation_queue ON deal_mediation(pending) WHERE pending>0');
  const select=db.prepare('SELECT * FROM deal_mediation WHERE deal=?');
  const write=db.prepare('INSERT INTO deal_mediation(deal,state,pending) VALUES(?,?,?) '+
    'ON CONFLICT(deal) DO UPDATE SET state=excluded.state,pending=excluded.pending');
  const stamp=db.prepare('UPDATE deals SET stamp=stamp+1 WHERE id=?');
  const charge=db.prepare('UPDATE deal_mediation SET calls=calls+1 WHERE deal=? AND calls<48');
  const read=id=>JSON.parse(select.get(id)?.state||'null')||blank();
  const view=(row,demo)=>!row.closed&&row.stage!=='waiting'?display(read(row.id),!!demo):undefined;
  const eligible=(row,demo,role)=>!row.closed&&row.stage!=='waiting'&&(role==='client'||role==='manager'&&!demo);
  const cloud=row=>{
    const config=cloudOptions(env,settings?.(),provider,row.source);
    return config&&charge.run(row.id).changes?config:null;
  };
  const inflight=new Map();
  let stopped=false,timer;
  const delay=env.AI_OFFLINE==='1'?20:1450;
  function save(id,r,ms=0){
    r.serial++;
    write.run(id,JSON.stringify(r),r.pending?Date.now()+ms:0);
    stamp.run(id);
    if(r.pending)wake();
  }
  function mark(row,action,demo){
    if(!select.get(row.id))return;
    if(action==='takeover'||row.closed){
      // A person taking over has never consented. Do not revive the simulated
      // manager's approvals or any work in flight.
      const r=blank();r.serial=read(row.id).serial;r.cursor=row.events.length;
      save(row.id,r);
      return;
    }
    const r=read(row.id);
    if(!ready(r,demo)||!['message','proposal','offer','confirm','revise','autoReply'].includes(action))return;
    r.pending=true;save(row.id,r,row.events.at(-1)?.forMediator?0:delay);
  }
  function addressed(row,text,demo){
    if(!mention(text))return false;
    if(!ready(read(row.id),demo))fail(409,'Включите медиатора в карточке переговоров.');
    if(agent.view(row.id).thinking)fail(409,'Дождитесь ответа ИИ-менеджера, затем обратитесь к медиатору.');
    return true;
  }
  async function run(row,role,doc,body,authorize){
    const demo=!!agent.view(row.id).autoManaged;
    if(doc||!eligible(row,demo,role))fail(403,'Медиатор доступен только участникам открытого диалога.');
    const r=read(row.id);
    if(body.op==='private'){
      if(!ready(r,demo))fail(409,'Сначала включите медиатора.');
      const input=context(row,r,body.task,role,body.ref);
      if(!input.selected)fail(422,'Выберите тип подсказки.');
      const answer=await advise(input,cloud(row));
      authorize();
      const fresh=get(row.id);
      if(stopped||!fresh||fresh.closed||!ready(read(row.id),!!agent.view(row.id).autoManaged))
        fail(409,'Участие медиатора изменилось.');
      return answer; // never stored in either events or mediation state
    }
    if(body.version!==row.events.length)fail(409,'Есть новые сообщения. Проверьте протокол.');
    control(r,role,body,demo);
    if(body.op==='consent'&&ready(r,demo))r.pending=true;
    atomic(()=>save(row.id,r));
  }
  async function execute(id){
    const row=get(id);
    const r=read(id);
    if(!row||!r.pending)return;
    const state=agent.view(id);
    if(row.closed||!ready(r,!!state.autoManaged)){
      r.pending=false;save(id,r);return;
    }
    if(state.thinking){
      db.prepare('UPDATE deal_mediation SET pending=? WHERE deal=?').run(Date.now()+450,id);
      return;
    }
    const next=await review(row,r,()=>cloud(row));
    if(stopped)return;
    atomic(()=>{
      const latest=read(id),fresh=get(id);
      if(!fresh||fresh.closed||latest.serial!==r.serial||!latest.pending)return;
      if(fresh.events.length!==row.events.length){save(id,latest,delay);return}
      save(id,next);
    });
  }
  function pump(){
    if(stopped)return;
    clearTimeout(timer);
    const jobs=db.prepare('SELECT deal,pending FROM deal_mediation WHERE pending>0 ORDER BY pending LIMIT 8').all();
    let wait=Infinity;
    for(const job of jobs){
      if(inflight.has(job.deal)||inflight.size>=3)continue;
      if(job.pending>Date.now()){wait=Math.min(wait,job.pending-Date.now());continue}
      const id=job.deal;
      const serial=read(id).serial;
      inflight.set(id,serial);
      execute(id).catch(()=>{
        if(stopped)return;
        const r=read(id);
        if(r.serial===serial&&select.get(id)){
          r.pending=false;r.source='error';save(id,r);
        }
      }).finally(()=>{inflight.delete(id);wake()});
    }
    if(wait<Infinity){timer=setTimeout(pump,Math.max(1,wait));timer.unref()}
  }
  function wake(){if(!stopped)setImmediate(pump)}
  wake();
  return {view,mark,addressed,run,stop(){stopped=true;clearTimeout(timer)}};
}
