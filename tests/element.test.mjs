import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server.mjs';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {template} from '../lib/deal-mail.mjs';

async function fixture(t){
  const sent=[];
  const env={AI_OFFLINE:'1',DEAL_DEMO:'1',ADMIN_PASSWORD:randomUUID(),
    MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex')};
  const srv=createApp({env,dbPath:':memory:',mailboxTransport:()=>({
    verify:async()=>{},send:async m=>{sent.push(m);return {accepted:true,saved:false}}
  })});
  srv.listen(0,'127.0.0.1');await once(srv,'listening');
  t.after(()=>new Promise(r=>srv.close(r)));
  const origin='http://127.0.0.1:'+srv.address().port;
  function agent(){
    const jar=new Map();
    return async(path,body,expected=200)=>{
      const r=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{
        origin,'content-type':'application/json',cookie:[...jar.values()].join('; ')},body:JSON.stringify(body)});
      for(const value of r.headers.getSetCookie())jar.set(value.split('=')[0],value.split(';')[0]);
      const data=await r.json();assert.equal(r.status,expected,path+' '+(data.error||''));return data;
    };
  }
  const a=agent(),m=agent(),g=agent();
  await a('account/login',{email:'admin',password:env.ADMIN_PASSWORD});
  await a('admin/mail/connect',{provider:'regru',password:'fake'});
  const prepare=async address=>{
    const {chatId}=await a('admin/element',{address});
    const s=await a('session');assert.equal(s.chatId,chatId);
    assert.deepEqual(s.matches.map(v=>v.id),['m11']);assert.ok(!JSON.stringify(s).includes(address));
    assert.match(s.elementDraft.text,/8 из 8/);
    return {chatId,revision:s.revision,companyId:'m11',elementTicket:s.elementDraft.ticket,
      partnerConsent:true,consent:true,brief:s.elementDraft.text,name:'Магазин'};
  };
  return {a,m,g,sent,prepare};
}

test('Пятый Элемент — один получатель, реальный ответ и согласование без цены',async t=>{
  const {a,m,g,sent,prepare}=await fixture(t);
  const address='representative@example.invalid';
  await g('admin/element',{address},401);
  await a('admin/element',{address:'one@example.org,other@example.org'},422);
  await a('admin/element',{address:'sales@rtyujbvb.ru'},422);
  const data=await prepare(address);
  await g('admin/element/send',data,401);
  await a('admin/element/send',{...data,consent:false},422);
  await a('admin/element/send',{...data,partnerConsent:false},409);
  await a('admin/element/send',{...data,elementTicket:'wrong'},409);
  await a('admin/element/send',{...data,companyId:'m3'},409);
  await a('leads',data,409);
  assert.equal(sent.length,0);
  await a('admin/element/send',{...data,address:'other@example.invalid'});
  await a('admin/element/send',data);
  const s=await a('session');
  assert.equal(s.elementDraft,null);assert.equal(s.deal.partner,true);
  assert.equal(sent.length,1);assert.equal(sent[0].to,address);
  assert.ok(!sent[0].text.includes(data.brief));assert.match(template(sent[0].text),/Пятого Элемента/);
  const id=s.deal.id;
  const manager=(action,version,body={},status)=>m('deals',{actor:'manager',action,version,id,...body},status);
  const opened=await manager('enter',0,{access:sent[0].text.match(/#access=([\w-]+)/)[1]});
  assert.equal(opened.deal.stage,'waiting');assert.equal(opened.deal.brief,data.brief);
  assert.equal(opened.deal.delivery,'accepted');assert.ok(!JSON.stringify(opened).includes(address));
  await manager('join',0,{manager:'Анна'},422);
  await manager('join',0,{manager:'Анна',text:'Какие есть инструкции?'});
  assert.equal((await a('session')).deal.events[0].text,'Какие есть инструкции?');
  await manager('delegate',1,{file:opened.deal.files[0].id},422);
  const client=(action,version,body)=>a('deals',{actor:'client',id,chatId:data.chatId,action,version,...body});
  await client('message',1,{text:'Есть правила возврата.'});
  const proposal=await manager('offer',2,{scope:'Ответы',result:'8 из 8',slot:'2099-01-02T09:00',place:'В чате'});
  assert.equal(proposal.deal.events[2].offer.plan,null);
  await client('confirm',3,{offer:2});
  assert.equal((await manager('read',4)).deal.stage,'agreed');
  assert.equal(sent.length,1);
});

test('Подготовка следующей заявки и обычная заявка m11 не меняют адресата',async t=>{
  const {a,sent,prepare}=await fixture(t);
  const first=await prepare('first@example.invalid');
  const second=await prepare('second@example.invalid');
  await a('admin/element/send',first,409);
  await a('admin/element/send',second);
  await a('account/open',{id:first.chatId,chatId:second.chatId});
  await a('admin/element/send',first);
  const {chatId}=await a('new',{chatId:first.chatId});
  const s=await a('turn',{action:'edit',chatId,revision:0,requestId:randomUUID(),
    brief:{problem:'Нужен помощник для ответов по базе знаний',business:'Торговля'}});
  await a('leads',{chatId,companyId:'m11',consent:true,brief:'Обычное демо',name:'Демо',revision:s.revision});
  assert.deepEqual(sent.map(m=>m.to),['second@example.invalid','first@example.invalid','sales@rtyujbvb.ru']);
});
