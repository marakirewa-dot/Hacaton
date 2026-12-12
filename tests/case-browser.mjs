// Run locally with node tests/case-browser.mjs. Test data never leaves 127.0.0.1.
import {chromium,firefox,webkit} from 'playwright-core';
import assert from 'node:assert/strict';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const {origin,server}=await setup();
const prompts=[
  "У нас частная стоматология. За месяц пропускаем 120 звонков, администратор не успевает отвечать. Из дозвонившихся каждый четвёртый приходит на приём, маржа с визита 2 000 рублей. Что можно сделать и как понять, окупится ли это?",
  "В рабочие часы, когда администратор занят. Нужен голосовой бот, который сам запишет на свободное время и передаст сложный звонок человеку. Хотим вернуть хотя бы 30% пропущенных звонков. Бюджет на пилот до 30 000 ₽, срок 2 недели. Посчитайте возможную выгоду в месяц и подберите исполнителей."
];
const engines={chromium,firefox,webkit};
const button=(page,name)=>page.getByRole('button',{name,exact:true}).first().click();
const overflow=p=>p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
async function run(engine,width){
  const browser=await engines[engine].launch();
  try{
    const context=await browser.newContext({locale:'ru-RU',viewport:{width,height:812}});
    const errors=[];
    context.setDefaultTimeout(7500);
    context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
    await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const p=await context.newPage();
    await p.goto(origin+'/?via=test#catalog');
    await p.waitForSelector('.catalog-card');
    const cards=()=>p.locator('.company-domain').allTextContents();
    const before=await cards();
    assert.equal(before.length,22);
    assert.ok(before.every(x=>x==='Участник каталога'));
    await p.fill('#catalog-search','спектр');
    assert.ok((await cards()).length<before.length);
    await p.locator('.catalog-services summary').first().click();
    await p.waitForSelector('.catalog-services .service-source');
    assert.ok((await p.locator('.catalog-services .service-source').first().getAttribute('href')).includes('it-spectrum.tech'));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await p.fill('#catalog-search','');
    assert.deepEqual(await cards(),before);
    await p.reload();
    await p.waitForSelector('.catalog-card');
    assert.deepEqual(await cards(),before);
    await p.click('#nav-chat');
    await p.waitForSelector('#message:enabled');
    const rect=await p.locator('#message').boundingBox();
    console.log(engine,width,'bottom of input',Math.round(rect.y+rect.height));
    assert.ok(rect.y+rect.height<=812);
    assert.ok(await overflow(p)<=1);
    const field=p.locator('#message');
    await field.fill('к'.repeat(300));
    assert.ok(await field.evaluate(t=>t.scrollWidth<=t.clientWidth));
    assert.ok((await field.boundingBox()).height>rect.height);
    await field.fill('Строка\n'.repeat(4)+'Конец');
    assert.ok(await field.evaluate(t=>t.scrollHeight<=t.clientHeight+1));
    await field.fill('к'.repeat(1800));
    assert.ok(await field.evaluate(t=>t.scrollHeight>t.clientHeight && t.clientHeight<=innerHeight*.35+1));
    assert.ok(await overflow(p)<=1);
    await field.fill('');
    assert.equal((await field.boundingBox()).height,rect.height);
    for(const text of prompts){
      await p.fill('#message',text);
      const draftHeight=(await field.boundingBox()).height;
      await p.click('#send');
      await p.waitForSelector('#message:enabled');
      assert.equal(await field.inputValue(),'');
      assert.ok((await field.boundingBox()).height<draftHeight);
    }
    await p.waitForSelector('.decision');
    assert.match(await p.locator('.decision summary').innerText(),/18\s000/);
    await p.click('.decision summary');
    await p.fill('.decision [name=monthly]','21000');
    await p.fill('.decision [name=investment]','30000');
    assert.match(await p.locator('.impact-text').innerText(),/не окупаются/);
    await p.fill('.decision [name=monthly]','6000');
    assert.match(await p.locator('.impact-text').innerText(),/2,5 мес/);
    await button(p,'Сохранить расчёт');
    await p.getByText(/12\s000 ₽ в месяц после расходов/).first().waitFor();
    await button(p,'Проверить до заказа');
    assert.match(await p.locator('.practice-score').innerText(),/1 из 3/);
    await button(p,'Подтверждать после сохранения');
    assert.match(await p.locator('.practice-score').innerText(),/3 из 3/);
    await p.locator('.protocol summary').click();
    const csv=['номер;ответ;расписание;задач',...Array.from({length:30},(_,i)=>(i+1)+';'+
      (i<10?'запись;записан;0':i<20?'альтернатива;занято;0':i===29?'запись;пусто;0':'перезвон;пусто;1'))];
    await p.locator('.protocol input').setInputFiles({name:'test.csv',mimeType:'text/csv',buffer:Buffer.from(csv.join('\n'))});
    await p.getByText(/29 из 30/).waitFor();
    assert.ok(await p.locator('.practice').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    await button(p,'Добавить условия в ТЗ');
    await p.getByText('Условия проверки добавлены в ТЗ').waitFor();
    assert.equal(await p.locator('.score').first().innerText(),'9 из 9');
    assert.equal(await p.locator('.market-offer').count(),1);
    assert.ok(await overflow(p)<=1);
    await button(p,'Проверить и отправить ТЗ');
    assert.match(await p.locator('#handoff textarea').inputValue(),/30 из 30/);
    assert.ok(await overflow(p)<=1);
    await button(p,'К подбору');
    const draft='Текст только для клиники';
    await p.fill('#message',draft);
    const second=await context.newPage();
    await second.goto(origin+'/?via=test');
    await button(second,'Новый заказ');
    await second.click('#confirm-new');
    await second.waitForSelector('#welcome');
    await p.click('#send');
    await button(p,'Вернуться в этот чат');
    await p.waitForSelector('#message:enabled');
    assert.equal(await p.inputValue('#message'),draft);
    assert.match(await p.locator('.decision summary').innerText(),/12\s000/);
    await p.goto(origin+'/?example=artwork#chat');
    await button(p,'Открыть пример с макетами в новом чате');
    await p.waitForSelector('#send:enabled');
    await p.click('#send');
    await p.getByText('Скопировать ТЗ',{exact:true}).first().waitFor();
    assert.match(await p.locator('#brief-fields').innerText(),/18 из 20/);
    assert.ok(await overflow(p)<=1);
    assert.deepEqual(errors,[]);
    console.log(engine,width,'OK · catalog, estimate, exercise, preview, tabs');
  } finally {await browser.close()}
}
try{
  const variants=[['chromium',375],['firefox',1366],['webkit',320]];
  for(const [engine,width] of variants)if(!process.argv[2]||process.argv[2]===engine)await run(engine,width);
}finally{server.close()}
