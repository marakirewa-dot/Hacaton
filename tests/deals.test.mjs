import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,generateKeyPairSync,sign} from 'node:crypto';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {deadline,template} from '../lib/deal-mail.mjs';
import {dealBrief} from '../lib/deals.mjs';
import {mailTransport} from '../lib/site-mail.mjs';

export async function setup(t,port=0,testPartner){
  const sent=[];
  const env={DEAL_DEMO:'1',AI_OFFLINE:'1',ADMIN_PASSWORD:randomUUID(),MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex')};
  const server=createApp({env,dbPath:':memory:',testPartner,mailboxTransport:()=>({verify:async()=>{},send:async m=>{sent.push(m);return {accepted:true,saved:true}}})});
  server.listen(port,'127.0.0.1');await once(server,'listening');
  t?.after(()=>new Promise(r=>server.close(r)));
  const origin='http://127.0.0.1:'+server.address().port;
  function browser(){
    let cookie='';
    const call=async (p,data,status=200)=>{
      const r=await fetch(origin+'/api/'+p,{method:data?'POST':'GET',headers:{cookie,origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
      const ck=r.headers.get('set-cookie');if(ck)cookie=ck.split(';')[0];
      const result=r.headers.get('content-type').includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
      assert.equal(r.status,status,p+' '+(result.error||''));
      return result;
    };
    call.cookie=()=>cookie;
    return call;
  }
  const admin=browser();
  await admin('account/login',{email:'admin',password:env.ADMIN_PASSWORD});
  await admin('admin/mail/connect',{provider:'regru',password:'fake'});
  const c=browser(),m=browser();
  const {chatId}=await c('session');
  const turn=(revision,action,params={},status)=>c('turn',{action,revision,chatId,requestId:randomUUID(),...params},status);
  const state=await turn(0,'edit',{brief:{problem:'Нужна CRM для учёта заявок в Битрикс24',business:'Фабрика кухонь',tools:'Битрикс24',goal:'Не терять заявки'}});
  assert.ok(state.matches.length);
  const lead={companyId:state.matches[0].id,revision:state.revision,chatId,consent:true,brief:'Назначать ответственного за расчёт кухни',name:'Демо Клиент',email:'outsider@example.org'};
  const key=()=>sent.findLast(s=>s.to==='sales@rtyujbvb.ru').text.match(/#access=([\w-]+)/)[1];
  return {origin,sent,browser,c,m,chatId,lead,turn,key,server,admin};
}
function proof(id,f,role){
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const statement=JSON.stringify(['KV-DEMO-1',id,f.id,f.sha,role]);
  return {method:'demo',file:f.id,key:publicKey.export({type:'spki',format:'der'}).toString('base64'),
    signature:sign('sha256',Buffer.from(statement),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')};
}
if(!process.env.KV_MOCK){
test('Вход менеджера без фиктивной реплики, уведомления, выход и доступ к подписи',async t=>{
  const {m,c,browser,lead,chatId,key,sent,origin,turn}=await setup(t);
  const a=await c('leads',{...lead,brief:'Тест <img src="x">\n\nПодключение'});
  const {id}=a.deal;
  const html=template(sent[0].text);
  assert.ok(html.includes('href="https://rtyujbvb.ru/manager#access='+key()+'"'));
  assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img'));
  const check=await fetch(origin+'/deal-sign');
  assert.equal(check.status,200);assert.ok(check.headers.get('content-security-policy').includes("connect-src 'none'"));
  assert.equal((await fetch(origin+'/sign')).status,200);
  assert.equal(a.notifications[0].id,id);
  assert.ok(a.matches.every(m=>!m.profileUrl&&!m.email&&!m.hasWebsite&&m.criteria.every(c=>!c.source?.url&&!c.source?.offerUrl)));
  const directory=await c('catalog');
  assert.ok(directory.companies.every(m=>!m.profileUrl&&!m.email&&!m.hasWebsite));
  await m('deals',{actor:'manager',action:'enter',access:key()});
  const result=await m('deals',{actor:'manager',id,action:'join',version:0,manager:'Менеджер по продажам'});
  assert.equal(result.deal.events.length,1);assert.equal(result.deal.events[0].text,undefined);
  assert.equal((await c('session')).notifications[0].detail,'Чат с менеджером');
  await turn(1,'consult',{text:'Только менеджер'},409);
  await m('deals',{actor:'manager',action:'logout'});
  await m('deals',{actor:'manager',id,action:'read'},403);
  await browser()('deals',{actor:'manager',action:'enter',access:key()},403);
  await c('deals',{actor:'client',id,chatId,action:'resend',version:1},429);
});
test('Явный отказ от старой задачи сохраняет историю, в ТЗ уходит уточнение',()=>{
  const brief={problem:'Теряем клиентов, хочу голосового бота, чтобы отвечал на звонки',business:'Фабрика кухонь',
    goal:'Забыли отправить расчёт стоимости. Голосовой бот не нужен. Нужно назначать ответственного за расчёт в Битрикс24 и напоминать о сроке. Кого теперь выбрать?'};
  const corrected=dealBrief({brief,needs:['crm']});
  assert.equal(corrected.business,brief.business);
  assert.match(corrected.problem,/Битрикс24/);
  assert.doesNotMatch(corrected.problem,/хочу голосового|Кого теперь/);
  assert.match(brief.problem,/хочу голосового/);
  assert.equal(dealBrief({brief:{...brief,goal:'Больше обращений'},needs:['voice']}).problem,brief.problem);
});
test('Транзакционная ссылка не копируется в исходящие и не задерживает статус письма',async()=>{
  let copied=false,sent=false;
  const post=mailTransport({provider:'regru',address:'info@rtyujbvb.ru',password:'stub'},{
    transactional:true,composeHtml:template,
    smtp:()=>({close(){},async sendMail({raw}){sent=raw.toString().includes('multipart/alternative');return {accepted:['sales@rtyujbvb.ru']}}}),
    imap:()=>{copied=true;throw Error('No copy expected')}
  });
  const result=await post.send({subject:'Deal',to:'sales@rtyujbvb.ru',text:['Demo','Title','Enter','https://rtyujbvb.ru/manager#access='+'s'.repeat(43),'Brief'].join('\n\n')});
  assert.ok(sent);assert.equal(copied,false);assert.deepEqual(result,{accepted:true,saved:false});
});
test('Сроки учитывают ночь и выходные',()=>{
  const at=Date.parse('2026-12-11T17:30:00+03:00');
  assert.equal(deadline(at,2),Date.parse('2026-12-14T10:30:00+03:00'));
  assert.equal(deadline(at,9),Date.parse('2026-12-14T17:30:00+03:00'));
});
test('ТЗ, почта, отдельные роли, сделка, файлы, две подписи и смена чата',async t=>{
  const {sent,browser,c,m,chatId,lead,turn,key,admin}=await setup(t);
  await c('leads',{...lead,consent:false},422);
  const initial=await c('leads',lead),id=initial.deal.id;
  assert.equal(sent.length,1);assert.equal(sent[0].to,'sales@rtyujbvb.ru');
  assert.ok(sent[0].text.includes(lead.brief));
  assert.ok(!JSON.stringify(initial).includes(key()));
  assert.equal((await c('leads',lead)).deal.id,id);assert.equal(sent.length,1);
  await c('leads',{...lead,brief:'Повтор'},409);
  await turn(1,'consult',{text:'Скрытый личный бюджет'});
  await turn(2,'refine',{},409);
  const call=(b,actor)=>(action,version,extra={},status=200)=>b(['upload','sign'].includes(action)?'deals/upload':'deals',{id,actor,chatId,action,version,...extra},status);
  const client=call(c,'client'),manager=call(m,'manager');
  const opened=await manager('enter',0,{access:key()});
  assert.equal(opened.deal.stage,'waiting');
  assert.doesNotMatch(JSON.stringify(opened),/Скрытый|Фабрика кухонь|outsider@/);
  await call(browser(),'manager')('enter',0,{access:key()},403);
  await call(c,'manager')('read',0,{},403);
  await call(browser(),'client')('read',0,{},409);
  await client('join',0,{manager:'Wrong',text:'Hi'},409);
  await manager('join',0,{manager:'Анна',text:'Какой срок запуска?'});
  await turn(2,'consult',{text:'Нельзя'},409);
  await client('message',0,{text:'Устаревший ответ'},409);
  await client('message',1,{text:'Две недели.'});
  const data=Buffer.from('Содержание документа');
  const file={kind:'file',name:'Детали.txt',data:data.toString('base64')};
  await client('upload',2,{...file,name:'test.exe'},422);
  const attached=await client('upload',2,file);
  const fileId=attached.deal.files.at(-1).id;
  assert.deepEqual(await manager('download',3,{file:fileId}),data);
  const offer={scope:'CRM',result:'Отчёты',price:'12 000 рублей',duration:'10 дней',slot:'2099-01-01T10:00',place:'В чате'};
  await client('offer',3,offer,422);await manager('offer',3,offer);
  await client('confirm',4,{offer:3});
  const fields={customer:'Клиент',vendor:'Студия',terms:'Оплата сразу'};
  const draft=(await manager('contract',5,fields)).deal.files.at(-1);
  await client('sign',6,proof(id,draft,'manager'),422);
  await client('sign',6,proof(id,draft,'client'));
  const v2=(await manager('contract',7,{...fields,terms:'После сдачи'})).deal.files.at(-1);
  assert.equal(v2.version,2);assert.equal(v2.signatures.length,0);
  await manager('sign',8,proof(id,draft,'manager'),422);
  await manager('delegate',8,{file:v2.id});
  const director=call(browser(),'manager');
  const limited=await director('enter',9,{access:key()});
  assert.equal(limited.role,'director');assert.equal(limited.deal.files.length,1);assert.equal(limited.deal.brief,undefined);
  await director('download',9,{doc:v2.id,file:fileId},404);
  await manager('sign',9,proof(id,v2,'manager'),409);
  await director('sign',9,{doc:v2.id,...proof(id,v2,'manager')});
  const signed=await client('sign',10,proof(id,v2,'client'));
  assert.equal(signed.deal.stage,'signed');
  assert.equal(signed.deal.files.at(-1).signatures.length,2);
  assert.ok(sent.every(m=>['sales@rtyujbvb.ru','info@rtyujbvb.ru'].includes(m.to)));
  const n=await c('new',{chatId});assert.equal(n.deal,null);
  assert.equal((await c('account/open',{id:chatId,chatId:n.chatId})).deal.stage,'signed');
  const history=await c('account/history');assert.match(history.items[0].deal,/подписан/);
  assert.equal((await admin('admin/state')).leads[0].leadId,id);
});
test('Отзыв отключает все права и старые ссылки',async t=>{
  const {m,c,browser,lead,chatId,key}=await setup(t);
  const {id}= (await c('leads',lead)).deal;
  const access=key();
  await m('deals',{actor:'manager',action:'enter',access});
  await c('deals',{actor:'client',id,chatId,action:'cancel',version:0});
  await m('deals',{actor:'manager',id,action:'read'},403);
  await browser()('deals',{actor:'manager',action:'enter',access},403);
});
}

if(!process.env.KV_MOCK)test('Резерв, приёмка, комиссия, спор и частичный возврат через API',async t=>{
  const {c,m,admin,lead,chatId,key}=await setup(t);
  const {deal:{id}}=await c('leads',lead);
  const run=(actor,action,version,params={},status=200)=>(actor==='client'?c:m)('deals',{id,actor,chatId,action,version,...params},status);
  const client=(...args)=>run('client',...args), manager=(...args)=>run('manager',...args);
  await manager('enter',0,{access:key()});
  await manager('join',0,{manager:'Анна'});
  const fields={scope:'CRM',result:'Отчёты',price:'12 000 рублей',count:2,duration:'10 дней',slot:'2099-01-01T10:00',place:'В чате'};
  await manager('offer',1,{...fields,price:'от 100'},422);
  await manager('offer',1,fields);
  await c('admin/finance',undefined,401);
  await admin('admin/finance',{action:'tariff',rate:2500},422);
  await admin('admin/finance',{action:'tariff',rate:700});
  const result=await client('confirm',2,{offer:1});
  assert.equal(result.deal.balance.rate,500);
  await manager('reserve',3,{},409);
  await client('reserve',3,{total:1});
  await client('reserve',3,{},409);
  await manager('submitWork',4,{reason:'Готово'});
  await client('reviseWork',5,{reason:'Добавьте данные'});
  await manager('submitWork',6,{reason:'Исправлено'});
  await manager('acceptWork',7,{},409);
  await client('acceptWork',7);
  await client('acceptWork',7,{},409);
  await manager('dispute',8,{reason:'Нужны данные'});
  await manager('submitWork',9,{reason:'Готово'},409);
  await client('refund',9,{},409);
  const resolve={id,action:'resume',reason:'Стороны согласились',version:9};
  await admin('admin/finance',resolve);
  await manager('submitWork',10,{reason:'Готово'});
  await client('dispute',11,{reason:'Не соответствует ТЗ'});
  await client('acceptWork',12,{},409);
  await admin('admin/finance',resolve,409);
  const report=await admin('admin/finance',{...resolve,version:12,action:'refund'});
  assert.deepEqual(report.totals,{commission:30000,held:0,paid:570000,returned:600000});
  assert.equal(report.rows[0].balance.status,'refunded');
  await client('reserve',13,{},409);
});
