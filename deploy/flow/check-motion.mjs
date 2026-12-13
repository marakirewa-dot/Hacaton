// Test real client actions against an isolated server only. Sends exactly one
// explicit local demo lead per scenario. No browser connection to the public site.
// Run against a staging checkout with generated assets. Never contact production.
import {chromium,firefox,webkit} from 'playwright-core';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
if(!process.argv[2])throw Error('node deploy/flow/check-motion.mjs <staging-root>');
const {createApp}=await import(pathToFileURL(resolve(process.argv[2],'server.mjs')));
const env={AI_OFFLINE:'1',DEAL_DEMO:'1',MAILBOX_ADDRESS:'info@rtyujbvb.ru',
  ADMIN_PASSWORD:randomBytes(20).toString('hex'),MAILBOX_KEY:randomBytes(32).toString('hex')};
const app=createApp({env,dbPath:':memory:',smtp:null,mailboxTransport:Object.assign(
  ()=>({async verify(){},async send(){return {accepted:true,saved:true}}}),{simulated:true})});
app.listen(0,'127.0.0.1');await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;

const dir=process.env.MOTION_SHOTS;
if(dir)await mkdir(dir,{recursive:true});
const errors=[];
const q1='У нас частная стоматология. За месяц пропускаем 120 звонков, администратор не успевает отвечать. Из дозвонившихся каждый четвёртый приходит на приём, маржа с визита 2 000 рублей. Что можно сделать и как понять, окупится ли это?';
const q2='В рабочие часы, когда администратор занят. Нужен голосовой бот, который сам запишет на свободное время и передаст сложный звонок человеку. Хотим вернуть хотя бы 30% пропущенных звонков. Бюджет на пилот до 30 000 ₽, срок 2 недели. Посчитайте возможную выгоду в месяц и подберите исполнителей.';
async function scenario(engine,width,height,reduced=false,layout=1){
  const b=await engine.launch();
  const id=engine.name()+'-'+width+'-'+layout+(reduced?'-quiet':'');
  const p=await b.newPage({locale:'ru-RU',viewport:{width,height},reducedMotion:reduced?'reduce':'no-preference'});
  p.on('pageerror',err=>errors.push(id+' '+err.message));p.setDefaultTimeout(7500);
  const shot=async label=>{if(dir)await p.screenshot({path:dir+'/'+id+'-'+label+'.png'})};
  const delay=ms=>p.waitForTimeout(reduced?35:ms);
  const step=i=>p.waitForFunction(i=>document.documentElement.dataset.flowStep===String(i),i);
  const mark=()=>p.evaluate(()=>{
    const canvas=document.querySelector('.flow-weave');
    let hash=0;const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    for(let i=3;i<data.length;i+=8)hash=((hash*31)|0)+data[i];
    return hash;
  });
  const clean=async()=>{
    assert.equal(await p.locator('.flow-flight,.flow-exit-title,.flow-exit,.flow-intent:not([hidden])').count(),0);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),id+' horizontal overflow');
    assert(await p.evaluate(()=>document.querySelector('.flow-weave').getBoundingClientRect().bottom>0),id+' invisible stage');
  };
  let block=false,release,fail=false,leads=0;
  await p.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin)return r.abort();
    if(url.pathname==='/api/leads')leads++;
    if(url.pathname==='/api/turn'){
      if(fail)return r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Тест недоступности'})});
      if(block)await new Promise(resolve=>{release=resolve});
    }
    await r.continue();
  });
  try{
    await p.goto(origin+'/?flow='+layout);await p.waitForSelector('#message:enabled');await step(0);
    assert(await p.evaluate(async()=>{
      const icon=document.querySelector('link[rel=icon][type="image/svg+xml"]'),img=new Image();
      if(!icon?.href.startsWith('data:image/svg+xml'))return false;
      img.src=icon.href;await img.decode();
      return img.naturalWidth===48&&document.querySelector('img.logo-art').src===img.src;
    }));
    if(width===1366&&!reduced){
      fail=true;await p.fill('#message',q1);await p.click('#send');
      await p.waitForSelector('#feedback:not([hidden])');await step(0);
      assert.equal(await p.inputValue('#message'),q1);
      fail=false;await delay(900);
    }
    await p.fill('#message',q1);await shot('start');
    block=true;
    await p.locator('#message').press('Enter');
    await step(1);await p.waitForSelector('.flow-intent:visible');
    assert.equal(await p.locator('.flow-intent').innerText(),q1);
    const moving=await p.evaluate(()=>document.getAnimations().filter(a=>!a.animationName&&!a.transitionProperty).length);
    if(reduced)assert.equal(moving,0);else assert(moving>0,id+' missing composer animation');
    await delay(350);await shot('enter');
    block=false;assert.equal(typeof release,'function');release();
    await p.waitForSelector('#message:enabled');await delay(1030);await clean();
    const images=[await mark()];await shot('interview');
    if(!await p.isVisible('#match-in-chat:enabled')){
      await p.fill('#message',q2);await p.click('#send');await p.waitForSelector('#message:enabled');
    }
    if(await p.isVisible('#match-in-chat:enabled'))await p.click('#match-in-chat');
    await step(2);
    const choice=p.locator('#results .result .primary').first();
    await choice.waitFor();await delay(1280);await clean();images.push(await mark());await shot('match');
    await choice.scrollIntoViewIfNeeded();await choice.click();await step(3);
    const exchange=await p.evaluate(()=>document.getAnimations().filter(a=>!a.animationName&&!a.transitionProperty).map(a=>a.effect?.target?.className));
    if(reduced)assert.equal(exchange.length,0);else assert(exchange.length>0,id+' missing handoff animation');
    const check=p.locator('#handoff input[type=checkbox]'),ta=p.locator('#handoff textarea').first();
    await ta.waitFor();await delay(1200);await clean();images.push(await mark());await shot('review');
    assert.equal(new Set(images).size,3,id+' repeated stages');assert(!images.includes(0));
    assert(!await check.isChecked());
    assert(await check.evaluate(input=>input.required&&!input.validity.valid&&getComputedStyle(input).appearance==='none'));
    await p.locator('#handoff button[type=submit]').click();
    assert.equal(leads,0,'a draft cannot submit without consent');
    await check.focus();await p.keyboard.press('Space');assert(await check.isChecked());
    await delay(240);await shot('consent');
    await ta.fill((await ta.inputValue())+' Уточнение.');
    assert(!await check.isChecked(),'edits require consent again');
    if(!reduced){
      // A reversal must not re-open the old content when the outgoing animation ends.
      await p.locator('#handoff .dk-review>.dk-link').first().evaluate(n=>n.click());
      await step(2);await p.waitForTimeout(186);
      await choice.evaluate(n=>n.click());await step(3);
      await delay(1240);await clean();
      assert.equal(await mark(),images[2],'interrupted transition did not settle on the application');
      assert(!await check.isChecked());
    }
    await check.check();
    await p.locator('#handoff button[type=submit]').click();
    await p.waitForSelector('#dk-order');await step(4);await delay(1010);
    assert.equal(leads,1);
    assert.notEqual(await mark(),images[2],'sent needs a separate visual state');
    await shot('sent');await clean();
    console.log(id,'OK · icon, draft, chat, match, consent, local application, final link');
  } finally{
    release?.();await b.close()
  }
}
try{
  await scenario(chromium,1366,768);
  if(!process.argv.includes('--fast')){
    await scenario(webkit,390,844);
    await scenario(firefox,375,667);
    await scenario(chromium,1280,720,true);
  }
  assert.deepEqual(errors,[]);
}finally{
  app.close();app.closeAllConnections?.()
}
