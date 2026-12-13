// Isolated database and fake mail transport only.
import {chromium,webkit,firefox} from 'playwright-core';
import assert from 'node:assert/strict';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const {origin,server,sent,key}=await setup();
async function exercise(engine,width,lines,pattern){
  const browser=await engine.launch();
  try{
    const ctx=await browser.newContext({locale:'ru-RU',viewport:{width,height:840}});
    ctx.setDefaultTimeout(7500);
    const errors=[];
    ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const p=await ctx.newPage();
    await p.goto(origin+'/#chat');
    for(const text of lines){
      await p.fill('#message',text);
      await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),p.click('#send')]);
      await p.waitForSelector('#message:enabled');
    }
    if(await p.isVisible('#match-in-chat'))await p.click('#match-in-chat');
    await p.locator('#results .result .actions button').first().click();
    const area=p.locator('#handoff [name=brief]');
    const question=p.locator('.dk-prompts input').first();
    const original=await area.inputValue();
    assert.match(original,pattern);
    assert.match(original,/Как проверить —/);
    assert.ok(!original.includes('Уточнить'));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(process.env.BRIEF_SHOTS)await p.locator('#handoff').screenshot({path:process.env.BRIEF_SHOTS+'/review-'+width+'.png'});
    const consent=p.locator('#handoff input[type=checkbox]');
    await consent.check();
    await p.locator('.dk-prompts summary').click();
    await question.fill(width===1366?'1С:Бухгалтерия 3.0, поступление товаров':width===375?'В личном кабинете клиента':'Вчера, около 5 минут');
    await p.locator('.dk-answer button').first().click();
    assert.ok(!await consent.isChecked());
    const reviewed=await area.inputValue();
    assert.ok(reviewed.length>original.length);
    assert.ok(reviewed.includes('Как проверить'));
    if(engine===chromium){
      await ctx.grantPermissions(['clipboard-write','clipboard-read'],{origin});
      await p.click('#copy-brief');
      await p.waitForFunction(async text=>(await navigator.clipboard.readText())===text,reviewed);
      const n=sent.length;
      await consent.check();
      await p.click('#handoff button[type=submit]');
      await p.waitForSelector('.dk-wait');
      assert.equal(sent.length,n+1);
      const manager=await browser.newPage({locale:'ru-RU',viewport:{width,height:840}});
      manager.setDefaultTimeout(7000);
      await manager.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      await manager.goto(origin+'/manager#access='+key());
      assert.equal(await manager.locator('#sales-brief .dk-pre').textContent(),reviewed);
      await manager.locator('#sales-brief .dk-link').click();
      assert.equal(await manager.locator('.dk-document .dk-pre').textContent(),reviewed);
      if(process.env.BRIEF_SHOTS)await manager.locator('.dk-document').screenshot({path:process.env.BRIEF_SHOTS+'/manager.png'});
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'OK');
  }finally{await browser.close()}
}
try{
  await exercise(chromium,1366,['Хочу брать суммы и даты из счетов и накладных в PDF и переносить их в 1С.',
    'Текстовые PDF','Ввожу вручную','Показать бухгалтеру до записи','Оптовая торговля','350 в месяц','Пока без суммы и даты','Показать варианты'],/сумму и дату/);
  await exercise(webkit,375,['мне надо выдать талоны','Клиент заранее выбирает время и получает талон',
    'В сервисном центре','Записываем по телефону','На сайте','50','Пока без суммы и даты','Показать варианты'],/После отмены/);
  await exercise(firefox,320,['Пока не знаю, как это точнее описать','Переписка с клиентами','В офисе часто пропадает интернет',
    'Сразу на всех устройствах','Несколько раз за день','Касса и терминал','Перезагружаем роутер','Стройматериалы',
    'Да, так подойдёт','Пока без суммы и даты','Показать варианты'],/журнал замеров/);
}finally{server.close()}
