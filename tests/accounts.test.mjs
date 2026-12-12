import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server.mjs';
import {newInterview} from '../lib/interview.mjs';
import {createAccounts} from '../lib/accounts.mjs';

const credentials=()=>({email:randomUUID()+'@example.com',password:randomUUID()});
async function setup(t,dbPath=':memory:',cloudFetch) {
  const env=cloudFetch ? {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'} : {AI_OFFLINE:'1'};
  const codes=new Map();
  const server=createApp({registrationSender:async(email,code)=>codes.set(email,code),env:{...env,COOKIE_SECURE:'true'},dbPath,cloudFetch,smtp:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.listening && new Promise(done=>server.close(done)));
  const origin='http://127.0.0.1:'+server.address().port;
  function browser(token='') {
    let cookie=token;
    async function call(path,data,status=200,source=origin) {
      const r=await fetch(origin+'/api/'+path,{method:data?'POST':'GET',
        headers:{cookie,origin:source,'content-type':'application/json'},body:JSON.stringify(data)});
      const raw=r.headers.get('set-cookie');
      if (raw) {
        assert.match(raw,/^kv_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
        cookie=raw.split(';')[0];
      }
      const json=await r.json();
      assert.equal(r.status,status,path+' '+(json.error||''));
      return json;
    }
    async function register(data) {
      await call('account/request-code',{email:data.email});
      return call('account/register',{...data,code:codes.get(data.email)});
    }
    return {register,call,token:()=>cookie,say:(text,rev=0)=>call('turn',{action:'say',text,revision:rev,requestId:randomUUID()})};
  }
  return {browser,origin,server};
}

test('Гостевой кабинет, профиль, регистрация и продолжение двух диалогов на другом устройстве',async t=>{
  const {browser}=await setup(t);
  const a=browser(),first=await a.call('session'),guest=a.token(),creds=credentials();
  assert.ok(first.account.guest);
  assert.deepEqual((await a.call('account/history')).items,[]);
  const contact={name:'Иванов Иван Иванович',phone:'+7 (999) 000-00-00'};
  await a.call('account/profile',{name:contact.name,phone:'123'},422);
  await a.call('account/profile',contact);
  const original=await a.say('Теряем заявки из разных каналов');
  const second=await a.call('new',{chatId:first.chatId});
  assert.notEqual(first.chatId,second.chatId);
  await a.call('turn',{chatId:first.chatId,revision:0,action:'say',text:'не сюда',requestId:randomUUID()},409);
  await a.say('Хочу подключить 1С к сайту');
  const registered=await a.register(creds);
  assert.equal(registered.account.phone,contact.phone);
  assert.equal(registered.account.guest,false);
  assert.equal(registered.chatId,second.chatId);
  assert.notEqual(a.token(),guest);
  await browser(guest).call('account/history',undefined,401);
  const b=browser();
  await b.call('session');
  await b.call('account/open',{id:first.chatId},404);
  await b.call('account/register',creds,409);
  await b.call('account/login',{...creds,password:randomUUID()},401);
  const login=await b.call('account/login',{...creds,email:creds.email.toUpperCase()});
  assert.equal(login.account.name,contact.name);
  const history=await b.call('account/history');
  assert.deepEqual(history.items.map(c=>c.id),[second.chatId,first.chatId]);
  const opened=await b.call('account/open',{id:first.chatId});
  assert.deepEqual(opened.messages,original.messages);
  assert.deepEqual(opened.brief,original.brief);
  assert.equal((await b.say('Производство',1)).revision,2);
  assert.equal((await a.call('session')).chatId,second.chatId);
  const old=b.token(),blank=await b.call('account/logout',{});
  assert.ok(blank.account.guest);
  assert.equal(blank.account.phone,'');
  assert.deepEqual(blank.messages,[]);
  await browser(old).call('account/history',undefined,401);
  await b.call('account/open',{id:first.chatId},404);
  assert.equal((await a.call('account/history')).items.length,2);
});

test('Вход переносит чаты по выбору пользователя, запросы с чужого сайта отклоняются',async t=>{
  const {browser}=await setup(t);
  const a=browser(),b=browser(),creds=credentials();
  await a.call('session');
  await a.call('account/register',creds,403,'https://example.net');
  await a.call('account/register',{...creds,password:'123'},422);
  await a.register({...creds,contacts:{name:'Тестовый Пользователь',phone:''}});
  await a.say('Помогите с заявками');
  await b.call('session');
  const guest=await b.say('Ищем подрядчика для сайта');
  await b.call('account/login',creds,409);
  const login=await b.call('account/login',{...creds,importChats:true});
  assert.equal(login.chatId,guest.chatId);
  assert.equal(login.account.name,'Тестовый Пользователь');
  assert.equal((await a.call('account/history')).items.length,2);
  await b.call('account/logout',{});
  const another=await b.say('Ищем CRM для продаж');
  await b.call('account/login',{...creds,importChats:false});
  await b.call('account/open',{id:another.chatId},404);
  await b.call('account/history?offset=-1',undefined,400);
  assert.equal((await b.call('account/history?offset=1')).items.length,1);
});

test('Однократная миграция старой сессии, защита пароля, сроки хранения и перезапуск',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'navigator-account-'));
  const path=join(tmp,'test.sqlite'), legacy=randomUUID(),creds=credentials();
  const db=new DatabaseSync(path);
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, revision INTEGER, state TEXT NOT NULL, touched INTEGER NOT NULL DEFAULT 0)');
  db.prepare('INSERT INTO sessions VALUES(?,1,?,?)').run(legacy,JSON.stringify({...newInterview(),revision:1,
    messages:[{role:'user',text:'Сохранить диалог'}]}),Date.now());
  db.close();
  const {browser,server}=await setup(t,path);
  const a=browser('kv_session='+legacy);
  assert.equal((await a.call('session')).chatId,legacy);
  const b=browser('kv_session='+legacy);
  assert.notEqual((await b.call('session')).chatId,legacy);
  await b.say('Гостевой диалог');
  await a.register(creds);
  await new Promise(done=>server.close(done));
  const inspect=new DatabaseSync(path);
  const account=inspect.prepare('SELECT * FROM accounts WHERE email=?').get(creds.email);
  assert.match(account.verifier,/^[0-9a-f]{128}$/);
  assert.ok(!JSON.stringify(account).includes(creds.password));
  assert.equal(inspect.prepare('SELECT COUNT(*) n FROM browsers WHERE token=?').get(a.token().split('=')[1]).n,0);
  inspect.prepare('UPDATE sessions SET touched=?').run(Date.now()-86400000*8);
  inspect.close();
  const fresh=await setup(t,path);
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  assert.equal((await fresh.browser(a.token()).call('account/history')).items[0].title,'Сохранить диалог');
  assert.equal((await fresh.browser(b.token()).call('session')).revision,0);
});

test('Каталог отдаёт локальные изображения и не ведёт на продажу домена',async t=>{
  const {origin,browser}=await setup(t);
  const {companies}=await browser().call('catalog');
  assert.equal(companies.length,22);
  for (const c of companies) {
    if (c.hasWebsite) assert.match(c.profileUrl,/^https:\/\//);
    else assert.equal(c.profileUrl,null);
    assert.doesNotMatch(JSON.stringify(c),/ssbs\.ru|ackk-landing|digitalkuban\.ru/);
    if (!c.logoUrl) continue;
    assert.match(c.logoUrl,/^\/logos\/[a-z0-9-]+\.(png|svg|ico)$/);
    const r=await fetch(origin+c.logoUrl);
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-type'),/^image\//);
    assert.ok((await r.arrayBuffer()).byteLength>100);
  }
  assert.ok(companies.filter(c=>c.logoUrl).length>=19);
});

test('Контакты и данные входа отделены от запроса к модели и от публичного каталога',async t=>{
  const payloads=[];
  const {browser}=await setup(t,':memory:',async (_,options)=>{
    payloads.push(options.body);
    return Response.json({},{status:503});
  });
  const a=browser(),creds=credentials(),contacts={name:'Пример Тестович',phone:'80000000000'};
  await a.call('session');
  await a.register({...creds,contacts});
  assert.equal(payloads.length,0);
  const answer=await a.say('Здравствуйте, у нас теряются заявки в трёх филиалах');
  assert.ok(payloads.length);
  const exposed=JSON.stringify([payloads,answer.messages,await a.call('catalog'),await a.call('account/history')]);
  for (const secret of Object.values({...creds,...contacts})) assert.equal(exposed.includes(secret),false);
});

test('Число попыток входа с одного адреса ограничено',async t=>{
  const a=(await setup(t)).browser();
  await a.call('session');
  for(let n=0;n<10;n++) await a.call('account/login',{},422);
  await a.call('account/login',credentials(),429);
});

test('Ограничитель хранит 1024 адреса и освобождает место по истечении их окна',async t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, revision INTEGER, state TEXT NOT NULL, touched INTEGER NOT NULL)');
  const accounts=createAccounts(db,{TRUST_PROXY:'1'});
  const attempt = (id,status) => assert.rejects(accounts.authenticate(
    {email:''},{headers:{'x-real-ip':'2001:db8::'+id.toString(16)},socket:{}},null,{},false,false),{status});
  for (let i=0;i<10;i++) await attempt(0,422);
  now=1;
  for (let i=1;i<1024;i++) await attempt(i,422);
  await attempt(1024,429);
  await attempt(0,429);
  await attempt(1,422);

  now=60_000;
  await attempt(1024,422);
  await attempt(1025,429);
  now++;
  await attempt(1025,422);
});

test('Удаление чата проверяет владельца и ревизию, сохраняет остальные диалоги',async t=>{
  const {browser}=await setup(t);
  const a=browser(),b=browser();
  await a.call('session');await b.call('session');
  const first=await a.say('Пропускаем звонки');
  const target={id:first.chatId,revision:first.revision};
  await b.call('account/delete-chat',target,404);
  await a.call('account/delete-chat',{...target,revision:0},409);
  await a.call('new',{});
  const second=await a.say('Теряем заявки');
  const after=await a.call('account/delete-chat',target);
  assert.equal(after.chatId,second.chatId);
  assert.deepEqual(after.brief,second.brief);
  await a.call('account/open',{id:first.chatId},404);
  assert.deepEqual((await a.call('account/history')).items.map(i=>i.id),[second.chatId]);
  const blank=await a.call('account/delete-chat',{id:second.chatId,revision:second.revision});
  assert.notEqual(blank.chatId,second.chatId);
  assert.deepEqual(blank.messages,[]);
  assert.equal((await a.call('account/history')).items.length,0);
  assert.ok((await a.say('Пропускаем звонки')).revision);
});
test('Удаление открытого чата сохраняет авторизацию на втором устройстве',async t=>{
  const {browser}=await setup(t);
  const a=browser(),b=browser(),user=credentials();
  await a.call('session');await a.register(user);
  const first=await a.say('Теряем заявки');
  await b.call('session');
  const other=await b.call('account/login',user);
  assert.equal(other.chatId,first.chatId);
  await a.call('account/delete-chat',{id:first.chatId,revision:first.revision});
  const updated=await b.call('session');
  assert.equal(updated.account.email,user.email);
  assert.notEqual(updated.chatId,first.chatId);
  assert.deepEqual(updated.messages,[]);
});
test('Удаление переписки не удаляет заявку',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'chat-delete-'));
  const path=join(dir,'test.sqlite');
  const {browser}=await setup(t,path);
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const a=browser();await a.call('session');
  const s=await a.say('Пропускаем звонки');
  const db=new DatabaseSync(path);
  try{
    db.prepare("INSERT INTO leads(id,session,revision,company,payload,status,updated) VALUES('sample',?,1,'m3','{}','accepted',?)").run(s.chatId,Date.now());
    await a.call('account/delete-chat',{id:s.chatId,revision:s.revision});
    assert.equal(db.prepare("SELECT status FROM leads WHERE id='sample'").get().status,'accepted');
  }finally{db.close()}
});
