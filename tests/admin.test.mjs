import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server.mjs';
import {hashAdminPassword} from '../lib/accounts.mjs';

const password = randomUUID();
const key = randomUUID();
async function open(t, dbPath=':memory:', overrides={}) {
  const server = createApp({env:{ADMIN_PASSWORD:password, COOKIE_SECURE:'true', YANDEX_API_KEY:key,...overrides},
    dbPath, smtp:null, cloudFetch:async () => { throw Error('offline'); }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.listening && new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body, cookie='', method=body ? 'POST':'GET', source=origin) =>
    fetch(origin + path,{method,headers:{cookie,origin:source,'content-type':'application/json'},body:JSON.stringify(body)});
  const login = async () => {
    const r = await call('/api/account/login',{email:'admin',password});
    assert.equal(r.status,200);
    assert.deepEqual(await r.json(),{ok:true,redirect:'/admin'});
    const token = r.headers.get('set-cookie');
    assert.match(token,/HttpOnly; SameSite=Strict; Max-Age=28800; Secure/);
    return token.split(';')[0];
  };
  return {call,login,server};
}

test('Общий вход отделяет доступ администратора от профиля, переписки и регистрации', async t=>{
  const secret=randomUUID();
  const {call}=await open(t,':memory:',{ADMIN_PASSWORD_HASH:await hashAdminPassword(secret)});
  const session=await call('/api/session');
  const visitor=session.headers.get('set-cookie').split(';')[0];
  const before=await session.json();
  const credentials={email:'admin',password:secret,chatId:before.chatId,importChats:true};
  assert.equal((await call('/api/account/register',credentials,visitor)).status,422);
  assert.equal((await call('/api/account/login',credentials,visitor,'POST','https://example.net')).status,403);
  assert.equal((await call('/api/admin/login',{password:secret})).status,401);
  assert.deepEqual(await (await call('/api/admin/session',undefined,visitor)).json(),{authenticated:false});
  const bad=await call('/api/account/login',{...credentials,password},visitor);
  assert.equal(bad.status,401);
  assert.equal(bad.headers.get('set-cookie'),null);
  const r=await call('/api/account/login',credentials,visitor);
  assert.deepEqual(await r.json(),{ok:true,redirect:'/admin'});
  const header=r.headers.get('set-cookie');
  assert.match(header,/^acrkk_admin_sid=[a-f0-9]{64}; Path=\/api\/admin; HttpOnly; SameSite=Strict; Max-Age=28800; Secure$/);
  const token=header.split(';')[0];
  assert.deepEqual(await (await call('/api/admin/session',undefined,token)).json(),{authenticated:true});
  assert.equal((await call('/api/admin/state',undefined,token)).status,200);
  assert.equal((await call('/api/admin/state',undefined,visitor)).status,401);
  const after=await (await call('/api/session',undefined,visitor)).json();
  assert.equal(after.chatId,before.chatId);
  assert.deepEqual(after.account,before.account);
  await call('/api/admin/logout',{},token);
  assert.deepEqual(await (await call('/api/admin/session',undefined,token)).json(),{authenticated:false});
  assert.equal((await call('/api/admin/state',undefined,token)).status,401);
});

test('Для входа в панель и кабинет действует общий лимит попыток', async t=>{
  const {call}=await open(t);
  const r=await call('/api/session');
  const cookie=r.headers.get('set-cookie').split(';')[0];
  for (let i=0;i<10;i++) {
    await call('/api/account/login',{email:i%2 ? 'admin':'user@example.org',password:''},cookie);
  }
  assert.equal((await call('/api/account/login',{email:'admin',password},cookie)).status,429);
});

test('Панель требует авторизацию и скрывает ключи даже после входа', async t => {
  const {call,login} = await open(t);
  for (const url of ['/admin','/ip.admin','/admin/','/admin.js']) assert.equal((await call(url)).status,200);
  assert.equal((await call('/api/admin/state')).status,401);
  assert.equal((await call('/api/admin/login',{password},'', 'POST','https://example.net')).status,403);
  const token = await login();
  const updatedKey = randomUUID();
  const result = await call('/api/admin/config',{yandex:{apiKey:updatedKey,folderId:'test'}},token);
  assert.equal(result.status,200);
  const saved = await call('/api/admin/config',{yandex:{apiKey:''}},token);
  assert.equal((await saved.json()).config.yandex.configured,true);
  for (const data of [await result.text(),await (await call('/api/admin/state',undefined,token)).text(),
    await (await call('/api/session')).text(),await (await call('/api/health')).text()]) {
    for (const secret of [key, updatedKey, password]) assert.equal(data.includes(secret),false);
  }
  await call('/api/admin/logout',{},token);
  assert.equal((await call('/api/admin/state',undefined,token)).status,401);
});

test('Заявка требует согласия, попадает в админку один раз и переживает перезапуск', async t => {
  const folder = mkdtempSync(join(tmpdir(),'navigator-test-'));
  const dbPath = join(folder,'test.sqlite');
  const {call,server} = await open(t,dbPath);
  const s = await call('/api/session'), user = s.headers.get('set-cookie').split(';')[0];
  const r = await call('/api/turn',{revision:0, requestId:randomUUID(), action:'say',
    text:'Мы фитнес-клуб, теряем звонки. Подберите исполнителя.'},user);
  const state = await r.json();
  const contact = {name:'Тест Проверочный',email:'test@example.invalid', phone:'+70000000000',
    companyId:state.matches[0].id,revision:state.revision};
  assert.equal((await call('/api/leads',contact,user)).status,422);
  for (let n=0;n<2;n++) {
    const receipt = await (await call('/api/leads',{...contact,consent:true},user)).json();
    assert.equal(receipt.receipts.length,1);
    assert.equal(JSON.stringify(receipt).includes(contact.email),false);
  }
  await new Promise(resolve => server.close(resolve));
  const next = await open(t,dbPath);
  const token = await next.login();
  const get = async () => (await (await next.call('/api/admin/state',undefined,token)).json()).leads;
  const leads = await get();
  assert.equal(leads.length,1);
  assert.equal(leads[0].contact.email,contact.email);
  assert.equal(leads[0].selectedCompanies[0].name,'Айти Спектр');
  assert.equal((await next.call('/api/admin/lead/'+encodeURIComponent(leads[0].leadId),undefined,token,'DELETE')).status,200);
  assert.equal((await get()).length,0);
  await new Promise(resolve => next.server.close(resolve));
  rmSync(folder,{recursive:true});
});

test('Правки профиля и шапки сразу видны посетителю', async t => {
  const {call,login} = await open(t);
  const token = await login();
  const company = {task:'Согласование договоров',name:'Тест исполнения'};
  assert.equal((await call('/api/admin/company',{...company,website_url:'bad link'},token)).status,422);
  for (const website_url of ['https://ackk-landing.layero.app/#members','https://digitalkuban.ru/members','http://ssbs.ru/']) {
    assert.equal((await call('/api/admin/company',{...company,website_url},token)).status,422);
  }
  assert.equal((await call('/api/admin/company',company,token)).status,200);
  const catalog = await (await call('/api/catalog')).json();
  assert.equal(catalog.companies.at(-1).name,company.name);
  const added=catalog.companies.at(-1);
  assert.equal(added.profileUrl,null);
  const updated={...company,id:added.id,website_url:'https://demo.example.org/services/'};
  assert.equal((await call('/api/admin/company',updated,token)).status,200);
  const edited=await (await call('/api/catalog')).json();
  assert.equal(edited.companies.find(c=>c.id===added.id).profileUrl,updated.website_url);
  await call('/api/admin/config',{site:{brandTitle:'Тест шапки'}},token);
  assert.equal((await (await call('/api/session')).json()).site.brandTitle,'Тест шапки');
});
