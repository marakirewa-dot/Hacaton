// Run locally with node tests/settlement-browser.mjs. No external traffic or payment API.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const {origin,c,m,admin,chatId,lead,key,server}=await setup();
const browser=await chromium.launch();
const errors=[];
try {
  const {deal:{id}}=await c('leads',lead);
  const manager=(action,version,params)=>m('deals',{actor:'manager',id,action,version,...params});
  await manager('enter',0,{access:key()});
  await manager('join',0,{manager:'Анна'});
  const page=async (actor,path,width)=>{
    const p=await browser.newPage({viewport:{width,height:860},locale:'ru-RU'});
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const [name,value]=actor.cookie().split('=');
    await p.context().addCookies([{url:origin,name,value}]);
    await p.goto(origin+path);
    return p;
  };
  const button=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'}).first().click();
  const sales=await page(m,'/manager',1366);
  await button(sales,'Назначить сделку');
  for(const [name,value] of Object.entries({result:'Система настроена',price:'1234,56',count:'1',duration:'10 дней'}))
    await sales.fill('dialog[open] [name='+name+']',value);
  await button(sales,'Предложить клиенту');
  await sales.waitForSelector('dialog[open]',{state:'hidden'});
  const client=await page(c,'/',375);
  await button(client,'Согласовать');
  await button(client.locator('dialog[open]'),'Согласовать');
  const wallet='Расчёты · демо';
  await button(client,wallet);
  assert.ok(await client.locator('dialog[open]').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  await button(client,/Зарезервировать/);
  await button(client,/Зарезервировать/);
  await client.getByText('В работе',{exact:true}).first().waitFor();
  await sales.reload();
  await button(sales,wallet);
  await button(sales,'Сдать этап');
  await sales.fill('dialog[open] textarea','Настроено');
  await button(sales,'Сдать этап');
  await sales.waitForSelector('dialog[open]',{state:'hidden'});
  await client.reload();
  await button(client,wallet);
  await button(client,'Принять этап');
  await button(client,'Принять этап');
  await client.getByText('Выплачено',{exact:true}).first().waitFor();
  const dashboard=await page(admin,'/admin',1366);
  await button(dashboard,/Расчёты и споры/);
  await dashboard.locator('#finance-content').getByText(/61,73/).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('OK: offer, reserve, review, payout, dashboard');
} finally {await browser.close();server.close()}
