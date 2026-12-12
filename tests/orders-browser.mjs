// No external mail or network. Three isolated browser profiles.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const {origin,c,sent,admin,lead,server}=await setup();
const browser=await chromium.launch();
const errors=[];
const button=(p,name)=>p.getByRole('button',{name,exact:true}).first().click();
async function page(path,auth,width=1366){
  const p=await browser.newPage({locale:'ru-RU',viewport:{width,height:840}});
  p.setDefaultTimeout(7500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  if(auth){
    const [name,value]=auth.cookie().split('=');
    await p.context().addCookies([{url:origin,name,value}]);
  }
  await p.goto(origin+path);
  return p;
}
try{
  const a=await page('/admin#partners',admin);
  await a.selectOption('#partner-company',lead.companyId);
  await a.fill('#partner-address','demo@example.invalid');
  a.once('dialog',d=>d.accept());
  await button(a,'Подключить почту');
  await a.getByText(/Почта подключена. Новые ТЗ/).waitFor();
  assert.equal(sent.length,0);
  const p=await page('/',c);
  await p.waitForSelector('#dk-rail .current');
  assert.ok((await p.locator('#dk-rail').boundingBox()).x<(await p.locator('.conversation').boundingBox()).x);
  await p.click('#dk-rail .project-move');
  await button(p,'В корзину');
  await p.waitForSelector('#welcome');
  await button(p,'Корзина');
  await p.click('#dk-rail .project-move');
  await p.waitForSelector('#dk-rail .project-placeholder');
  await button(p,'К заказам');
  await p.click('#dk-rail .project-main');
  await p.waitForSelector('.partner-ready');
  await button(p,'Проверить и отправить ТЗ');
  await p.fill('#handoff textarea','Тестовое ТЗ без личного чата');
  await p.check('#handoff input[type=checkbox]');
  await p.click('#handoff button[type=submit]');
  await p.waitForSelector('.dk-wait');
  const letter=sent[0];assert.equal(letter.to,'demo@example.invalid');
  assert.ok(letter.text.includes('Тестовое ТЗ без личного чата'));
  const m=await page('/manager#access='+letter.text.match(/#access=([\w-]+)/)[1],null,390);
  await m.fill('[name=manager]','Мария');
  await m.fill('[name=text]','Можно уточнить сроки?');
  await button(m,'Принять и ответить');
  await p.waitForSelector('.dk-connected');
  assert.ok(await p.locator('#composer').isHidden());
  assert.ok(await p.locator('.dk-history .bubble').count()>0);
  await p.locator('.dk-composer textarea').fill('Нужны две недели');
  await p.click('.dk-composer button');
  await m.getByText('Нужны две недели',{exact:true}).waitFor();
  await button(m,'Логин и пароль');await button(m,'Создать логин и пароль');
  const fields=m.locator('.access-field input');
  const login=await fields.nth(0).inputValue(),password=await fields.nth(1).inputValue();
  const back=await page('/manager',null,375);
  await back.fill('[name=login]',login);await back.fill('[name=password]',password);
  await button(back,'Войти в заявку');
  await back.getByText('Нужны две недели',{exact:true}).waitFor();
  await button(p,'Новый заказ');await p.click('#confirm-new');
  await p.waitForSelector('#welcome');
  await p.click('.project-item.direct .project-main');
  await p.getByText('Нужны две недели',{exact:true}).waitFor();
  for(const view of [p,m,back])assert.ok(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  console.log('OK: partner setup, trash/restore, private AI, email, handoff, direct chat, generated access, reopening order');
}finally{await browser.close();server.close()}
