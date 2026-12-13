// Start the same offline manager that the launcher uses. Never target a public site.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {chromium} from 'playwright-core';

const server = spawn(process.execPath,['scripts/start-demo.mjs','--no-open','--offline'],{
  stdio:['ignore','pipe','inherit'],windowsHide:true
});
let browser;
try {
  let origin;
  for await (const line of createInterface({input:server.stdout})) {
    if (line.startsWith('Заказчик ')) {
      origin = line.split(' ')[1];
      break;
    }
  }
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  browser = await chromium.launch();
  const p = await browser.newPage({locale:'en-US',viewport:{width:1366,height:768}});
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const click = (name,root=p)=>root.getByRole('button',{name,exact:true}).click();
  await p.goto(origin+'/?via=test#chat');
  await p.waitForSelector('#message:enabled');
  await p.getByText(/Локальное демо без писем/).waitFor();
  for (const answer of ['Теряем заявки','Не успеваю отвечать и подтверждать','Остаётся в переписке',
    'Нашёл при просмотре переписки','Магазин, веду сам','11–50 заказов в день',
    'Да, так подойдёт','Пока без суммы и даты','Да, подберите исполнителя']) {
    await p.waitForSelector('#message:enabled');
    await p.locator('#choices .demo-next').filter({hasText:answer}).click();
  }
  const result = p.locator('#results .result').first();
  await result.waitFor();
  assert.match(await result.innerText(),/ConvertMe/);
  await result.locator('.primary.demo-next').click();
  const form = p.locator('#handoff');
  await form.getByText('Подтверждаю ТЗ для локальной репетиции.').waitFor();
  assert.match(await form.locator('[name=brief]').inputValue(),/ровно два заказа/);
  await form.locator('input[type=checkbox]').check();
  await click('Отправить ТЗ',form);
  await p.waitForSelector('.dk-chat .assistant');
  await p.locator('#dk-bar').getByRole('button',{name:/Получить условия|Посмотреть условия/}).waitFor();
  if (await p.getByRole('button',{name:'Получить условия'}).isVisible()) await click('Получить условия');
  await p.locator('.dk-offer .demo-next').click();
  const dialog = p.locator('dialog[open]');
  await click('Согласовать',dialog);
  await p.locator('#dk-bar .demo-next').filter({hasText:'Открыть договор'}).click();
  await dialog.locator('input[type=checkbox]').check();
  await click('Подписать в демо',dialog);
  await p.waitForSelector('.dk-complete');
  await p.reload();
  await p.locator('#dk-bar .demo-next').filter({hasText:'Договор и подписи'}).click();
  await dialog.getByText('Обе учебные подписи проверены',{exact:true}).waitFor();
  for (const label of ['Скачать договор','Подпись заказчика','Подпись исполнителя']) {
    const download = p.waitForEvent('download');
    await click(label,dialog);
    const file = await download;
    assert.equal(await file.failure(),null);
    assert.match(file.suggestedFilename(),label==='Скачать договор'?/\.txt$/i:/\.json$/i);
  }
  assert.deepEqual(errors,[]);
  console.log('Готово. Обе учебные подписи проверены.');
} finally {
  server.kill();
  await browser?.close();
}
