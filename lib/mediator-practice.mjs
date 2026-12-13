// Disposable, bounded rehearsal. No database rows, accounts, delivery, invitations
// or state transitions of a real order are reachable through this endpoint.
import {randomBytes} from 'node:crypto';
import {fail,field} from './deal-files.mjs';
import {createGateway} from './gateway.mjs';
import {context,advise,cloudOptions} from './mediator-agent.mjs';
import {blank,review} from './mediation.mjs';
import {control,display} from './mediator-workflow.mjs';

export const sample=[
  'А за сколько вы сможете внедрить голосового помощника?',
  'За 150 тысяч рублей, примерно за три недели.',
  'Если включите интеграцию с CRM, то меня устраивает.',
  'Договорились.'
];
const task='Голосовой помощник для записи пациентов по телефону. Клиника использует Битрикс24.';
const event=(role,text)=>({type:'message',role,text});
const ttl=30*60*1000;
export function practice(env,settings,cloudFetch){
  const sessions=new Map();
  const provider=createGateway(cloudFetch,{limit:3,perMinute:12,perClient:6});
  const prune=()=>{for(const [k,v] of sessions)if(v.until<Date.now()&&!v.locked)sessions.delete(k)};
  const clock=setInterval(prune,60000);clock.unref();
  const close=()=>{clearInterval(clock);sessions.clear()};
  async function handle({req,readBody,json}){
    if(req.method!=='POST'||!['http://'+req.headers.host,'https://'+req.headers.host].includes(req.headers.origin)||
       req.headers['content-type']?.split(';')[0]!=='application/json')fail(403,'Откройте демонстрацию на сайте.');
    const body=await readBody(req,8192);
    const address=env.TRUST_PROXY==='1'&&req.headers['x-real-ip']||req.socket.remoteAddress||'local';
    const side=body.side;
    if(!['client','manager'].includes(side))fail(422,'Выберите сторону.');
    let key=body.key,session=sessions.get(key);
    if(body.op==='start'){
      prune();
      if(sessions.size>=500)fail(429,'Сейчас много демонстраций. Повторите позже.');
      if(session&&!session.locked)sessions.delete(key);
      key=randomBytes(24).toString('base64url');
      session={r:{...blank(),enabled:['client','manager']},row:{brief:task,events:sample.map((text,i)=>event(i%2?'manager':'client',text))},
        calls:0,until:Date.now()+ttl};
      sessions.set(key,session);
    }
    if(!session||session.until<Date.now())fail(410,'Время примера истекло. Начните заново.');
    if(session.locked)fail(409,'Дождитесь разбора предыдущего сообщения.');
    const cloud=()=>session.calls++<16?cloudOptions(env,settings(),provider,address):null;
    session.locked=true;
    try{
      const row=structuredClone(session.row);
      let r=structuredClone(session.r);
      if(body.op!=='start'&&body.serial!==r.serial)fail(409,'Версия изменилась. Начните заново.');
      if(body.op==='private'){
        if(!['draft','risk','explain'].includes(body.task))fail(422,'Выберите вид подсказки.');
        return json(200,await advise(context(row,r,body.task,side,body.ref),cloud()));
      }
      if(body.op==='start'||body.op==='message'){
        if(body.op==='message'){
          if(row.events.length>=44)fail(429,'Достигнут лимит примера. Начните заново.');
          row.events.push(event(side,field(body.text,900)));
        }
        r=await review(row,r,cloud);
      }else if(['mode','vote','edit'].includes(body.op))control(r,side,body,false);
      else fail(422,'Выберите действие.');
      r.serial++;
      Object.assign(session,{r,row,until:Date.now()+ttl});
      json(200,{key,deal:{...row,mediation:display(r,false)}});
    }finally{session.locked=false}
  }
  return {handle,close};
}
