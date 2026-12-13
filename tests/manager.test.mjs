import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify,createPublicKey,randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {setupManager,approved,crm} from './manager-fixture.mjs';
import {managerProfile,managerAnswer,localPlan} from '../lib/manager-agent.mjs';
import {suggestSlot,requestedSlot} from '../lib/manager-workflow.mjs';
import {elementText} from '../lib/element.mjs';
import {members} from '../lib/matching.mjs';
import {digest} from '../lib/deal-files.mjs';

const internal='sales@rtyujbvb.ru';
const address='partner@example.invalid';
const mail={address,company:'m11',confirm:true};
const fakeConfig={YANDEX_FOLDER_ID:'testfolder',YANDEX_API_KEY:'fake'};
const response=payload=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(payload)}]}]});
const valid={service:'m11-support',fit:'supported',next:'clarify',reply:'Какие вопросы магазин передаёт оператору?',scope:'Пилот по базе правил.',result:'Ответ подтверждён пунктом правил.'};
const signFor=(id,file,as='client')=>{
  const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const bytes=Buffer.from(JSON.stringify(['KV-DEMO-1',id,file.id,file.sha,as]));
  return {file:file.id,method:'demo',key:publicKey.export({type:'spki',format:'der'}).toString('base64'),
    signature:sign('sha256',bytes,{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')};
};
function controls(api,id,chatId){
  return (action,version,body={},status=200)=>api(action==='sign'?'deals/upload':'deals',
    {actor:'client',id,chatId,action,version,...body},status);
}
test('Публичный выбор «Пятого Элемента» остаётся внутри проекта. Отдельный адрес и повторный запрос не обходят маршрут',async t=>{
  const code=randomBytes(20).toString('hex');
  const {admin,c,request,settled,sent}=await setupManager(t,{testPartner:{address,name:'Тестовая компания',digest:digest(code)}});
  await admin('admin/partners',{...mail,company:'m15'},409);
  await admin('admin/partners',mail);
  const {state,lead}=await request();
  assert.equal(lead.companyId,'m11');assert.equal(state.aiManager,true);
  assert.ok(state.matches.every(m=>!m.partnerVersion&&!m.email));assert.ok(!JSON.stringify(state).includes(address));
  await c('turn',{action:'consult',text:code,chatId:lead.chatId,revision:lead.revision,requestId:randomUUID()},409);
  await c('leads',{...lead,partnerVersion:'stale',partnerConsent:true},409);
  await c('leads',{...lead,consent:false},422);
  await c('leads',{...lead,companyId:'m3'},409);
  assert.equal(sent.length,0);
  const {deal}=await c('leads',{...lead,address,to:address,email:address,actor:'manager',authorized:true});
  assert.equal(deal.autoManaged,true);assert.equal(deal.partner,false);
  const ready=await settled();
  assert.equal(ready.stage,'chat');assert.equal(ready.replyMode,'local');
  assert.match(ready.serviceTitle,/поддержк/);assert.match(ready.events.at(-1).text,/Пятый Элемент/);
  assert.equal((await c('leads',lead)).deal.id,deal.id);
  assert.equal(sent.length,1);assert.equal(sent[0].to,internal);
  assert.ok(sent[0].text.includes(lead.brief));assert.ok(!sent[0].text.includes(address));
  await c('turn',{action:'consult',text:'Скрытый вопрос',chatId:lead.chatId,revision:lead.revision,requestId:randomUUID()},409);
  await controls(c,deal.id,lead.chatId)('resend',ready.events.length,{},409);
});
test('Администратор готовит отдельное приглашение только сохранённому представителю. Ключ открывает один чат без истории',async t=>{
  const {admin,c,m,access,browser,sent}=await setupManager(t);
  await admin('admin/partners',mail);
  await admin('admin/element',{address:'nobody@example.invalid'},409);
  const {chatId}=await admin('admin/element',{});
  const s=await admin('session');
  assert.equal(s.elementDraft.text,elementText);assert.ok(elementText.length<=3000);
  const lead={companyId:'m11',name:'Демо',brief:elementText,consent:true,chatId,revision:s.revision,elementTicket:s.elementDraft.ticket,partnerConsent:true};
  await c('admin/element/send',lead,401);
  await admin('leads',lead,409);
  await admin('admin/element/send',lead);
  const {deal}=await admin('session');
  assert.equal(deal.partner,true);assert.ok(!deal.autoManaged);assert.equal(deal.stage,'waiting');
  assert.equal(sent.length,1);assert.equal(sent[0].to,address);
  const report=await admin('admin/state');
  assert.equal(report.elementInvite.id,deal.id);assert.equal(report.elementInvite.opened,false);
  assert.equal(report.elementInvite.chat,chatId);assert.ok(!JSON.stringify(report).includes(access()));
  await admin('admin/element',{},409);
  await controls(admin,deal.id,chatId)('resend',0,{},409);
  const result=await m('deals',{actor:'manager',action:'enter',access:access()});
  assert.equal(result.items.length,1);assert.equal(result.deal.brief,elementText);
  assert.ok(!JSON.stringify(result).includes(address));assert.ok(!result.deal.messages);
  assert.equal((await admin('admin/state')).elementInvite.opened,true);
  await browser()('deals',{actor:'manager',action:'enter',access:access()},403);
  await m('deals',{actor:'manager',action:'join',version:0,id:deal.id,manager:'Олег',text:'Уточните правила возврата.'});
  await controls(admin,deal.id,chatId)('message',1,{text:'Нужен раздел об обмене.'});
  assert.equal((await m('deals',{actor:'manager',id:deal.id,action:'read'})).deal.events.length,2);
  assert.equal(sent.length,1);
});
test('На другом устройстве команде доступен только собственный пилот, без истории и ключей',async t=>{
  const {request,c,m,admin,browser,env,sent,access}=await setupManager(t);
  const team=browser();
  await team('account/login',{email:'admin',password:env.ADMIN_PASSWORD});
  await admin('admin/partners',mail);
  const {lead}=await request();
  const {deal:privateLead}=await c('leads',lead);
  const act=(body,status=200,who=team)=>who('admin/element/chat',{actor:'client',action:'read',...body},status);
  await act({id:privateLead.id},403);
  const {chatId}=await admin('admin/element',{});
  const s=await admin('session');
  await admin('admin/element/send',{chatId,revision:s.revision,elementTicket:s.elementDraft.ticket,
    companyId:'m11',brief:elementText,name:'Проверка',consent:true,partnerConsent:true});
  const {elementInvite:info}=await team('admin/state');
  assert.equal(info.chat,undefined);assert.equal(info.projectPilot,true);
  const id=info.id;
  await act({id},401,browser());await act({id},401,c);
  await act({id:privateLead.id},403);
  await act({id,actor:'manager'},403);
  for(const action of ['resend','sign','join','takeover','cancel','credentials'])await act({id,action,version:0},403);
  await act({id,action:'message',version:0,text:'Проверка'},409);
  const {deal}=await act({id});
  assert.equal(deal.brief,elementText);
  assert.ok(!deal.chat&&!deal.messages&&!JSON.stringify(deal).includes(access()));
  await act({id,action:'download',file:privateLead.files[0].id},404);
  const bytes=await act({id,action:'download',file:deal.files[0].id});
  assert.equal(bytes.toString(),elementText);
  await m('deals',{actor:'manager',action:'enter',access:access()});
  await m('deals',{actor:'manager',action:'join',version:0,id,manager:'Мария',text:'Какие документы есть?'});
  const after=await act({id});
  assert.equal(after.deal.events[0].text,'Какие документы есть?');
  await act({id,action:'message',version:1,text:'Правила доставки и тарифы.'});
  assert.equal((await m('deals',{actor:'manager',id,action:'read'})).deal.events.at(-1).text,'Правила доставки и тарифы.');
  await act({id,action:'message',version:1,text:'Повтор'},409);
  await admin('admin/partners',{...mail,address:'other@example.invalid'});
  await admin('admin/element',{},409);
  assert.equal((await team('admin/state')).elementInvite.id,id);
  assert.equal(sent.length,2);
});
test('Полный путь до двух разных подписей, правки встречи, согласие и изоляция документов',async t=>{
  const {request,c,m,access,settled,sent,browser}=await setupManager(t);
  const {lead}=await request(crm);assert.equal(lead.companyId,'m15');
  const {deal:{id}}=await c('leads',lead);
  const doIt=controls(c,id,lead.chatId);
  let d=await settled();
  const version=()=>d.events.length;
  await doIt('message',version(),{text:'Из Telegram и с сайта. Нужна одна карточка, повтор привязать к ней.'});
  d=await settled();assert.equal(d.stage,'offer');
  const old=version()-1;
  await doIt('proposal',version(),{slot:'2001-01-01T10:00'},422);
  await doIt('proposal',version(),{slot:'2025-02-31T12:00'},422);
  await doIt('proposal',version(),{amount:'-1'},422);
  await doIt('proposal',version(),{days:'0'},422);
  const slot=suggestSlot(Date.now()+86400000);
  d=(await doIt('proposal',version(),{slot,amount:'18000',days:'8',changes:'Проверить повторное обращение.'})).deal;
  assert.equal(d.events.at(-1).offer.slot,slot);
  await doIt('confirm',version(),{offer:old},409);
  await doIt('takeover',version(),{manager:'Подмена'},409);
  await doIt('sign',version(),signFor(id,d.files[0]),409);
  const confirm={offer:version()-1};
  const prior=version();
  d=(await doIt('confirm',prior,confirm)).deal;
  assert.equal(d.stage,'signing');
  await doIt('confirm',prior,confirm,409);
  await doIt('reserve',version(),{},409);
  assert.equal(d.files.length,2);
  const doc=d.files.at(-1);
  assert.equal(doc.kind,'contract');assert.equal(doc.signatures.length,1);assert.equal(doc.signatures[0].by,'manager');
  const bytes=await doIt('download',0,{file:doc.id});
  assert.equal(digest(bytes),doc.sha);
  assert.ok(bytes.toString().includes(lead.brief));assert.match(bytes.toString(),/Проверить повторное обращение/);
  assert.match(bytes.toString(),/18\s000/);assert.ok(bytes.toString().includes(slot.replace('T',' ')));
  await controls(browser(),id,lead.chatId)('download',0,{file:doc.id},409);
  await m('deals',{actor:'manager',action:'enter',access:access()});
  await m('deals',{actor:'manager',id,action:'message',version:version(),text:'Перехват'},409);
  await doIt('sign',version(),signFor(id,doc,'manager'),422);
  await doIt('sign',version(),{...signFor(id,doc),method:'cades'},409);
  await doIt('sign',version(),signFor(id,{...doc,sha:digest('edited')}),422);
  d=(await doIt('sign',version(),signFor(id,doc))).deal;
  assert.equal(d.stage,'signed');
  const signatures=d.files.at(-1).signatures;
  assert.equal(new Set(signatures.map(s=>s.signer)).size,2);
  for(const s of signatures){
    const raw=await doIt('download',0,{file:s.id});
    assert.equal(digest(raw),s.sha);
    const proof=JSON.parse(raw);
    assert.deepEqual(JSON.parse(proof.statement),['KV-DEMO-1',id,doc.id,doc.sha,s.by]);
    const key=createPublicKey({key:Buffer.from(proof.key,'base64'),type:'spki',format:'der'});
    assert.ok(verify('sha256',Buffer.from(proof.statement),{key,dsaEncoding:'ieee-p1363'},Buffer.from(proof.signature,'base64')));
  }
  assert.equal((await c('session')).deal.stage,'signed');
  await doIt('sign',version(),signFor(id,doc),409);
  assert.equal(sent.length,1);assert.equal(sent[0].to,internal);
});
test('Отзыв отключает ссылку. Другая заявка, вложения и файлы недоступны после смены адресата',async t=>{
  const {c,m,request,settled,access,sent}=await setupManager(t);
  const {lead}=await request(crm);await c('leads',lead);
  const d=await settled();
  const code=access();await m('deals',{actor:'manager',action:'enter',access:code});
  const ask=controls(c,d.id,lead.chatId);
  const cancelled=await ask('cancel',d.events.length);
  assert.ok(cancelled.deal.closed);
  await m('deals',{actor:'manager',id:d.id,action:'read'},403);
  await m('deals',{actor:'manager',action:'enter',access:code},403);
  const newer=await c('turn',{action:'consult',chatId:lead.chatId,revision:lead.revision,requestId:randomUUID(),text:'Выбираю Пятый Элемент'});
  assert.ok(newer.matches.some(m=>m.id==='m11'));
  const next=await c('leads',{...lead,companyId:'m11',revision:newer.revision,brief:approved});
  assert.notEqual(next.deal.id,d.id);
  await ask('download',0,{file:d.files[0].id},409);
  await controls(c,next.deal.id,lead.chatId)('download',0,{file:d.files[0].id},404);
  assert.deepEqual(sent.map(s=>s.to),[internal,internal]);
});
test('С облаком обсуждается только согласованный текст и профиль. Взятие диалога прерывает запоздалый ответ',async t=>{
  let finish,start;
  const begun=new Promise(r=>start=r);
  let calls=0;
  const cloudFetch=async(url,params)=>{
    calls++;start(JSON.parse(params.body));
    return new Promise(r=>{finish=()=>r(response(valid))});
  };
  const {c,m,request,access,sent}=await setupManager(t,{env:fakeConfig,cloudFetch});
  const {lead}=await request(approved+' Личный черновик заказа.');
  const {deal:d}=await c('leads',{...lead,brief:approved+' phone@example.invalid +7(999)444-33-22 https://example.invalid/secret',name:'Только Для Клиента'});
  const payload=await begun;
  await controls(c,d.id,lead.chatId)('proposal',d.events.length,{},409);
  assert.equal(payload.store,false);assert.ok(!payload.tools);
  assert.match(payload.model,/aliceai-llm/);
  assert.doesNotMatch(payload.input,/Личный черновик|Только Для Клиента|phone@|example\.invalid|444-33|ConvertMe|access=/);
  assert.match(payload.input,/Пятый Элемент/);
  await m('deals',{actor:'manager',action:'enter',access:access()});
  const msg={actor:'manager',id:d.id,version:d.events.length,manager:'Михаил',action:'takeover',text:'Продолжим лично.'};
  const {deal:handed}=await m('deals',msg);
  assert.equal(handed.autoManaged,false);
  finish();await delay(60);
  await controls(c,d.id,lead.chatId)('message',handed.events.length,{text:'Дополнительный вопрос'});
  await delay(25);
  const after=(await c('session')).deal;
  assert.equal(after.events.length,3);assert.equal(after.manager,'Михаил');
  assert.equal(calls,1);assert.equal(sent.length,1);
});
test('Восстановление после перезапуска, недоступных SMTP и облака сохраняет возможность закончить сделку',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'svyazka-agent-'));
  const dbPath=join(dir,'desk.sqlite');
  let ready;const started=new Promise(resolve=>ready=resolve);
  const first=await setupManager(t,{dbPath,omitMail:true,env:fakeConfig,cloudFetch:async()=>{ready();return new Promise(()=>{})}});
  const {lead}=await first.request();await first.c('leads',lead);
  await started;
  first.server.close();await once(first.server,'close');
  const next=await setupManager(t,{dbPath,omitMail:true,env:fakeConfig,cloudFetch:async()=>new Response('',{status:503})});
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for(const [k,v] of first.c.cookies)next.c.cookies.set(k,v);
  const d=await next.settled();
  assert.equal(d.replyMode,'local');assert.equal(d.delivery,'rejected');assert.equal(d.events.length,2);
  const doIt=controls(next.c,d.id,lead.chatId);
  const {deal:offer}=await doIt('proposal',d.events.length);
  assert.equal(offer.stage,'offer');
  assert.equal((await doIt('confirm',offer.events.length,{offer:offer.events.length-1})).deal.stage,'signing');
});
test('Чужие услуги и опасные ответы модели отбрасываются, все профили имеют локальный план',async()=>{
  for(const c of members){
    const profile=managerProfile(c.id,c.task);
    const plan=localPlan(profile,c.task);
    assert.equal(profile.name,c.name);assert.ok(profile.title&&plan.scope&&plan.result);
    assert.ok(profile.services.every(s=>s.id.startsWith(c.id+'-')));
    if(!profile.services.length)assert.notEqual(plan.fit,'supported');
  }
  const profile=managerProfile('m11',approved);
  const run=p=>managerAnswer({profile,row:{brief:approved,events:[],stage:'chat'},settings:{key:'x',folder:'y',model:'test'},fetcher:async()=>response(p)});
  assert.equal((await run(valid)).source,'yandex');
  for(const bad of [{service:'m3-voice'},{reply:'Оплатите 50 000 ₽'},{reply:'Пришлите пароль'}, {scope:'Обещаем 5000 сеансов.'},{next:'sign'}])
    assert.equal((await run({...valid,...bad})).source,'local');
  assert.equal(managerProfile('m15','Нужен монтаж щита вентиляции и автоматика освещения').fit,'outside');
});
test('Выбор из каталога идёт через весь опрос, ТЗ и проектную почту для каждой компании',async t=>{
  for(let i=0;i<members.length;i+=11){
    const {admin,browser,sent}=await setupManager(t);
    await admin('admin/partners',mail);
    for(const member of members.slice(i,i+11)){
      const c=browser();let s=await c('session');
      const advance=async(action,text='',extra={})=>{
        s=await c('turn',{action,text,dialogue:'guided',requestId:randomUUID(),revision:s.revision,chatId:s.chatId,...extra});
        assert.equal(s.preferredCompany,member.id);
      };
      await advance('company','',{companyId:member.id});
      assert.equal(s.brief.problem||'','');
      for(const text of ['У нас фитнес-центр. Пока администратор занят, клиенты не могут дозвониться и записаться.',
        'Записывать клиентов','В программе записи','Пока не знаю','Пока без суммы и даты','Да, подберите исполнителя']){
        await advance('say',text);
      }
      assert.equal(s.stage,'results');assert.deepEqual(s.matches.map(m=>m.id),[member.id]);
      assert.ok(s.specification.text.length>80&&!s.specification.text.includes('Выбираю компанию'));
      const {deal}=await c('leads',{consent:true,chatId:s.chatId,revision:s.revision,companyId:member.id,
        brief:s.specification.text,name:'Проверка каталога'});
      assert.equal(deal.name,member.name);assert.equal(deal.autoManaged,true);assert.equal(deal.partner,false);
      assert.equal(sent.at(-1)?.to,internal);
    }
    assert.equal(sent.length,members.slice(i,i+11).length);
  }
});
test('Встреча только в будущем, рабочие часы в Москве',()=>{
  assert.equal(suggestSlot(Date.parse('2026-12-11T17:09:00+03:00')),'2026-12-14T10:00');
  assert.equal(suggestSlot(Date.parse('2026-12-14T12:08:00+03:00')),'2026-12-14T13:30');
  const now=Date.parse('2026-12-13T23:59:00+03:00');
  const parse=text=>requestedSlot(text,undefined,now);
  assert.equal(parse('Перенесём встречу на 18 декабря в 12:30?'),'2026-12-18T12:30');
  assert.equal(parse('Давайте завтра в 9:15'),'2026-12-14T09:15');
  assert.equal(parse('Мне удобно 01.01 в 15:45'),'2027-01-01T15:45');
  for(const text of ['Встреча 31.02.2027 в 10:00','Давайте сегодня в 13:15','Завтра в 15:00 или 16:00','Встреча в пятницу в 17:00','Мне удобно 15:00 UTC'])
    assert.equal(parse(text),null);
  assert.equal(parse('Фитнес-центр работает с 10:00'),undefined);
});
test('Уточнения остаются в карточке. Новое время по сообщению не подтверждается без клиента',async t=>{
  const {request,c,settled,sent}=await setupManager(t);
  const {lead}=await request(crm);const {deal}=await c('leads',lead);
  const doIt=controls(c,deal.id,lead.chatId);
  let d=await settled();
  const say=async text=>{await doIt('message',d.events.length,{text});d=await settled()};
  await say('Из Telegram и с сайта. Повтор привязать к карточке.');
  const prior=d.events.length-1;
  assert.match(d.events.at(-1).offer.changes,/Telegram/);
  await say('Добавьте в критерии проверку назначенного ответственного.');
  const offer=d.events.at(-1).offer;
  assert.match(offer.changes,/Telegram/);assert.match(offer.changes,/ответственного/);
  assert.equal(offer.scope,d.events[prior].offer.scope);
  assert.equal(offer.result,d.events[prior].offer.result);
  await say('Перенесём встречу на завтра в 15:30');
  assert.equal(d.stage,'offer');
  assert.equal(d.events.at(-1).offer.changes,offer.changes);
  assert.match(d.events.at(-1).offer.slot,/T15:30$/);
  await doIt('confirm',d.events.length,{offer:prior},409);
  const when=d.events.at(-1).offer.when;
  await say('Добавьте монтаж щита вентиляции и автоматику освещения');
  assert.equal(d.events.at(-1).type,'message');
  assert.equal(d.events.findLast(e=>e.offer)?.offer.when,when);
  assert.equal(sent.length,1);
});
test('Дополнительное требование дополняет согласуемый сценарий. Неподтверждённое не попадает в предложение',async()=>{
  const profile=managerProfile('m11',approved);
  const row={brief:approved,stage:'offer',events:[
    {type:'offer',role:'manager',offer:{scope:'Ответы по инструкциям.',result:'Источник можно открыть.',changes:'',price:'900 ₽'}},
    {type:'message',role:'client',text:'Добавьте в проверку устаревшие инструкции. Нужна только действующая версия.'}
  ]};
  const run=p=>managerAnswer({profile,row,settings:{key:'x',folder:'y',model:'test'},fetcher:async(url,params)=>{
    const data=JSON.parse(JSON.parse(params.body).input);
    assert.equal(data.proposed.scope,row.events[0].offer.scope);
    assert.equal(data.proposed.price,undefined);
    assert.equal(data.current,row.events[1].text);
    return response({...valid,...p});
  }});
  const addition=await run({next:'offer',reply:'Сверим срок действия документа.'});
  assert.equal(addition.scope,row.events[0].offer.scope);
  assert.match(addition.clarification,/устаревшие инструкции/);
  assert.doesNotMatch(addition.clarification,/Добавьте/);
  row.events[1].text='Добавьте монтаж вентиляции.';
  const outside=await run({service:'profile',fit:'outside',reply:'В карточке нет такой услуги.'});
  assert.equal(outside.next,'answer');assert.equal(outside.clarification,undefined);
});

test('Заявка с сайта в CRM и разработка самого сайта различаются',async()=>{
  const {managerProfile}=await import('../lib/manager-agent.mjs');
  const brief='С сайта поступают заявки. В Битрикс24 нужны карточка сделки и ответственный.';
  assert.deepEqual(managerProfile('m15',brief).services.map(s=>s.id),['m15-crm']);
  assert.ok(managerProfile('m15','Разработать сайт. '+brief).services.some(s=>s.id==='m15-web'));
});
