// Application regression test. In-memory database, simulated SMTP, offline model,
// isolated profiles, no third-party page requests. MANAGER_SHOTS is optional.
import {chromium,webkit,firefox} from 'playwright-core';
import {mkdir,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {setupManager} from './manager-fixture.mjs';

const shots=process.env.MANAGER_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const errors=[];
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const shot=async(p,width,name)=>{
  const w=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
  if(shots)await p.screenshot({path:shots+'/'+name+'-'+width+'.png',animations:'disabled'});
  assert.ok(w[0]<=w[1]+1,'Horizontal overflow '+width+' '+name+' '+w);
};
async function exercise(engine,width,height){
  const {origin,sent,admin,server,access}=await setupManager();
  const browser=await engine.launch();
  const page=async()=>{
    const p=await browser.newPage({locale:'ru-RU',viewport:{width,height},acceptDownloads:true});
    p.setDefaultTimeout(9000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    return p;
  };
  const p=await page();
  try{
    await admin('admin/partners',{company:'m11',address:'demo@example.invalid',confirm:true});
    const catalogue=await page();
    await catalogue.goto(origin+'/?via=test#catalog');
    await catalogue.waitForSelector('#catalog-list .catalog-card button');
    const chosen=catalogue.locator('#catalog-list .catalog-card').filter({hasText:'Пятый Элемент'}).first();
    await chosen.getByRole('button',{name:'Обсудить задачу'}).click();
    await catalogue.locator('#messages').getByText(/Запомнил ваш выбор.*Пятый Элемент/).waitFor();
    assert.equal(await catalogue.inputValue('#message'),'');
    assert.equal(sent.length,0);
    await catalogue.close();
    await p.goto(origin+'/?via=test#chat');
    await p.waitForSelector('#message:enabled');
    await p.getByText('Пропускаем звонки',{exact:true}).first().click();
    for(const text of ['Записывать клиентов','В программе записи','Пока не знаю','Пока без суммы и даты','Да, подберите исполнителя']){
      await p.locator('#choices').getByText(text,{exact:true}).first().click();
    }
    await p.waitForSelector('#results .result');
    await shot(p,width,'selection');
    await p.locator('#results .result .primary').first().click();
    const area=p.locator('#handoff [name=brief]');
    const brief=await area.inputValue();
    assert.match(brief,/звон|запис/iu);
    assert.ok(brief.length>80&&brief.length<=3000);
    const consent=p.locator('#handoff input[type=checkbox]');
    await consent.check();
    await area.fill('Нужен голосовой помощник для входящих звонков в клинику. Записывать пациентов по телефону.');
    assert.equal(await consent.isChecked(),false);
    await consent.check();
    await shot(p,width,'review');
    await p.click('#handoff button[type=submit]');
    await p.waitForSelector('.dk-chat .assistant');
    await shot(p,width,'manager');
    assert.equal(sent.length,1);assert.equal(sent[0].to,'sales@rtyujbvb.ru');
    assert.match(await p.locator('#mode').textContent(),/Демо/);
    const team=await page();
    await team.goto(origin+'/manager#access='+access());
    await team.getByText('Взять диалог',{exact:true}).waitFor();
    assert.equal(await team.locator('.dk-history').count(),0);
    await team.close();
    const say=async(text,rx)=>{
      const count=await p.locator('.dk-chat .assistant').count();
      await p.fill('.dk-composer textarea',text);
      await p.click('.dk-composer button[type=submit]');
      const answer=p.locator('.dk-chat .assistant').nth(count);
      await answer.waitFor();
      assert.match(await answer.innerText(),rx);
    };
    await say('Привет! Как дела?',/Здравствуйте.*всё хорошо/);
    await say('У меня тоже всё хорошо, спасибо!',/Рад это слышать/);
    await say('А как дела с заявкой?',/обсуждаем ТЗ/);
    assert.equal(await p.locator('.dk-offer').count(),0);
    const visible=await p.locator('.dk-composer').evaluate(form=>{
      const bounds=form.getBoundingClientRect(),bar=form.parentElement.getBoundingClientRect();
      return bounds.bottom<=bar.bottom+1&&bounds.bottom<=innerHeight+1&&bounds.top>=0;
    });
    assert.ok(visible,'Message field outside manager controls '+width);
    await shot(p,width,'conversation');
    await p.fill('.dk-composer textarea','В программе записи, важна проверка занятости времени. Предложите встречу.');
    await p.click('.dk-composer button[type=submit]');
    await p.waitForSelector('.dk-offer .dk-quote');
    await say('Когда встреча?',/не согласовано/);
    assert.equal(await p.locator('.dk-offer').count(),1);
    await shot(p,width,'offer');
    await click(p,'Изменить условия');
    await p.fill('dialog[open] [name=amount]','25000');
    await p.fill('dialog[open] [name=days]','4');
    await p.fill('dialog[open] [name=changes]','Проверить занятое время на обезличенной записи.');
    await click(p,'Обновить предложение');
    await p.locator('dialog[open]').waitFor({state:'hidden'});
    await p.locator('.dk-offer').last().getByText(/Проверить занятое время/).waitFor();
    await click(p,'Согласовать');
    await click(p.locator('dialog[open]'),'Согласовать');
    await p.waitForSelector('.dk-chat .dk-doc');
    await say('Как настроение?',/всё хорошо/);
    await shot(p,width,'signing');
    const calendar=p.waitForEvent('download');
    await p.locator('#dk-bar').getByRole('button',{name:'В календарь'}).click();
    const d=await calendar;
    assert.ok(d.suggestedFilename().endsWith('.ics'));
    const ics=await readFile(await d.path(),'utf8');
    assert.match(ics,/DTSTART:\d{8}T\d{6}Z/);assert.doesNotMatch(ics,/ATTENDEE|#access=|ORGANIZER|example\.invalid/);
    await click(p,'Открыть договор');
    await p.waitForSelector('.dk-checked');
    await shot(p,width,'agreement');
    assert.match(await p.locator('.dk-agreement-text').innerText(),/Проверить занятое время/);
    assert.doesNotMatch(await p.locator('.dk-agreement-text').innerText(),/Привет|Как дела|настроение|тоже всё хорошо/iu);
    const sign=p.getByRole('button',{name:'Подписать в демо',exact:true});
    assert.ok(await sign.isDisabled());
    await p.locator('dialog[open] input[type=checkbox]').check();
    await sign.click();
    await p.waitForSelector('.dk-complete');
    assert.equal(sent.length,1);
    await p.reload();
    await p.waitForSelector('.dk-complete');
    await say('Где договор?',/Договор и подписи/);
    await shot(p,width,'done');
    await click(p,'Договор и подписи');
    await p.getByText('Обе учебные подписи проверены',{exact:true}).waitFor();
    await shot(p,width,'proof');
    await click(p.locator('dialog[open]'),'Закрыть');
    assert.deepEqual(errors,[]);
    if(width===1366){
      const a=await page();
      const session=[...admin.cookies.values()].map(v=>({url:origin,name:v.split('=')[0],value:v.split('=')[1]}));
      await a.context().addCookies(session);
      await a.goto(origin+'/admin#element');
      await a.waitForSelector('#element-email');
      assert.equal(await a.inputValue('#element-email'),'demo@example.invalid');
      await a.click('#element-form button');
      await a.waitForSelector('#handoff textarea');
      assert.ok((await a.inputValue('#handoff textarea')).includes('8 из 8'));
      await a.check('#handoff .dk-consent input');
      await a.click('#handoff button[type=submit]');
      await a.waitForSelector('.dk-wait');
      assert.equal(sent.at(-1).to,'demo@example.invalid');
      assert.equal(sent.length,2);
      const manager=await page();
      await manager.goto(origin+'/manager#access='+access());
      await manager.waitForSelector('#sales-brief');
      await manager.fill('#sales-bar [name=manager]','Мария');
      await manager.fill('#sales-bar [name=text]','Подскажите, как обновляются правила?');
      await click(manager,'Принять и ответить');
      await a.getByText('Подскажите, как обновляются правила?',{exact:true}).waitFor();
      await a.goto(origin+'/admin#element');
      await a.getByText(/Представитель подключился/).waitFor();
      assert.equal(await a.isVisible('#element-form'),false);
      await a.click('#pilot-toggle');
      await a.locator('#pilot-log').getByText('Подскажите, как обновляются правила?',{exact:true}).waitFor();
      await a.click('#pilot-desk summary');
      await a.fill('#pilot-compose textarea','У каждой редакции правил есть дата действия.');
      await a.click('#pilot-compose button[type=submit]');
      await manager.getByText('У каждой редакции правил есть дата действия.',{exact:true}).waitFor();
      await shot(a,width,'admin');
      await a.click('#element-open');
      await a.getByText('Подскажите, как обновляются правила?',{exact:true}).waitFor();
      assert.equal(sent.length,2);
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'manager, meeting, two verified signatures: OK');
  }catch(e){
    if(shots)for(const [i,ctx] of browser.contexts().entries()){
      const x=ctx.pages()[0];if(x)await x.screenshot({path:shots+'/error-'+width+'-'+i+'.png'}).catch(()=>{});
    }
    console.log(errors);throw e;
  }finally{await browser.close();await new Promise(r=>server.close(r))}
}
await exercise(chromium,1366,820);
await exercise(webkit,390,844);
await exercise(firefox,320,720);
