// Run with node tests/deal-visual-browser.mjs. Only the ephemeral loopback server is used.
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createApp} from '../server.mjs';

const app=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null});
app.listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const browser=await chromium.launch();
const errors=[];
try {
  const page=await browser.newPage({locale:'ru-RU'});
  page.setDefaultTimeout(4000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const press=name=>page.getByRole('button',{name,exact:true}).click();
  async function checkLayout(){
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page.url());
    assert.ok(await page.locator('.logo-art').first().evaluate(img=>img.naturalWidth>0));
  }
  for(const width of [320,390,768,1024,1366]){
    await page.setViewportSize({width,height:860});
    await page.goto(origin);
    await page.waitForSelector('#notice-open:enabled');
    await checkLayout();
    await page.locator('#nav-catalog').click();
    await page.waitForSelector('.catalog-card');
    await checkLayout();
    await page.getByRole('link',{name:'Схема сделки'}).click();
    await page.waitForSelector('.grid .last');
    await checkLayout();
    assert.match(await page.locator('.bank').evaluate(n=>getComputedStyle(n).backgroundImage),/linear-gradient/);
    for(const [name,outcome] of [['Доработка','Новая сдача'],['Спор и возврат','Возврат'],['Приёмка','Выплата']]){
      await press(name);
      assert.match(await page.locator('b.last').innerText(),new RegExp(outcome));
      await checkLayout();
    }
    await press('Личные кабинеты');
    await page.waitForURL('**/deal#cabinets');
    await page.getByRole('heading',{name:'Кабинет заказчика'}).waitFor();
    await checkLayout();
    if(width===320||width===1366){
      const start=['Подписать и отправить','Подписать и выставить счёт','Внести 50 000 ₽',
        'Показать подтверждение резерва','Сдать работу и подписать акт'];
      for(const name of [...start,'На доработку','Передать исправления','Принять и подписать акт','Подтвердить выплату'])await press(name);
      assert.match(await page.locator('.bank').innerText(),/Выплачено/);
      assert.match(await page.locator('#screen').innerText(),/Протокол и акт · v2/);
      await press('↺ Начать заново');
      for(const name of [...start,'Открыть спор','Отправить пояснения куратору','Подписать соглашение','Согласовать возврат','Подтвердить возврат'])await press(name);
      assert.match(await page.locator('.bank').innerText(),/Возвращено/);
      await checkLayout();
      await page.reload();
      await page.getByRole('heading',{name:'Согласование',exact:true}).waitFor();
      await press('Схема сделки');
      await page.waitForSelector('.grid .last');
      assert.equal(await page.locator('.history').count(),0);
    }
    console.log(width,'OK');
  }
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  app.close();
}
