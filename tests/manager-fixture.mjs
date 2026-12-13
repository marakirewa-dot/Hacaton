import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server.mjs';

export const approved='Покупатели магазина задают вопросы по доставке и возвратам. Нужен помощник по базе знаний с ответами по инструкциям и ссылкой на источник.';
export const crm='Настроить CRM Битрикс24 для заявок на расчёт кухни. Не терять обращения и назначать ответственного.';
export async function setupManager(t,options={}){
  const env={AI_OFFLINE:options.cloudFetch?'0':'1',DEAL_DEMO:'1',DEAL_AI_MANAGER:'1',ADMIN_PASSWORD:randomUUID(),
    MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex'),...options.env};
  const sent=[];
  const server=createApp({env,dbPath:options.dbPath||':memory:',testPartner:options.testPartner,
    cloudFetch:options.cloudFetch||(()=>{throw Error('No external API in tests')}),
    mailboxTransport:()=>({verify:async()=>{},send:async m=>{sent.push(m);return {accepted:true,saved:false}}})});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t?.after(()=>server.listening?new Promise(r=>server.close(r)):null);
  const origin='http://127.0.0.1:'+server.address().port;
  function browser(){
    const cookies=new Map();
    const run=async(path,body,expected=200)=>{
      const r=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{
        origin,'content-type':'application/json',cookie:[...cookies.values()].join('; ')},body:JSON.stringify(body)});
      for(const value of r.headers.getSetCookie())cookies.set(value.split('=')[0],value.split(';')[0]);
      const data=r.headers.get('content-type').includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
      assert.equal(r.status,expected,path+' '+body?.action+' '+(data.error||''));return data;
    };
    run.cookies=cookies;
    return run;
  }
  const admin=browser(),c=browser(),m=browser();
  await admin('account/login',{email:'admin',password:env.ADMIN_PASSWORD});
  if(!options.omitMail)await admin('admin/mail/connect',{provider:'regru',password:'fake'});
  const request=async(problem=approved,user=c)=>{
    const {chatId,revision}=await user('session');
    const s=await user('turn',{action:'edit',chatId,revision,requestId:randomUUID(),brief:{problem,business:'Торговля',goal:'Тестовая задача для магазина'}});
    return {state:s,lead:{chatId,revision:s.revision,companyId:s.matches[0]?.id,brief:problem,name:'Демо Клиент',consent:true}};
  };
  const settled=async(user=c)=>{
    for(let i=0;i<120;i++){
      const d=(await user('session')).deal;
      if(d&&!d.thinking)return d;
      await delay(15);
    }
    throw Error('Нет ответа менеджера');
  };
  const access=()=>sent.at(-1).text.match(/#access=([\w-]+)/)[1];
  return {env,sent,c,m,admin,browser,request,settled,access,origin,server};
}
