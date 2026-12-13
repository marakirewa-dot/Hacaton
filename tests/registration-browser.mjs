// Local integration only. No account data, provider calls or outgoing email.
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createApp} from '../server.mjs';
let code;
const app=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null,
  registrationSender:async(address,digits)=>{ code=digits; }});
app.listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
const browser=await chromium.launch();
try {
  for (const width of [1366,375,320]) {
    const page=await browser.newPage({viewport:{width,height:800},locale:'ru-RU'});
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>console.error(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue():route.abort());
    await page.goto(origin);
    await page.waitForSelector('#notice-open:enabled');
    assert.match(await page.title(),/Связка/);
    assert.equal(await page.locator('#rail:visible,#sign-brief:visible,.trash-chat:visible').count(),0);
    assert.equal(await page.isVisible('#nav-sign'),false);
    assert.equal(await page.getAttribute('#nav-sign','href'),'/sign');
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    console.log(width,'overflow',overflow);
    await page.click('#notice-open');
    await page.waitForSelector('#notifications[open]');
    await page.click('#notifications button');
    await page.click('#account-trigger');
    await page.click('#register');
    await page.fill('#auth-form [name=email]','demo'+width+'@example.com');
    await page.fill('#auth-password','example-for-demo');
    await page.click('#auth-submit');
    await page.waitForSelector('#code-step:visible');
    assert.match(await page.innerText('#code-status'),/Спам/);
    assert.ok(await page.isDisabled('#resend-code'));
    await page.fill('#code-step input',code==='000000'?'111111':'000000');
    await page.click('#auth-submit');
    await page.waitForSelector('#account-error:visible');
    await page.fill('#code-step input',code);
    await page.click('#auth-submit');
    await page.waitForSelector('#logout:visible');
    assert.equal(await page.innerText('#identity-email'),'demo'+width+'@example.com');
    await page.close();
    assert.ok(overflow<=1);
  }
} finally {
  await browser.close();
  app.close();
}
