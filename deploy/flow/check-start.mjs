// Real application and canvas, isolated loopback sessions, no external traffic.
import {chromium,firefox,webkit} from 'playwright-core';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if(!process.argv[2])throw Error('node deploy/flow/check-start.mjs <staging-root>');
const {createApp}=await import(pathToFileURL(resolve(process.argv[2],'server.mjs')));
const env={AI_OFFLINE:'1',DEAL_DEMO:'1',DEAL_AI_MANAGER:'1',
  MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex')};
const app=createApp({env,dbPath:':memory:',smtp:null,mailboxTransport:Object.assign(
  ()=>({async verify(){},async send(){throw Error('Unexpected email')}}),{simulated:true})});
app.listen(0,'127.0.0.1');await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const errors=[];
const cases=[
  ['ru-RU','Пропускаем звонки клиентов','Найти исполнителя'],
  ['en-GB','We miss incoming calls from clients','Find a provider'],
  ['de-AT','Wir verpassen Anrufe unserer Kunden','Anbieter finden'],
  ['fr-CA','Nous manquons des appels de nos clients','Trouver un prestataire'],
  ['es-MX','Perdemos llamadas de nuestros clientes','Buscar proveedor']
];
async function open(browser,locale='ru-RU',preferred=null){
  const p=await browser.newPage({locale,viewport:{width:1366,height:768},reducedMotion:'reduce'});
  p.setDefaultTimeout(7500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin||url.pathname==='/api/leads'){
      errors.push('Unexpected request to '+url.pathname);
      return r.abort();
    }
    return r.continue();
  });
  await p.addInitScript(preferred=>{
    if(preferred)Object.defineProperty(navigator,'languages',{get:()=>preferred});
    // Test the configured recognition locale without opening a microphone.
    window.SpeechRecognition=class {
      start(){window.recordingLanguage=this.lang}
      abort(){}
    };
  },preferred);
  await p.goto(origin);
  await p.waitForSelector('#message:enabled');
  await p.waitForSelector('#dk-rail .project-empty',{state:'attached'});
  await p.evaluate(()=>document.fonts.ready);
  return p;
}
async function fresh(p){
  assert.equal(await p.locator('#main-nav:visible,.panel-head:visible,#dk-nav:visible,#dk-rail:visible,'+
    '#steps:visible,.side:visible,#language:visible,#contact-hint:visible,#mode:visible').count(),0);
  assert.equal(await p.locator('.starter:visible').count(),6);
  assert.equal(await p.locator('.flow-more').count(),0);
  assert.equal(await p.locator('#message').inputValue(),'');
  assert.doesNotMatch(await p.locator('body').innerText(),/DeepSeek|Язык чата|Как считается совпадение|Новый заказ|проверить ТЗ/iu);
}
async function send(p,text,language){
  await p.fill('#message',text);
  const [res]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),p.click('#send')]);
  assert.equal(res.request().postDataJSON().language,'auto');
  assert.equal(res.status(),200);
  assert.equal((await res.json()).language,language,text);
  await p.waitForSelector('#message:enabled');
  assert.equal(await p.getAttribute('#chat-page','lang'),language);
  assert.equal(await p.getAttribute('html','lang'),language);
  assert(await p.isVisible('#main-nav')&&await p.isVisible('#steps'));
  assert.equal(await p.locator('#mode:visible,#language:visible').count(),0);
  assert.equal(await p.getAttribute('#dictate','data-language'),language.toUpperCase());
}
async function languages(browser){
  for(const [i,[locale,,label]] of cases.entries()){
    const p=await open(browser,locale);
    await fresh(p);
    assert.equal(await p.innerText('#send'),label);
    const lang=locale.slice(0,2);
    assert.equal(await p.getAttribute('#chat-page','lang'),lang);
    assert.equal(await p.getAttribute('html','lang'),lang);
    await p.click('#flow-open');
    assert.equal(await p.getAttribute('#flow-menu','lang'),lang);
    assert.equal(await p.locator('.flow-pick:visible').count(),6);
    await p.keyboard.press('Escape');
    for(const [width,height] of [[320,568],[390,844],[821,720],[1366,768]]){
      await p.setViewportSize({width,height});
      const info=await p.evaluate(async()=>{
        await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
        const nodes=[...document.querySelectorAll('#send,.starter,.flow-question')].filter(el=>el.offsetWidth);
        return {overflow:document.documentElement.scrollWidth-innerWidth,
          clipped:nodes.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.textContent),
          bottom:document.getElementById('choices-wrap').getBoundingClientRect().bottom};
      });
      assert(info.overflow<=1&&!info.clipped.length&&info.bottom<=height+1,locale+' '+width+' '+JSON.stringify(info));
    }
    await p.click('#dictate');
    assert.equal(await p.evaluate(()=>window.recordingLanguage?.slice(0,2)),lang);
    assert.equal(await p.locator('dialog[open]').count(),0);
    const [next,text]=cases[(i+1)%cases.length];
    await send(p,text,next.slice(0,2));
    await p.reload();await p.waitForSelector('#message:enabled');
    assert.equal(await p.getAttribute('#chat-page','lang'),next.slice(0,2));
    await send(p,cases[i][1],lang);
    await p.close();
  }
  for(const [order,expected] of [[['it-IT','fr-BE','en-US'],'fr'],[['it-IT','ja-JP'],'ru']]){
    const p=await open(browser,order[0],order);
    assert.equal(await p.getAttribute('#chat-page','lang'),expected);
    await p.close();
  }
}
async function layout(browser){
  const p=await open(browser);
  await fresh(p);
  const sizes=[[1868,1073],[1440,900],[1366,768],[1280,590],[1024,640],[928,522],
    [861,500],[860,720],[821,750],[820,730],[768,1024],[560,812],[430,932],[390,844],[375,667],[360,640],[320,568]];
  for(const [width,height] of sizes){
    await p.setViewportSize({width,height});
    const info=await p.evaluate(async()=>{
      await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const form=rect('.input-shell'),examples=rect('.choices-wrap'),send=rect('#send');
      const buttons=[...document.querySelectorAll('.starter')].filter(el=>el.offsetWidth);
      return {overflow:document.documentElement.scrollWidth-innerWidth,send:send.bottom,
        gap:examples.top-form.bottom,bottom:examples.bottom,choices:buttons.length,
        hit:buttons.every(el=>{
          const r=el.getBoundingClientRect();
          return r.height>=40&&el.scrollWidth<=el.clientWidth+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        })};
    });
    const tag=width+'x'+height+' '+JSON.stringify(info);
    assert(info.overflow<=1&&info.gap>=6&&info.gap<=16&&info.send<height&&info.bottom<=height+1,tag);
    assert(info.hit&&info.choices===6,tag);
  }
  await p.fill('#message','Черновик');
  assert.equal(await p.locator('.starter:visible').count(),6);
  assert.equal(await p.inputValue('#message'),'Черновик');
  await p.fill('#message','');
  await p.locator('.starter').nth(1).click();
  await p.waitForSelector('#message:enabled');
  await p.waitForSelector('#steps:visible');
  await p.click('#nav-catalog');await p.waitForSelector('.catalog-card');
  assert(await p.isVisible('#main-nav'));
  await p.click('#nav-chat');
  await p.click('#dk-nav button:last-child');await p.click('#confirm-new');
  await p.waitForSelector('#welcome:visible');await p.waitForSelector('#dk-nav button:first-child');
  assert(!await p.isVisible('#main-nav')&&!await p.isVisible('#steps'));
  assert(!await p.isVisible('#dk-nav button:last-child'));
  await p.click('#dk-nav button:first-child');
  await p.click('#projects-mobile .project-main');await p.waitForSelector('.bubble.assistant');
  assert(await p.isVisible('#main-nav'));
  await p.close();
}

async function interactions(browser){
  const p=await open(browser);
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.evaluate(()=>{
    window.effects=[];
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(frames,timing){
      const effect=animate.call(this,frames,timing);
      if(this.matches('dialog,#brief-fields>div')&&frames.at(-1)?.opacity!==undefined)
        window.effects.push([this.id||this.firstElementChild.textContent,frames[0].height,frames.at(-1).opacity]);
      return effect;
    };
  });
  for(const [trigger,id] of [['#account-trigger','account-dialog'],['#notice-open','notifications']]){
    const dialog=p.locator('#'+id);
    for(const action of ['outside','cross','Escape','reduced']){
      if(action==='reduced')await p.emulateMedia({reducedMotion:'reduce'});
      await p.click(trigger);
      await dialog.locator('h2').first().click();
      assert(await dialog.isVisible());
      await p.evaluate(()=>window.effects.length=0);
      if(action==='cross')await dialog.locator('.close-dialog').click();
      else if(action==='Escape')await p.keyboard.press('Escape');
      else await p.mouse.click(3,3);
      await dialog.waitFor({state:'hidden'});
      const exits=await p.evaluate(id=>window.effects.filter(e=>e[0]===id&&e[2]===0),id);
      assert.equal(exits.length,action==='reduced'?0:1,id+' '+action);
    }
    await p.emulateMedia({reducedMotion:'no-preference'});
  }
  const answer=async locator=>{
    const [res]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/turn')),locator.click()]);
    assert.equal(res.status(),200);
    await p.waitForSelector('#message:enabled');
  };
  await answer(p.locator('.starter').nth(1));
  const first=await p.waitForSelector('#brief-fields>div');
  const pick=name=>answer(p.getByRole('button',{name,exact:true}));
  const settleDraft=()=>p.locator('#brief-fields').evaluate(async el=>{
    await Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return {top:el.scrollTop,remaining:el.scrollHeight-el.scrollTop-el.clientHeight};
  });
  await pick('Записывать клиентов');
  await settleDraft();
  await pick('В программе записи');
  await settleDraft();
  const replies=p.locator('#choices .choice:visible');
  await replies.first().waitFor();
  assert.deepEqual(await replies.allTextContents(),['До 10 звонков в день','11–50 звонков в день',
    'Больше 50 звонков в день','Пока не знаю']);
  if(process.env.REPLY_SHOT){
    await p.waitForTimeout(1000);
    await p.screenshot({path:process.env.REPLY_SHOT});
  }
  await p.evaluate(()=>window.effects.length=0);
  await pick('11–50 звонков в день');
  const row=p.locator('#brief-fields>div').filter({hasText:'11–50 звонков в день'});
  await row.waitFor();
  assert(await first.evaluate(el=>el.isConnected),'stable row should remain in the DOM');
  const label=await row.locator('dt').textContent();
  assert(await p.evaluate(label=>window.effects.some(([id,height,opacity])=>
    id===label&&height==='0px'&&opacity===1),label),'new fact should animate');
  const pane=await settleDraft();
  assert(pane.top>0&&pane.remaining<=3,'visible end of draft '+JSON.stringify(pane));
  await p.locator('#brief-fields').evaluate(el=>el.scrollTop=0);
  await answer(replies.first());
  assert((await settleDraft()).top<=2,'preserve reading position');
  await p.close();
}

async function dropFiles(browser){
  const p=await open(browser);
  const writes=[];
  p.on('request',req=>{if(req.method()!=='GET')writes.push(req.url())});
  const text=(body,name='Задача.txt')=>({name,mimeType:'text/plain',buffer:Buffer.from(body)});
  const drop=(selector,files)=>p.locator(selector).drop({files});
  const expected=async value=>{
    await p.waitForFunction(value=>document.getElementById('message').value===value,value);
    assert(await p.isEnabled('#send'));
    assert.equal(await p.locator('[data-file-drop]').count(),0);
  };
  await p.fill('#message','Черновик');
  await p.evaluate(()=>{
    const data=new DataTransfer();
    const over=()=>document.getElementById('message').dispatchEvent(new DragEvent('dragover',
      {bubbles:true,cancelable:true,dataTransfer:data}));
    data.setData('text/plain','текст');
    if(!over())throw Error('Unexpected plain text interception');
    data.items.add(new File(['hello'],'hello.txt'));
    if(over())throw Error('File drag not accepted');
  });
  assert.match(await p.getAttribute('.input-shell','data-file-drop'),/Отпустите файл/);
  await p.dispatchEvent('#message','dragleave');
  assert.equal(await p.locator('[data-file-drop]').count(),0);
  await drop('#message',text('Заявки из почты'));
  await expected('Черновик\nЗаявки из почты');
  await drop('#composer',text('Телефон,CRM','tasks.csv'));
  await expected('Черновик\nЗаявки из почты\nТелефон,CRM');
  await p.setInputFiles('#source-file',text('Скрепка'));
  const draft='Черновик\nЗаявки из почты\nТелефон,CRM\nСкрепка';
  await expected(draft);
  for(const [payload,reason] of [
    [[text('1'),text('2')],/по одному/],[text(''),/6 МБ/],[text('invalid','bad.png'),/Не удалось/]
  ]){
    await drop('#message',payload);
    await p.waitForSelector('#feedback.error:not([hidden])');
    assert.match(await p.innerText('#feedback'),reason);
    await expected(draft);
  }
  await p.click('#flow-open');
  await drop('#flow-menu-title',text('За диалогом'));
  await p.keyboard.press('Escape');
  await expected(draft);
  assert.deepEqual(writes,[]);
  await send(p,'Теряем заявки из почты','ru');
  await drop('#messages .assistant',text('Чаты из Telegram'));
  await expected('Чаты из Telegram');
  assert.equal(writes.length,1);
  await p.close();
}

async function archive(browser){
  const p=await open(browser);
  await p.locator('.starter').first().click();
  await p.click('#dk-rail .project-move');
  await p.getByRole('button',{name:'В корзину',exact:true}).click();
  await p.waitForSelector('#welcome:visible');
  await p.waitForSelector('.flow-archive .project-foot');
  for(const width of [390,1366]){
    await p.setViewportSize({width,height:800});
    await p.reload();
    await p.waitForSelector('#dk-rail .project-empty',{state:'attached'});
    await fresh(p);
    await p.click('#account-trigger');
    await p.click('#account-dialog .flow-trash');
    await p.waitForSelector('#dk-rail .project-move:visible');
    assert(!await p.isVisible('#account-dialog'));
  }
  await p.click('#dk-rail .project-move');
  await p.waitForSelector('#dk-rail .project-placeholder');
  await p.click('#dk-rail .project-foot button');
  await p.click('#dk-rail .project-main');
  await p.waitForSelector('.bubble.assistant');
  assert(await p.isVisible('#main-nav'));
  await p.close();
}

// Compare premultiplied colours. Comparing opacity alone misses a highlight on
// a bright strand, while comparing unassociated RGB counts transparent pixels.
async function light(browser){
  const p=await open(browser);
  await p.setViewportSize({width:1868,height:1073});
  const wave=p.locator('.flow-weave');
  await wave.evaluate(async c=>{
    await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
    const ctx=c.getContext('2d'),{width,height}=c;
    const pixels=()=>ctx.getImageData(0,0,width,height).data;
    const base=pixels(),draw=ctx.clearRect.bind(ctx);
    window.framesDrawn=0;
    ctx.clearRect=(...args)=>{window.framesDrawn++;draw(...args)};
    window.sample=()=>{
      const data=pixels();
      let sum=0,x=0,y=0,edge=0;
      for(let j=0,i=0;j<height;j++)for(let k=0;k<width;k++,i+=4){
        const a=data[i+3];
        if(k<2||k>=width-2)edge=Math.max(edge,a);
        let diff=0;
        for(let channel=0;channel<3;channel++)diff+=Math.abs(a*data[i+channel]-base[i+3]*base[i+channel])/255;
        if(diff>3){sum+=diff;x+=k*diff;y+=j*diff}
      }
      return {sum,x:x/(sum||1)/width,y:y/(sum||1)/height,edge};
    };
  });
  const r=await wave.boundingBox();
  const move=(x,y)=>p.mouse.move(r.x+r.width*x,r.y+r.height*y);
  const sample=()=>p.evaluate(()=>window.sample());
  const settle=async(x,y)=>{
    await move(x,y);await p.waitForTimeout(800);
    const result=await sample();
    assert(result.edge<=2,JSON.stringify(result));
    return result;
  };
  await move(.23,.27);await p.waitForTimeout(100);
  assert.equal((await sample()).sum,0);
  await p.emulateMedia({reducedMotion:'no-preference'});
  const upper=await settle(.228,.265),lower=await settle(.228,.634);
  assert(upper.sum>10000&&lower.sum>10000&&lower.y-upper.y>.13,'Two branches should light up at the same X');
  const left=await settle(.11,.5);
  assert(left.x<.16&&left.sum>10000);
  await move(.23,.36);
  await p.evaluate(()=>new Promise(requestAnimationFrame));
  const lag=await sample();
  assert(lag.x<.21&&lag.x>=left.x-.005,'Reflection must ease along the strand');
  const blue=await settle(.23,.36);
  assert(blue.x>lag.x+.015&&blue.x<.26);
  const gold=await settle(.78,.61);
  assert(gold.x>.72&&gold.y>.52&&gold.sum>10000);
  const right=await settle(.89,.5);
  assert(right.x>.84&&right.sum>10000);
  for(const x of [.998,.002])assert.equal((await settle(x,.5)).sum,0,'No glow on the outer margins');
  await settle(.45,.19);
  const count=await p.evaluate(()=>window.framesDrawn);
  await p.waitForTimeout(150);
  assert.equal(await p.evaluate(()=>window.framesDrawn),count,'Idle canvas should stop painting');
  await p.mouse.move(2,2);await p.waitForTimeout(850);
  assert.equal((await sample()).sum,0,'Pointer leave should restore the original image');
  await wave.dispatchEvent('pointermove',{pointerType:'touch',clientX:r.x+r.width*.22,clientY:r.y+r.height*.33});
  await p.waitForTimeout(100);
  assert.equal((await sample()).sum,0,'Touch scrolling should not leave a glow');
  await move(.45,.19);await p.waitForTimeout(140);
  assert((await sample()).sum>10000);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.waitForTimeout(140);
  assert.equal((await sample()).sum,0,'Reduced motion should cancel an active light');
  await p.close();
}
try{
  for(const engine of [chromium,firefox,webkit]){
    if(process.argv[3]&&!process.argv[3].startsWith('--')&&process.argv[3]!==engine.name())continue;
    const browser=await engine.launch(engine===chromium?{executablePath:engine.executablePath()}:{});
    try{
      if(!process.argv.includes('--files-only')){
        await interactions(browser);console.log(engine.name(),'OK · outside click, close, Escape, reduced motion, draft, replies');
        if(process.argv.includes('--interactions-only'))continue;
      }
      await dropFiles(browser);console.log(engine.name(),'OK · file drop, draft, paperclip, errors, dialogs, open chat');
      if(process.argv.includes('--files-only'))continue;
      await layout(browser);console.log(engine.name(),'OK · landing, 17 viewports, examples, catalog, orders');
      await archive(browser);console.log(engine.name(),'OK · recover archived orders after reload');
      await languages(browser);console.log(engine.name(),'OK · browser order, five languages, speech locale, conversation');
      await light(browser);console.log(engine.name(),'OK · both strands, delay, margins, leave, touch, reduced motion, idle');
    } finally {await browser.close()}
  }
  assert.deepEqual(errors,[]);
}finally{app.close();app.closeAllConnections?.()}
