// Run with node tests/route-browser.mjs. Only in-memory sessions and mock mail.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {createApp} from '../server.mjs';

const browser=await chromium.launch();
try {
  for(const [width,demo] of [[1366,true],[375,true],[1024,false]]){
    const env={AI_OFFLINE:'1',DEAL_DEMO:demo?'1':'0',MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex')};
    const app=createApp({env,dbPath:':memory:',smtp:null,mailboxTransport:()=>({send:async()=>({accepted:true,saved:true})})});
    app.listen(0,'127.0.0.1');
    await once(app,'listening');
    const origin='http://127.0.0.1:'+app.address().port;
    const page=await browser.newPage({locale:'ru-RU',viewport:{width,height:900}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const check=async step=>{
      await page.waitForSelector('#steps li:nth-child('+step+')[aria-current="step"]');
      const cards=await page.locator('#steps li').evaluateAll(nodes=>nodes.map(n=>[
        n.getAttribute('aria-current'), getComputedStyle(n).backgroundImage.includes('linear-gradient'),
        !!n.querySelector('.step-no .bi-check-lg')
      ]));
      assert.deepEqual(cards,[1,2,3].map(i=>[i===step?'step':null,i===step,i<step]));
    };
    try {
      await page.goto(origin);
      await page.waitForSelector('#notice-open:enabled');
      await check(1);
      await page.getByText('Пропускаем звонки',{exact:true}).first().click();
      await page.waitForSelector('#choices .choice');
      await check(1);
      await page.getByText('Записывать клиентов',{exact:true}).first().click();
      await check(2);
      if(demo){
        await page.waitForSelector('#results .task-analysis');
        await page.waitForSelector('#results .service-offer .service-price');
        if(process.env.ORDER_SHOTS&&width===1366)await page.screenshot({path:process.env.ORDER_SHOTS+'/recommendations.png',fullPage:true});
      }
      const choose=()=>page.locator('#results .result .primary').first().click();
      const back=()=>page.click('#handoff .handoff > button:first-child');
      await choose();
      await check(3);
      await back();
      await check(2);
      await choose();
      if(demo){
        await page.check('#handoff input[type=checkbox]');
        await page.click('#handoff button[type=submit]');
        await page.waitForSelector('.dk-wait');
        await check(3);
        await page.reload();
        await page.waitForSelector('.dk-wait');
        await check(3);
        await page.getByRole('button',{name:'Отозвать заявку'}).click();
        await page.getByRole('button',{name:'Отозвать',exact:true}).click();
      }else{
        await page.fill('#handoff [name=name]','Тест Клиент');
        await page.fill('#handoff [name=email]','test@example.org');
        await page.fill('#handoff [name=phone]','+79990001122');
        await page.check('#handoff [name=consent]');
        await page.click('#handoff button[type=submit]');
        await page.waitForSelector('#handoff form',{state:'detached'});
        await check(3);
        await back();
      }
      await check(2);
      await page.click('.results-head button');
      await check(1);
      await page.click(demo?(width>1000?'#dk-rail .project-create':'#dk-nav button:last-child'):'#new');
      await page.click('#confirm-new');
      await page.waitForSelector('#welcome:visible');
      await check(1);
      assert.deepEqual(errors,[]);
      console.log(width,'OK');
    } finally {await page.close();app.close()}
  }
} finally {await browser.close()}
