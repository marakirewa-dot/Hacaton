// Real browser, isolated in-memory server, no outgoing mail or third-party calls.
import {chromium,webkit,firefox} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const {origin,server,sent}=await setup();
const shots=process.env.INTAKE_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const orders=['Я продаю спортивные носки. В последнее время заказов очень много, а так как я работаю один я теряюсь в заказах',
  'И то, и другое сразу','По телефону и в переписке','Сначала в голове, записываю позже','Покупатель написал или позвонил сам',
  'Собирать отчёты вручную','Показать варианты','20 в день','Да, так подойдёт'];
const money=['Я продаю ручки для дверей, у меня начались проблемы с отчётностью, чтобы находить куда деньги утекают',
  'На счёте денег меньше, чем должно быть по отчётам.','Показать варианты','В Excel','За прошлый месяц',
  'Смотрю только итоговые остатки','Нужны и разбор, и регулярная сверка','100'];

async function exercise(engine,width,lines){
  const browser=await engine.launch();
  const errors=[];
  try{
    const p=await browser.newPage({locale:'ru-RU',viewport:{width,height:880}});
    p.setDefaultTimeout(7500);
    p.on('pageerror',err=>errors.push(err.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await p.goto(origin+'/#chat');
    const message=p.locator('#message');
    await p.waitForSelector('#message:enabled');
    const shot=async(name,selector)=>{
      if(shots)await p.locator(selector).screenshot({path:shots+'/'+name+'-'+width+'.png',animations:'disabled'});
    };
    const layout=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow '+width);
    const send=async text=>{
      const response=p.waitForResponse(r=>r.url().endsWith('/api/turn'));
      const choice=p.locator('#choices').getByText(text,{exact:true});
      if(await choice.count())await choice.first().click();
      else{
        await message.fill(text);
        await p.locator('#send').click();
      }
      const result=await response;
      assert.equal(result.status(),200);
      const state=await result.json();
      await p.waitForSelector('#message:enabled');
      await layout();
      return state;
    };
    const size=()=>message.evaluate(t=>({height:t.clientHeight,overflow:t.scrollHeight-t.clientHeight,resize:getComputedStyle(t).resize}));
    const start=await size();
    await message.fill('к'.repeat(width>800?355:125));
    const grown=await size();
    assert.ok(grown.height>start.height);
    assert.ok(grown.overflow<=2,JSON.stringify(grown));
    assert.equal(grown.resize,'none');
    await layout();
    await message.fill('к'.repeat(1770));
    const long=await size();
    assert.ok(long.overflow>0);
    assert.ok(long.height<520);
    await message.fill('');
    assert.ok((await size()).height<=start.height+1);
    for(const text of lines){
      const state=await send(text);
      assert.equal(state.canMatch,false,text);
      for(const selector of ['#match-in-chat','#early','#copy-brief','#sign-brief','#results .result']){
        assert.equal(await p.isVisible(selector),false,selector+' '+text);
      }
      assert.equal(await p.locator('#brief-count').innerText(),'Черновик');
      if(text==='Показать варианты'){
        const rows=await p.locator('#brief-fields').innerText();
        assert.doesNotMatch(rows,/Собирать отчёты|Показать|Уточнить/);
        assert.match(rows,lines===orders?/покупатель сам написал/:/счёте меньше/);
        await shot('draft','.brief');
      }
    }
    const ready=await send('Пока без суммы и даты');
    assert.ok(ready.canMatch);
    assert.equal(await p.locator('#brief-count').innerText(),'Готово');
    const accept=p.locator('#choices').getByText('Да, подберите исполнителя',{exact:true});
    assert.ok(await accept.isVisible());
    assert.ok(!await p.isVisible('#match-in-chat'),'one decision in the chat');
    assert.ok(await p.isVisible('#copy-brief'));
    await p.locator('#brief-plan').click();
    await p.locator('#brief-reader[open]').waitFor();
    assert.match(await p.locator('#brief-scope').innerText(),/Как проверить/);
    const scope=p.locator('#brief-scope');
    assert.ok(await scope.evaluate(el=>el.clientWidth>=el.scrollWidth-1));
    await shot('reader','#brief-reader');
    await scope.evaluate(el=>el.scrollTop=el.scrollHeight);
    await shot('acceptance','#brief-reader');
    await p.locator('#brief-reader .reader-actions .close-dialog').click();
    await shot('brief','.brief');
    if(width>800){
      await p.click('#edit-brief');
      const edit=p.locator('#edit-fields');
      await edit.locator('[name=volume]').fill('Около 25 за день');
      await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),edit.locator('button[type=submit]').click()]);
      await p.waitForSelector('#message:enabled');
      await p.locator('#brief-fields').getByText('Около 25 за день').waitFor();
    }
    await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),accept.click()]);
    await p.locator('#results .result .actions button').first().click();
    const area=p.locator('#handoff [name=brief]');
    const text=await area.inputValue();
    if(width>800){
      assert.match(text,/Около 25 за день/);
      assert.doesNotMatch(text,/20 в день/);
    }else assert.equal(text,ready.specification.text);
    assert.match(text,/Как проверить/);
    assert.match(text,lines===orders?/повторное сообщение/iu:/остаток без объяснения/);
    assert.doesNotMatch(text,/Показать варианты|Собирать отчёты|Уточнить/);
    assert.equal(await p.locator('#handoff input[type=checkbox]').isChecked(),false);
    await layout();
    await shot('review','#handoff');
    assert.deepEqual(errors,[]);
    assert.equal(sent.length,0);
    console.log(engine.name(),width,'draft, edits, matching, consent, no mail',text.length,'chars. Composer heights',start.height,grown.height,long.height);
  }finally{await browser.close()}
}
try{
  await exercise(chromium,1366,orders);
  await exercise(webkit,390,money);
  await exercise(firefox,375,orders);
}finally{server.close()}
