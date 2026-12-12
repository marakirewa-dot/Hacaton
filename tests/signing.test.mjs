import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createApp} from '../server.mjs';

for (const flag of [undefined,'0','1']) {
  test('Страница подписи и настройки чата согласованы. ENABLE_SIGNING=' + flag, async t=>{
    const signing=flag!=='0';
    const app=createApp({env:{AI_OFFLINE:'1',ENABLE_SIGNING:flag},dbPath:':memory:',smtp:null});
    app.listen(0,'127.0.0.1');
    await once(app,'listening');
    t.after(()=>new Promise(resolve=>app.close(resolve)));
    const read=path=>fetch('http://127.0.0.1:'+app.address().port+path);
    assert.equal((await (await read('/api/session')).json()).signing,signing);
    const page=await read('/sign');
    assert.equal(page.status,signing?200:404);
    const script=await read('/vendor/cadesplugin_api.js');
    assert.equal(script.status,signing?200:404);
    if(!signing)return;
    assert.match(page.headers.get('content-security-policy'),/connect-src 'none'/);
    const hash=createHash('sha384').update(new Uint8Array(await script.arrayBuffer())).digest('base64');
    const loader=await (await read('/cades.js')).text();
    assert.ok(loader.includes('sha384-'+hash),'Проверьте точные байты скрипта КриптоПро и переводы строк.');
  });
}
