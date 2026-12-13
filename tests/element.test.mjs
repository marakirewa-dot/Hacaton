import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server.mjs';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {template} from '../lib/deal-mail.mjs';

async function fixture(t,convertOffice){
  const sent=[];
  const env={AI_OFFLINE:'1',DEAL_DEMO:'1',ADMIN_PASSWORD:randomUUID(),
    MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex')};
  const srv=createApp({env,convertOffice,dbPath:':memory:',mailboxTransport:()=>({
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
      if(r.ok&&r.headers.get('content-type')==='application/pdf'){
        assert.equal(r.status,expected);assert.match(r.headers.get('cache-control'),/no-store/);
        return Buffer.from(await r.arrayBuffer());
      }
      if(body?.action==='download'&&r.ok){assert.equal(r.status,expected);return Buffer.from(await r.arrayBuffer())}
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
  assert.ok(sent[0].text.includes(data.brief));assert.match(template(sent[0].text),/Пятого Элемента/);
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

test('Вложения партнёра — первый ответ, проверка всей пачки и скачивание клиентом',async t=>{
  const {a,m,g,sent,prepare}=await fixture(t);
  const data=await prepare('files@example.invalid');
  await a('admin/element/send',data);
  const {deal:{id},chatId}=await a('session');
  const access=sent[0].text.match(/#access=([\w-]+)/)[1];
  await m('deals',{actor:'manager',action:'enter',access});
  const file=(name,text)=>({name,data:Buffer.from(text).toString('base64')});
  const pdf=file('Условия.pdf','%PDF-1.6');
  const join={id,actor:'manager',action:'join',version:0,manager:'Анна'};
  await m('deals/upload',{...join,attachments:[pdf,file('Ложный.docx','no')]},422);
  await m('deals/upload',{...join,attachments:[pdf,file('test.exe','no')]},422);
  await m('deals/upload',{...join,attachments:[...Array(11).fill(pdf)]},422);
  await m('deals/upload',{...join,attachments:[file('big.txt','a'.repeat(6*1024*1024)),pdf]},413);
  assert.equal((await a('session')).deal.files.length,1);
  const text='Условия пилота\n'.repeat(350);
  const attachments=[pdf,file('Задачи.docx','PK\x03\x04'),file('Вставленный текст.txt',text)];
  const {deal:d}=await m('deals/upload',{...join,attachments});
  assert.equal(d.stage,'chat');assert.equal(d.events[0].text,'');
  assert.deepEqual(d.events[0].attachments,d.files.slice(1).map(f=>f.id));
  assert.equal(d.files[3].kind,'file');assert.ok(d.files[3].inline);
  const client={id,chatId,actor:'client'};
  const request={...client,action:'download',file:d.files[3].id};
  await g('deals',request,409);
  assert.equal((await a('deals',request)).toString(),text);
  await m('deals/upload',{id,actor:'manager',action:'upload',version:1,kind:'contract',...pdf},422);
  const reply={...client,action:'message',version:1,attachments:[file('Смета.xlsx','PK\x03\x04')],text:'Вот смета'};
  await a('deals/upload',reply);
  await a('deals/upload',reply,409);
  const read=(await m('deals',{id,actor:'manager',action:'read'})).deal;
  assert.equal(read.events[1].text,reply.text);
  assert.equal(read.files.at(-1).name,'Смета.xlsx');
  assert.equal(sent.length,1);
});

test('Открытие Word не изменяет вложение, черновик или переписку и требует доступа к файлу',async t=>{
  const doc=Buffer.from('PK\x03\x04договор');
  const pdf=Buffer.from('%PDF-1.7\nTest preview');
  let calls=0;
  const {a,m,g,sent,prepare}=await fixture(t,async(ext,bytes)=>{
    assert.equal(ext,'docx');assert.deepEqual(Buffer.from(bytes),doc);
    calls++;return pdf;
  });
  const data=await prepare('reader@example.invalid');
  await a('admin/element/send',data);
  const {deal:{id},chatId}=await a('session');
  const client={id,chatId,actor:'client'},manager={id,actor:'manager'};
  const draft={...manager,name:'Договор.docx',data:doc.toString('base64'),action:'previewDraft'};
  await g('deals/upload',draft,403);
  await m('deals',{...manager,action:'enter',access:sent[0].text.match(/#access=([\w-]+)/)[1]});
  await m('deals/upload',{...draft,data:'bm8='},422);
  assert.deepEqual(await m('deals/upload',draft),pdf);
  assert.equal((await a('session')).deal.files.length,1);
  assert.equal((await a('session')).deal.events.length,0);
  const {deal}=await m('deals/upload',{...manager,action:'join',version:0,manager:'Анна',attachments:[draft]});
  const preview={action:'preview',file:deal.files[1].id};
  await g('deals',{...client,...preview},409);
  await a('deals',{...client,...preview,file:randomUUID()},404);
  await a('deals',{...client,...preview,file:deal.files[0].id},422);
  assert.deepEqual(await a('deals',{...client,...preview}),pdf);
  assert.deepEqual(await m('deals',{...manager,...preview}),pdf);
  assert.equal(calls,3);
  assert.deepEqual(await a('deals',{...client,...preview,action:'download'}),doc);
  assert.equal((await a('session')).deal.events.length,1);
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
