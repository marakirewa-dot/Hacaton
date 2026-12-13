// Run against a staging checkout with generated assets. Never contact production.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
if(!process.argv[2])throw Error('node deploy/flow/check.mjs <staging-root>');
const {createApp}=await import(pathToFileURL(resolve(process.argv[2],'server.mjs')));
const env={AI_OFFLINE:'1',DEAL_DEMO:'1',MAILBOX_ADDRESS:'info@rtyujbvb.ru',
  ADMIN_PASSWORD:randomBytes(20).toString('hex'),MAILBOX_KEY:randomBytes(32).toString('hex')};
const app=createApp({env,dbPath:':memory:',smtp:null,mailboxTransport:Object.assign(
  ()=>({async verify(){},async send(){return {accepted:true,saved:true}}}),{simulated:true})});
app.listen(0,'127.0.0.1');await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const browser=await chromium.launch();
const modes=['1','2','3','4','5','classic'];
const errors=[];
const writes=[];
async function openPage(width){
  const page=await browser.newPage({locale:'ru-RU',viewport:{width,height:width<600?800:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(5800);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const req=r.request();
    if(new URL(req.url()).origin!==origin)return r.abort();
    if(req.method()!=='GET')writes.push(req.method()+' '+req.url());
    return r.continue();
  });
  await page.goto(origin);
  await page.waitForSelector('#message:enabled');
  await page.waitForSelector('#dk-nav',{state:'attached'});
  await page.evaluate(()=>document.fonts.ready);
  return page;
}
const current=page=>page.evaluate(()=>document.documentElement.dataset.flow||'classic');
async function geometry(page,mode){
  const info=await page.evaluate(()=>{
    const rect=id=>document.getElementById(id).getBoundingClientRect();
    const isShown=id=>rect(id).width>0;
    const corner=rect('flow-open');
    const orders=isShown('dk-rail')||isShown('dk-nav');
    const empty=document.documentElement.hasAttribute('data-start')&&!document.querySelector('#dk-rail .project-item');
    return [document.documentElement.scrollWidth-innerWidth,
      corner.right<=innerWidth+1&&corner.left>=0&&corner.height>=39,
      !isShown('chat-page')||orders!==empty];
  });
  assert.deepEqual(info,[0,true,true],mode+' width '+page.viewportSize().width+' '+info);
}
async function set(page,mode) {
  const count=writes.length;
  await page.click('#flow-open');
  await page.click('#flow-menu [data-choice="'+mode+'"]');
  assert.equal(await current(page),mode);
  await geometry(page,mode);
  assert.equal(writes.length,count,'switch must not submit data');
}
async function visibleComposer(page,width,height,long=false){
  await page.setViewportSize({width,height});
  const box=await page.evaluate(async()=>{
    const waitFrame=()=>new Promise(requestAnimationFrame);
    await waitFrame();await waitFrame();
    scrollTo(0,0);
    const panel=document.querySelector('#chat-interior');
    panel.scrollTop=0;
    await waitFrame();
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const send=rect('#send');
    const hit=document.elementFromPoint(send.x+send.width/2,send.y+send.height/2);
    return {
      send:Math.ceil(send.bottom),meta:Math.ceil(rect('.composer-meta').bottom),
      visible:!!hit?.closest('#send'),panel:Math.ceil(panel.getBoundingClientRect().bottom),
      overflow:document.documentElement.scrollWidth-innerWidth,scroll:document.documentElement.scrollHeight-innerHeight
    };
  });
  const label=width+'x'+height+(long?' draft ':' short ')+JSON.stringify(box);
  assert.equal(box.overflow,0,label);
  if(width>860)assert.equal(box.scroll,0,label);
  assert(box.send<=height && box.visible,label);
  assert(box.meta<=box.panel+1,label);
}
async function panel(page,trigger,target) {
  await page.click(trigger);await page.waitForSelector(target);
  await page.keyboard.press('Escape');
  await page.waitForSelector(target,{state:'hidden'});
}
try {
  const p=await openPage(1440);
  assert.equal(await current(p),'1');
  for(const width of [1440,320,360,375,390,480,600,768,900,930,1001,1024,1180,1280,1366,1600,1920]){
    await p.setViewportSize({width,height:width>=980?860:800});
    for(const mode of modes) {
      await set(p,mode);
      for(const id of ['welcome','message','send','attach','account-trigger','notice-open'])
        assert(await p.isVisible('#'+id),mode+' '+width+' '+id);
      for(const id of ['main-nav','dk-nav','dk-rail','language','mode','contact-hint','steps','how','brief-empty'])
        assert(!await p.isVisible('#'+id),mode+' '+width+' unexpected '+id);
      assert.equal(await p.locator('.starter:visible').count(),6);
    }
    console.log(width,'OK');
  }
  await p.reload();await p.waitForSelector('#message:enabled');assert.equal(await current(p),'classic');
  await set(p,'1');
  await p.reload();await p.waitForSelector('#message:enabled');assert.equal(await current(p),'1');
  await p.setViewportSize({width:390,height:844});
  await panel(p,'#flow-open','#flow-menu[open]');
  await panel(p,'#account-trigger','#account-dialog[open]');
  await panel(p,'#notice-open','#notifications[open]');
  assert.equal(await p.locator('.starter:visible').count(),6);
  assert.equal(await p.locator('.flow-more').count(),0);
  const draft='Перенести заказы в CRM. Проверить сроки и бюджет.';
  const id=await p.locator('#message').elementHandle();
  await p.setInputFiles('#source-file',{name:'plan.txt',mimeType:'text/plain',buffer:Buffer.from(draft)});
  await p.waitForFunction(text=>document.getElementById('message').value.includes(text),draft);
  const loaded=await p.inputValue('#message');
  for(const mode of modes) {
    await set(p,mode);
    assert.equal(await p.locator('#chat-page').getAttribute('lang'),'ru');
    assert.equal(await p.inputValue('#message'),loaded);
    assert(await id.evaluate(n=>n===document.getElementById('message')));
  }
  await p.evaluate(()=>{location.hash='catalog'});
  await p.waitForSelector('.catalog-card');
  assert(await p.isVisible('#main-nav'));
  await p.fill('#catalog-search','спектр');
  await p.waitForFunction(()=>document.querySelector('.catalog-card h3')?.textContent.toLowerCase().includes('спектр'));
  const first=(await p.locator('.catalog-card').first().innerText());
  for(const mode of modes){
    await set(p,mode);
    assert.equal(await p.inputValue('#catalog-search'),'спектр');
    assert.equal(await p.locator('.catalog-card').first().innerText(),first);
  }
  await p.click('#nav-chat');
  await set(p,'1');
  assert.equal(await p.inputValue('#message'),loaded);
  const guided=await p.locator('#brief-next').count();
  await p.fill('#message',guided
    ? 'У нас частная стоматология. За месяц пропускаем 120 звонков, администратор не успевает отвечать. Из дозвонившихся каждый четвёртый приходит на приём, маржа с визита 2 000 рублей. Что можно сделать и как понять, окупится ли это?'
    : 'Пропускаем звонки клиентов. Нужен голосовой помощник для записи на приём.');
  await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),p.click('#send')]);
  await p.waitForSelector('#message:enabled');
  for(const id of ['nav-catalog','nav-sign','steps','how','dk-nav'])assert(await p.isVisible('#'+id),id);
  for(const id of ['language','mode','contact-hint'])assert(!await p.isVisible('#'+id),id);
  await panel(p,'#how','#method-dialog[open]');
  await panel(p,'#dk-nav button:first-child','#projects-mobile');
  const views=[[390,844],[375,667],[320,568],[861,500],[928,522],[1024,640],[1080,741],[1280,720],[1920,1080],[1366,768]];
  for(const [w,h] of views)await visibleComposer(p,w,h);
  await p.fill('#message',draft.repeat(25));
  for(const [w,h] of views)await visibleComposer(p,w,h,true);
  await p.fill('#message','');
  // Newer versions of the interview collect extra fields first.
  if(await p.isVisible('#match-in-chat:enabled'))await p.click('#match-in-chat');
  else if(!await p.isVisible('#results .result')){
    await p.fill('#message','В рабочие часы, когда администратор занят. Нужен голосовой бот, который сам запишет на свободное время и передаст сложный звонок человеку. Хотим вернуть хотя бы 30% пропущенных звонков. Бюджет на пилот до 30 000 ₽, срок 2 недели. Посчитайте возможную выгоду в месяц и подберите исполнителей.');
    await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),p.click('#send')]);
    await p.waitForSelector('#message:enabled');
    if(await p.isVisible('#match-in-chat:enabled'))await p.click('#match-in-chat');
  }
  await p.waitForSelector('#results .result');
  const chat=p.locator('.flow-range button:first-child'),more=p.locator('.flow-range button:last-child');
  await chat.click();
  await p.waitForSelector('.flow-range button:first-child[aria-pressed=true]');
  await visibleComposer(p,1366,768);
  await p.fill('#message',draft);
  await more.click();
  await p.waitForSelector('.flow-range button:last-child[aria-pressed=true]');
  assert(await p.locator('#results .result').first().evaluate(n=>{
    const box=n.getBoundingClientRect();
    return box.top>0 && box.top<innerHeight-60;
  }));
  const explain=p.locator('#results .flow-analysis');
  if(await explain.count()){
    await explain.locator('summary').click();
    assert(await explain.locator('p').first().isVisible());
    await explain.locator('summary').click();
    assert(!await explain.locator('p').first().isVisible());
  }
  await chat.click();assert.equal(await p.inputValue('#message'),draft);
  await more.click();
  await p.locator('#results .result .primary').first().click();
  await p.waitForSelector('#handoff textarea');
  await p.fill('#handoff textarea',draft);
  await p.check('#handoff input[type=checkbox]');
  const task=await p.locator('#handoff textarea').elementHandle();
  await chat.click();
  // Reviewing a request intentionally disables new messages until returning
  // to the list of matches. The history must still be readable.
  await p.waitForSelector('.flow-range button:first-child[aria-pressed=true]');
  assert(await p.locator('#log').evaluate(n=>n.getBoundingClientRect().top<innerHeight-60));
  await more.click();
  assert.equal(await more.getAttribute('aria-controls'),'handoff');
  assert.equal(await p.inputValue('#handoff textarea'),draft);
  assert(await p.isChecked('#handoff input[type=checkbox]'));
  for(const width of [320,390,1024,1440]){
    await p.setViewportSize({width,height:860});
    for(const mode of modes){
      await set(p,mode);
      assert.equal(await p.inputValue('#handoff textarea'),draft);
      assert(await p.isChecked('#handoff input[type=checkbox]'));
      assert(await task.evaluate(n=>n===document.querySelector('#handoff textarea')));
      assert(await p.isVisible('.bubble.assistant'));
    }
  }
  await p.context().close();
  assert.deepEqual(errors,[]);
  console.log('OK · defaults, persistent choice, dialogs, file, draft, language, catalog, conversation, screen fit, results, company, brief, consent');
} finally {await browser.close();app.close()}
