// Real browser against an isolated server. No accounts, external API calls or leads.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,firefox} from 'playwright-core';
import {createApp} from '../server.mjs';
import {fall,where,cancel,first,second,third,proposal,finish,responses,approved,ask} from './analyst-fixture.mjs';

const shots=process.env.ANALYST_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
for(const [engine,width,height] of [[chromium,1366,820],[webkit,390,844],[firefox,360,740]]){
  const short=engine===firefox;
  const full=responses(first,second,ask,third,finish(proposal),approved);
  const quick=responses({...first,options:[]},finish({...proposal,
    action:'Обнаруживать падение автоматически. Направлять вызов скорой по согласованному каналу с указанием места падения.',
    exception:''}),approved);
  const cloudFetch=short?quick:full;
  const server=createApp({env:{YANDEX_API_KEY:'fake',YANDEX_FOLDER_ID:'test'},dbPath:':memory:',smtp:null,cloudFetch});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await engine.launch();
    const page=await browser.newPage({locale:'ru-RU',viewport:{width,height}});
    const errors=[];
    page.setDefaultTimeout(7500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin+'/#chat');
    const capture=async name=>{
      if(shots)await page.screenshot({path:shots+'/'+name+'-'+width+'.png',animations:'disabled'});
    };
    const composer=page.locator('#message');
    const options=page.locator('#choices');
    const choose=text=>options.getByText(text,{exact:true}).click();
    const send=async (text,button=false)=>{
      await page.waitForSelector('#message:enabled');
      if(!button)await composer.fill(text);
      const response=page.waitForResponse(r=>r.url().endsWith('/api/turn'));
      if(button)await choose(text);
      else await page.locator('#send').click();
      const r=await response;
      assert.equal(r.status(),200);
      const data=await r.json();
      await page.waitForSelector('#message:enabled');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width '+width);
      assert.deepEqual(data.receipts,[]);
      return data;
    };
    const start=await send(fall);
    assert.equal(start.messages.at(-1).text,first.question);
    assert.deepEqual(await options.locator('button').allTextContents(),[...short?[]:first.options,'Пока не знаю','Собрать ТЗ']);
    await capture('question');
    if(!short)assert.equal((await send(where)).messages.at(-1).text,second.question);
    const draft=await send(short?'Собрать ТЗ':cancel,short);
    assert.equal(draft.specification.progress.provisional,false);
    assert.equal(draft.stage,'intake');
    await page.reload();
    await page.waitForSelector('#message:enabled');
    await choose('Открыть бриф и ТЗ');
    const reader=page.locator('#brief-reader');
    await reader.waitFor();
    await capture('review');
    const content=await reader.innerText();
    assert.match(content,/Обнаруживать|обнаруживать/);
    assert.match(content,/имитатор службы принял вызов/);
    assert.match(content,/Что согласовать до запуска/);
    assert.doesNotMatch(content,/реестр|черновик|отметка о вызове|CRM|внесите вручную/iu);
    if(!short)assert.match(content,/Без камер/);
    assert.ok(await page.locator('#brief-scope').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await page.keyboard.press('Escape');
    await reader.waitFor({state:'hidden'});
    const done=await send('Да, подберите исполнителя',true);
    assert.equal(done.stage,'results');
    assert.equal(done.specification.copy,draft.specification.copy);
    assert.ok(done.matches.length);
    assert.ok(done.matches.every(m=>m.matchMethod==='competence'&&m.score===null));
    assert.equal(cloudFetch.calls.length,short?3:6);
    await capture('results');
    assert.doesNotMatch(await page.locator('body').innerText(),/30 из 30|окупаемост|тайный клиент|внедрение CRM/iu);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'ok');
  }finally{
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
