import {chromium,webkit,firefox} from 'playwright-core';
import {mkdir} from 'node:fs/promises';
import {setupManager} from './manager-fixture.mjs';
import assert from 'node:assert/strict';
const shots=process.env.MEDIATOR_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const click=(p,label)=>p.getByRole('button',{name:label,exact:true}).click();
const errors=[];
async function exercise(engine,width,height){
  const {origin,server,sent,request,c,access,settled}=await setupManager();
  const b=await engine.launch();
  async function tab(url,cookies){
    const p=await b.newPage({locale:'ru-RU',viewport:{width,height},acceptDownloads:true});
    p.setDefaultTimeout(10500);
    if(cookies)await p.context().addCookies([...cookies.values()].map(item=>{
      const i=item.indexOf('=');return {name:item.slice(0,i),value:item.slice(i+1),url:origin};
    }));
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await p.goto(origin+url);return p;
  }
  async function shot(p,label){
    const dims=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
    if(shots)await p.screenshot({path:shots+'/'+label+'-'+width+'.png',fullPage:true,animations:'disabled'});
    assert.ok(dims[0]<=dims[1]+1,label+' overflow '+dims);
  }
  try{
    const p=await tab('/mediator');
    await p.locator('.lab-bubble').first().waitFor();
    await shot(p,'intro');
    await click(p,'Разобрать диалог');
    const board=p.locator('#board');
    await board.getByText('За 150 тысяч рублей',{exact:true}).waitFor();
    await board.getByText('примерно за три недели.',{exact:true}).waitFor();
    await p.locator('#thread').getByText(/150 тысяч рублей.*интеграцию с CRM.*примерно за три недели/u).waitFor();
    await shot(p,'active');
    await click(p,'Подтвердить за заказчика');
    await click(p,'Подтвердить за исполнителя');
    await board.getByText('Подтвердили обе стороны').waitFor();
    await click(p,'Изменить цену');
    await click(p,'Отправить');
    await p.locator('.md-conflict').waitFor();
    await board.locator('.md-was').first().waitFor();
    await shot(p,'changed');
    await click(p,'Добавить термины');
    await click(p,'Отправить');
    await p.locator('#thread article').filter({hasText:'SIP'}).waitFor();
    await click(p,'Заказчик');
    await p.locator('#thread article').filter({hasText:'SIP'}).getByText('Разобрать для себя').click();
    await click(p,'Объяснить проще');
    await p.locator('dialog').getByText(/STT превращает/).waitFor();
    await click(p,'Помочь ответить');
    await click(p,'Вставить в черновик');
    assert.match(await p.inputValue('#say textarea'),/уточните/iu);
    assert.equal(await p.locator('article').count(),6);
    await click(p,'@Связка, что решили?');
    await click(p,'Отправить');
    await p.locator('.md-answer').last().waitFor();
    await click(p,'Внести правки');
    await p.locator('dialog').getByLabel('Порядок оплаты').fill('После приёмки');
    await click(p,'Предложить правки');
    await board.getByText('После приёмки',{exact:true}).waitFor();
    const [download]=await Promise.all([p.waitForEvent('download'),click(p,'Скачать TXT')]);
    assert.match(download.suggestedFilename(),/протокол/);
    assert.equal(sent.length,0);
    await p.close();
    if(process.env.PRACTICE_ONLY)return;
    const {lead}=await request();
    await c('leads',lead);await settled();
    const client=await tab('/?via=test#chat',c.cookies);
    await client.locator('.md-entry').waitFor();
    await shot(client,'desk');
    await client.locator('.md-entry').click();
    await click(client,'Включить медиатора');
    await client.locator('dialog.md-dialog').waitFor({state:'hidden'});
    await client.locator('.md-entry').filter({hasText:'Протокол'}).waitFor();
    await client.fill('.dk-composer textarea','@Связка, что проверить?');
    await client.locator('.dk-composer button[type=submit]').click();
    await client.locator('.md-answer').waitFor();
    await shot(client,'question');
    const manager=await tab('/manager#access='+access());
    await click(manager,'Взять диалог');
    await manager.locator('dialog input[name=manager]').fill('Алексей');
    await manager.locator('dialog textarea').fill('Готов обсудить условия лично.');
    await click(manager,'Взять и ответить');
    await manager.locator('.md-entry').click();
    await click(manager,'Включить медиатора');
    await client.locator('.md-entry').filter({hasText:'ИИ-медиатор'}).waitFor();
    await client.locator('.md-entry').click();
    await click(client,'Включить медиатора');
    await manager.locator('.md-entry').filter({hasText:'Протокол'}).waitFor();
    await manager.fill('.dk-composer textarea','За 150 тысяч рублей, примерно за три недели.');
    await manager.locator('.dk-composer button[type=submit]').click();
    await client.locator('.md-peek').filter({hasText:'150 тысяч'}).waitFor();
    await client.locator('.md-entry').click();
    await shot(client,'protocol');
    await client.locator('dialog .md-primary').filter({hasText:'Подтвердить версию'}).click();
    await manager.locator('.md-entry').click();
    if(!(await manager.locator('dialog').getByText('Один голос из двух').isVisible())){
      await manager.locator('dialog .md-close').click();
      await manager.locator('.md-entry[title="Один голос из двух"]').waitFor();
      await manager.locator('.md-entry').click();
    }
    await manager.locator('dialog .md-primary').filter({hasText:'Подтвердить версию'}).click();
    await client.locator('.md-entry[title="Подтвердили обе стороны"]').waitFor();
    await manager.fill('.dk-composer textarea','Цена изменится. Всего 180 000 ₽.');
    await manager.locator('.dk-composer button[type=submit]').click();
    await client.locator('.md-conflict').last().waitFor();
    await shot(client,'conflict');
    await shot(manager,'manager');
    await client.locator('.dk-chat .md-help').last().click();
    await click(client,'Помочь ответить');
    await click(client,'Вставить в черновик');
    assert.match(await client.inputValue('.dk-composer textarea'),/уточните/iu);
    assert.doesNotMatch(await manager.locator('#sales-messages').innerText(),/какие расходы возникнут/iu);
    assert.equal(sent.length,1);
    console.log(engine.name(),width,'practice and two-party flow OK');
  }catch(error){
    if(shots)for(const [i,ctx] of b.contexts().entries()){
      const page=ctx.pages()[0];if(page)await page.screenshot({path:shots+'/fail-'+width+'-'+i+'.png',fullPage:true}).catch(()=>{});
    }
    console.error(errors);throw error;
  }finally{await b.close();await new Promise(r=>server.close(r))}
}
await exercise(chromium,1440,940);
if(!process.env.QUICK){
  await exercise(webkit,390,844);
  await exercise(firefox,320,720);
}
assert.deepEqual(errors,[]);
