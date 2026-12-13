// Local browser integration. No network outside the test app, private keys or actual mail.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createApp} from '../server.mjs';
import {MailError} from '../lib/site-mail.mjs';

let attempts=0;
const env={AI_OFFLINE:'1',ADMIN_PASSWORD:randomUUID(),MAILBOX_ADDRESS:'test@example.org',
  MAILBOX_KEY:randomBytes(32).toString('hex')};
const app=createApp({env,dbPath:':memory:',smtp:null,mailboxTransport:()=>({
  async verify(){
    if(++attempts===2)throw Object.assign(new MailError(502,'Ошибка SMTP'),{checks:{imap:true,smtp:false}});
  },
  async list(){return {total:0,letters:[]}}
})});
app.listen(0,'127.0.0.1');
await once(app,'listening');
const root='http://127.0.0.1:'+app.address().port;
const browser=await chromium.launch();
try{
  const ctx=await browser.newContext({locale:'ru-RU',viewport:{width:1366,height:900}});
  ctx.setDefaultTimeout(6000);
  const errors=[];
  ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===root?r.continue():r.abort());
  const chat=await ctx.newPage();
  await chat.goto(root);
  await chat.waitForSelector('#account-trigger:enabled');
  assert.equal(await chat.isVisible('#nav-sign'),false);
  await chat.click('#account-trigger');
  await chat.waitForSelector('.sign-link:visible');
  await chat.keyboard.press('Escape');
  await chat.getByText('Пропускаем звонки',{exact:true}).first().click();
  await chat.waitForSelector('#nav-sign:visible');
  await chat.getByText('Записывать клиентов',{exact:true}).first().click();
  for(const answer of ['В программе записи','Пока не знаю','Пока без суммы и даты'])await chat.locator('#choices').getByText(answer,{exact:true}).click();
  await chat.waitForSelector('#sign-brief:visible');
  const opened=ctx.waitForEvent('page');
  await chat.click('#sign-brief');
  const sign=await opened;
  await sign.waitForSelector('#brief-download:visible');
  assert.equal(sign.url(),root+'/sign');
  assert.equal(await sign.innerText('#action'),'Подписать бриф');
  const snapshot=await sign.textContent('#preview-content');
  assert.match(snapshot,/звон|запис/i);
  const file=sign.waitForEvent('download');
  await sign.click('#brief-download');
  const download=await file;
  assert.equal(download.suggestedFilename(),'Бриф.txt');
  const bytes=await (await import('node:fs/promises')).readFile(await download.path());
  assert.equal(bytes.toString(),snapshot);
  const digest=createHash('sha256').update(bytes).digest('hex');
  await sign.getByText('Контрольная сумма SHA-256').click();
  assert.equal((await sign.innerText('#digest')).replaceAll(' ','').toLowerCase(),digest);
  await sign.click('#verify-mode');
  await sign.waitForSelector('#pick-signature:visible');
  await sign.click('#sign-mode');
  assert.equal(await sign.innerText('#action'),'Подписать бриф');
  await sign.click('#remove');
  assert.equal(await sign.innerText('#action'),'Подписать документ');
  await sign.setInputFiles('#document-file',{name:'example.txt',mimeType:'text/plain',buffer:Buffer.from('Пример')});
  await sign.waitForSelector('#document-info:visible');
  assert.equal(await sign.textContent('#document-name'),'example.txt');
  console.log('OK: brief, tab transfer, preview, download, SHA-256, modes, file upload');

  const admin=await ctx.newPage();
  const post=async(path,data)=>ctx.request.post(root+'/api/'+path,{headers:{origin:root},data});
  assert.equal((await post('account/login',{email:'admin',password:env.ADMIN_PASSWORD})).status(),200);
  assert.equal((await post('admin/mail/connect',{password:'test',provider:'regru'})).status(),200);
  await admin.goto(root+'/admin');
  await admin.click('[data-tab=mail]');
  await admin.click('#mail-verify');
  await admin.waitForSelector('#mail-smtp.fail');
  assert.match(await admin.innerText('#mail-imap'),/доступ есть/);
  await admin.click('#mail-verify');
  await admin.waitForSelector('#mail-smtp.pass');
  assert.match(await admin.innerText('#mail-checked'),/Последняя проверка/);
  assert.equal(attempts,3);
  assert.deepEqual(errors,[]);
  console.log('OK: IMAP/SMTP failure, retry, success');
} finally {await browser.close();app.close()}
