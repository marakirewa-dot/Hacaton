import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {once, EventEmitter} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server.mjs';
import {mailTransport, parseLetter} from '../lib/site-mail.mjs';
import {createAdminMail} from '../lib/admin-mail.mjs';

const env = {ADMIN_PASSWORD:randomUUID(),MAILBOX_KEY:randomBytes(32).toString('hex'),
  MAILBOX_ADDRESS:'info@example.org', YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:randomUUID()};
const credentials = {provider:'regru',password:randomUUID()};
const account = {...credentials,address:env.MAILBOX_ADDRESS};
const sample = {subject:'Доставка заказа', text:'Где мой заказ? +7 900 000 00 01 a@example.org https://example.org/private/secret',
  from:'other@example.org',to:env.MAILBOX_ADDRESS,replyTo:'other@example.org',attachments:0};
const ref = {folder:'inbox',id:'8-55'};
const draft = {to:'client@example.net',subject:'Ваш заказ',text:'Завтра отправим заказ.',requestId:randomUUID()};

async function app(t) {
  const calls = [];
  let letter = sample;
  const mailboxTransport = config => ({
    sendCode:async(to,code)=>{assert.deepEqual(config,account);calls.push({to,code});},
    verify:async () => { if (config.password !== credentials.password) throw Error(config.password); calls.push('verify'); },
    read:async () => letter,
    list:async () => ({total:1,letters:[{id:ref.id,subject:letter.subject}]}),
    send:async () => { calls.push('send'); return {accepted:true,saved:true}; },
  });
  const cloudFetch = async (url,options) => {
    calls.push({url,settings:JSON.parse(options.body),logging:options.headers['x-data-logging-enabled']});
    const result = JSON.stringify({summary:'Уточнить статус доставки',draft:'Какой у вас номер заказа?',to:'ignore@example.org'});
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:result}]}]});
  };
  const server = createApp({env,dbPath:':memory:',smtp:null,mailboxTransport,cloudFetch});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const send = (path,body,cookie='',source=origin) => fetch(origin + path,{method:body ? 'POST':'GET',
    headers:{origin:source,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  const login = await send('/api/account/login',{email:'admin',password:env.ADMIN_PASSWORD});
  const session = login.headers.get('set-cookie').split(';')[0];
  const mail = (action,body={},cookie=session,source) => send('/api/admin/mail/'+action,body,cookie,source);
  return {mail,send,session,calls,setLetter:m=>{letter=m;}};
}

test('Письма доступны только администратору и на том же сайте. Ошибки не выдают пароль', async t => {
  const {mail,send,session,calls} = await app(t);
  for (const action of ['status','connect','verify','list','read','assist','send']) {
    assert.equal((await mail(action,credentials,'')).status,401);
    assert.equal((await mail(action,credentials,session,'https://other.example.com')).status,403);
  }
  assert.equal((await mail('list',ref)).status,409);
  assert.equal((await mail('verify')).status,409);
  assert.equal((await mail('connect',{...credentials,provider:'localhost'})).status,422);
  const failed = await mail('connect',{...credentials,password:'hidden-value'});
  assert.equal(failed.status,502);
  assert.doesNotMatch(await failed.text(),/hidden-value/);
  assert.equal((await mail('connect',credentials)).status,200);
  assert.equal((await (await mail('status')).json()).connected,true);
  assert.equal((await mail('verify')).status,200);
  for (const path of ['/healthz','/api/session','/api/admin/state']) {
    const data = await (await send(path,undefined,session)).text();
    for (const value of [credentials.password,env.MAILBOX_ADDRESS,env.MAILBOX_KEY]) assert.ok(!data.includes(value));
  }
  assert.deepEqual(calls,['verify','verify']);
  await send('/api/admin/logout',{},session);
  assert.equal((await mail('read',ref)).status,401);
});

test('Шифрование настроек переживает перезапуск, новый ключ требует повторного подключения',async t => {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  const create = options => createAdminMail(db,options,()=>({}),null,c=>({
    verify:async ()=>assert.deepEqual(c,account),list:async ()=>{assert.deepEqual(c,account); return {letters:[]};}
  }));
  await create(env)('connect',credentials);
  const row = db.prepare('SELECT payload FROM settings').get();
  assert.ok(!row.payload.includes(credentials.password) && !row.payload.includes(account.address));
  await create(env)('verify',{});
  assert.equal(db.prepare('SELECT payload FROM settings').get().payload,row.payload);
  assert.deepEqual(await create(env)('list',ref),{letters:[]});
  assert.equal((await create({...env,MAILBOX_KEY:randomBytes(32).toString('hex')})('status',{})).connected,false);
  assert.equal((await create({...env,MAILBOX_KEY:''})('status',{})).enabled,false);
});

test('DeepSeek получает только показанную выдержку отдельным запросом. Письмо отправляет только администратор',async t => {
  const {mail,calls,setLetter} = await app(t);
  await mail('connect',credentials);
  await mail('list',ref);
  const {preview,message} = await (await mail('read',ref)).json();
  assert.equal(message.from,sample.from);
  assert.doesNotMatch(JSON.stringify(preview),/example\.org|private|900 000/);
  assert.equal((await mail('assist',ref)).status,409);
  setLetter({...sample,text:'Ваш код подтверждения 123456'});
  assert.equal((await (await mail('read',ref)).json()).preview,null);
  assert.equal((await mail('assist',{...ref,digest:preview.digest})).status,409);
  assert.deepEqual(calls,['verify']);
  setLetter(sample);
  const answer = await (await mail('assist',{...ref,digest:preview.digest})).json();
  assert.deepEqual(answer,{summary:'Уточнить статус доставки',draft:'Какой у вас номер заказа?'});
  assert.equal(calls.length,2);
  assert.equal(calls[1].logging,'false');
  const data = calls[1].settings;
  assert.equal(data.store,false);
  assert.equal(data.tools,undefined);
  assert.match(data.model,/deepseek-v4\.1-flash$/);
  assert.equal(JSON.parse(data.input).text,preview.text);
  assert.doesNotMatch(data.input,/example\.org|private|900 000/);
  assert.equal((await mail('send',draft)).status,200);
  assert.equal((await mail('send',draft)).status,200);
  assert.equal((await mail('send',{...draft,text:'Другой текст'})).status,409);
  assert.equal(calls.filter(c=>c==='send').length,1);
});

test('REG.RU допускает задержку AUTH более 15 секунд. Проверки идут одновременно и не выдают пароль',async () => {
  let smtpStarted = false, incoming, outgoing;
  const mail = mailTransport(account,{
    imap:options=>{
      assert.ok(options.socketTimeout >= 30000);
      return Object.assign(new EventEmitter(),{
        connect:async()=>{ await Promise.resolve(); if (incoming) throw incoming; },
        mailboxOpen:async()=>assert.ok(smtpStarted), close:()=>{},
      });
    },
    smtp:options=>{
      assert.ok(options.socketTimeout >= 30000);
      return {verify:async()=>{smtpStarted=true; if (outgoing) throw outgoing;},close:()=>{}};
    },
  });
  await mail.verify();
  incoming = Object.assign(Error(account.password),{code:'ETIMEOUT'});
  await assert.rejects(mail.verify(),{status:504,message:/IMAP.*вовремя/});
  incoming = null;
  outgoing = Object.assign(Error(account.password),{code:'EAUTH'});
  await assert.rejects(mail.verify(),e=>e.status===502 && /SMTP.*пароль/.test(e.message) && !e.message.includes(account.password));
  outgoing.code='ETIMEDOUT';
  await assert.rejects(mail.verify(),{status:504,message:/SMTP.*вовремя/});
});

test('Повтор отправки допустим после отказа SMTP, но блокируется при потере подтверждения',async t=>{
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  let sends = 0;
  const api=createAdminMail(db,env,()=>({}),null,c=>({
    verify:async()=>{},
    send:mailTransport(c,{smtp:()=>({close:()=>{},sendMail:async()=>{
      sends++;
      throw Object.assign(Error(c.password),sends===1 ? {responseCode:550} : {command:'CONN',code:'ETIMEDOUT'});
    }})}).send,
  }));
  await api('connect',credentials);
  await assert.rejects(api('send',draft),/SMTP.*550/);
  await assert.rejects(api('send',draft),/Нет подтверждения/);
  await assert.rejects(api('send',draft),{status:409});
  assert.equal(sends,2);
});

test('Из MIME извлекается текст без удалённых картинок и данных вложений',async () => {
  const source = Buffer.from(['From: Sender <one@example.com>','Subject: Demo','MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="part"','','--part','Content-Type: text/html; charset=utf-8','',
    '<p>Заявка на сайт</p><img src="https://example.com/track">','--part',
    'Content-Type: text/plain; name="note.txt"','Content-Disposition: attachment; filename="note.txt"','','private note','--part--',''].join('\r\n'));
  const parsed = await parseLetter(source);
  assert.equal(parsed.text.trim(),'Заявка на сайт');
  assert.equal(parsed.from,'one@example.com');
  assert.equal(parsed.attachments,1);
  assert.doesNotMatch(JSON.stringify(parsed),/private note|track/);
  await assert.rejects(parseLetter(Buffer.alloc(2*1024*1024+1)),{status:413});
});

test('IMAP открывает папки только для чтения и проверяет UIDVALIDITY. SMTP сохраняет копию без повторной отправки', async () => {
  const calls = [];
  const adapters = {
    imap:options=>{
      assert.equal(options.host,'mail.hosting.reg.ru');
      assert.equal(options.port,993);
      assert.equal(options.tls.rejectUnauthorized,true);
      return Object.assign(new EventEmitter(),{
        connect:async ()=>{}, close:()=>{}, list:async ()=>[{specialUse:'\\Sent',path:'Письма'}],
        mailboxOpen:async (path,settings)=>{
          assert.equal(settings.readOnly,true);
          return {exists:32,uidValidity:8n};
        },
        fetchAll:async range=>{assert.equal(range,'13:32');return [{uid:55,envelope:{subject:'Запрос'}}];},
        fetchOne:async (uid,query,opts)=>{
          assert.equal(uid,'55');assert.equal(opts.uid,true);assert.ok(query.source.maxLength);
          return {uid:55,source:Buffer.from('Subject: Order\r\n\r\nTest')};
        },
        append:async (path,raw)=>{calls.push({path,raw});throw Error('IMAP interrupted');},
      });
    },
    smtp:options=>{
      assert.equal(options.port,465);
      assert.equal(options.secure,true);
      assert.equal(options.disableFileAccess,true);
      return {sendMail:async m=>{calls.push(m);return {accepted:[draft.to]};},close:()=>{},verify:async()=>true};
    }
  };
  const transport = mailTransport(account,adapters);
  await transport.verify();
  assert.equal((await transport.list('inbox')).letters[0].id,ref.id);
  assert.equal((await transport.read('inbox',ref.id)).text,'Test');
  await assert.rejects(transport.read('inbox','7-55'),{status:404});
  await assert.rejects(transport.read('sent','8-1:*'),{status:404});
  await assert.rejects(transport.send({...draft,to:'a@b.org, x@y.ru'}),{status:422});
  await assert.rejects(transport.send({...draft,subject:'Hi\r\nBcc: other@example.org'}),{status:422});
  await assert.rejects(transport.send({...draft,inReplyTo:'<a>\r\nBcc:<b>'}),{status:422});
  assert.deepEqual(await transport.send(draft),{accepted:true,saved:false});
  assert.equal(calls.length,2);
  assert.equal(calls[1].path,'Письма');
  assert.deepEqual(calls[0].envelope,{from:account.address,to:[draft.to]});
  assert.deepEqual(calls[0].raw,calls[1].raw);
  assert.equal((await parseLetter(calls[1].raw)).text,draft.text);
});

test('Оба формата QR доступны без входа, почтовый интерфейс загружается из своего домена',async t=>{
  const {send} = await app(t);
  for (const [path,type] of [['/qr.png','image/png'],['/qr.svg','image/svg+xml'],['/admin-mail.js','text/javascript']]) {
    const r = await send(path);
    assert.equal(r.status,200);
    assert.ok(r.headers.get('content-type').startsWith(type));
    assert.ok((await r.arrayBuffer()).byteLength>1000);
  }
});

test('Подтверждение регистрации использует подключённый ящик сайта без SMTP очереди заявок',async t=>{
  const {mail,send,calls}=await app(t);
  const guest=await send('/api/session');
  const cookie=guest.headers.get('set-cookie').split(';')[0];
  const email='client@example.org';
  assert.equal((await mail('connect',credentials)).status,200);
  assert.equal((await mail('verify')).status,200);
  const result=await send('/api/account/request-code',{email},cookie);
  assert.equal(result.status,200);
  const delivery=calls.at(-1);
  assert.equal(delivery.to,email);
  assert.match(delivery.code,/^\d{6}$/);
  assert.deepEqual(await result.json(),{sent:true,retryAfter:60});
  const registered=await send('/api/account/register',{email,code:delivery.code,password:randomUUID()},cookie);
  assert.equal(registered.status,200);
  assert.equal((await registered.json()).account.email,email);
});
