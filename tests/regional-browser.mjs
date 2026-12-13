// Real browser, temporary DB, simulated mail and offline interview. Never
// submit an application. Screenshots are optional and contain test data only.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,firefox} from 'playwright-core';
import {setupManager} from './manager-fixture.mjs';

const shots=process.env.REGIONAL_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
for(const [engine,width,height]of [[chromium,1366,820],[webkit,390,844],[firefox,360,760]]){
  const {origin,server,sent}=await setupManager();
  let browser,page;
  const capture=async name=>{
    if(shots&&page)await page.screenshot({path:shots+'/'+name+'-'+width+'.png',animations:'disabled'});
  };
  try{
    browser=await engine.launch();
    page=await browser.newPage({locale:'ru-RU',viewport:{width,height}});
    page.setDefaultTimeout(9000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const fits=async label=>{
      const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert.ok(extra<=1,label+' overflow '+extra+' at '+width);
    };
    const step=async click=>{
      const response=page.waitForResponse(r=>r.url()===origin+'/api/turn');
      await click();
      const r=await response;
      assert.equal(r.status(),200);
      const data=await r.json();
      await page.waitForSelector('#message:enabled');
      assert.deepEqual(data.receipts,[]);
      await fits('turn');
      return data;
    };
    const say=async q=>{
      await page.locator('#message').fill(q);
      return step(()=>page.locator('#send').click());
    };
    const choose=text=>step(()=>page.locator('#choices').getByText(text,{exact:true}).click());
    await page.goto(origin+'/#chat');
    await page.waitForSelector('#message:enabled');
    await say('Нужно оборудовать сенсорную комнату');
    await say('Собрать ТЗ');
    const unresolved=await choose('Да, подберите исполнителя');
    assert.equal(unresolved.matches.length,0);
    const panel=page.locator('#results .service-search');
    await panel.locator('input').fill('косметический ремонт');
    const option=panel.locator('.service-option').filter({hasText:'Капитальный и косметический ремонт'});
    await option.waitFor();
    await option.scrollIntoViewIfNeeded();
    await fits('direction');
    await capture('direction');
    const chosen=await step(()=>option.click());
    assert.equal(chosen.matches[0]?.matchService,'gost-renovation');
    assert.equal(chosen.specification.copy,unresolved.specification.copy);
    assert.ok(chosen.directionSearch.current);
    await page.locator(width>1000?'#dk-rail .project-create':'#dk-nav button:last-child').click();
    const start=page.waitForResponse(r=>r.url().startsWith(origin+'/api/new'));
    await page.locator('#confirm-new').click();
    await start;
    await page.waitForSelector('#message:enabled');
    await say('Склад');
    await page.locator('#choices').getByText('Построить склад',{exact:true}).waitFor();
    await capture('warehouse');
    const draft=await choose('Построить склад');
    assert.match(draft.specification.copy,/строить склад/iu);
    assert.doesNotMatch(draft.specification.copy,/тестовых данных|пробную реализацию|внедрить CRM/iu);
    const result=await choose('Да, подберите исполнителя');
    assert.equal(result.matches[0]?.matchService,'pks-build');
    const first=page.locator('.result').first();
    await first.waitFor();
    const cardText=await first.innerText();
    assert.match(cardText,/Промкапстрой/iu);
    assert.doesNotMatch(cardText,/0 из 0|0%|нет подтверждённого совпадения/iu);
    await first.evaluate(n=>n.scrollIntoView({block:'start'}));
    await capture('warehouse-results');
    await first.locator('.company-origin summary').click();
    assert.match(await first.innerText(),/ОКВЭД 41\.20\.9/);
    await fits('evidence');
    await capture('warehouse-evidence');
    const different=await say('Эта компания не подходит, покажите другую');
    assert.ok(different.matches.length>0&&different.matches.every(c=>c.id!==result.matches[0].id));
    await page.reload();
    await first.waitFor();
    assert.doesNotMatch(await first.innerText(),/Промкапстрой/iu);
    await page.locator('#nav-catalog').click();
    const cards=page.locator('.catalog-card');
    const size=count=>page.waitForFunction(count=>document.querySelectorAll('.catalog-card').length===count,count);
    await size(30);
    await fits('catalog');
    await page.locator('#catalog-next').click();
    await size(60);
    assert.equal((await cards.locator('h3').allTextContents()).length,60);
    await page.selectOption('#catalog-scope','association');
    await size(22);
    await page.selectOption('#catalog-scope','registry');
    await size(30);
    await page.selectOption('#catalog-sector','Строительство и монтаж');
    await page.waitForFunction(()=>!document.querySelector('#catalog-list').hasAttribute('aria-busy'));
    assert.equal(await cards.getByText('Региональная компания',{exact:true}).count(),30);
    await page.fill('#catalog-search','строительство');
    await page.fill('#catalog-search','2310051721');
    await size(1);
    assert.match(await cards.first().innerText(),/ромекс/iu);
    await page.locator('#catalog-clear').click();
    await size(30);
    await page.fill('#catalog-search','маникюр');
    await page.waitForFunction(()=>document.querySelector('.catalog-card h3')?.textContent.includes('ЛУЧАНО')||
      document.querySelector('.catalog-card h3')?.textContent.includes('ГРАНД'));
    const salon=cards.filter({hasText:'ЛУЧАНО'}).first();
    await salon.locator('.catalog-services summary').click();
    await salon.scrollIntoViewIfNeeded();
    assert.match(await salon.innerText(),/маникюр/iu);
    await fits('catalog-service');
    await capture('regional-directory');
    const selected=await step(()=>salon.getByText('Обсудить задачу',{exact:true}).click());
    assert.equal(selected.preferredCompany,'kr-2319004363');
    assert.equal(selected.matches[0]?.id,'kr-2319004363');
    assert.equal(sent.length,0);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'ok');
  }catch(e){
    await capture('error');
    throw e;
  }finally{
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
}
