import test from 'node:test';
import assert from 'node:assert/strict';
import {eligible,sensitive,initializeRefs} from '../scripts/sync-github.mjs';

test('В синхронизацию входят исходники, приватные данные и результаты запусков остаются локально',()=>{
  for(const name of ['server.mjs','lib/chat.mjs','tests/dialogue.test.mjs','public/index.html','docs/GITHUB.md'])
    assert.ok(eligible(name,false),name);
  for(const name of ['.env','.env.production','.local/settings.json','data/test-partner.json','public/uploads/client.js',
    'docs/private/letter.md','deploy/secrets.env','lib/api-key.pem','node_modules/lib/main.js','db.sqlite','outputs/customer.md',
    'public/.env.js','tmp/report.html','scripts/token.js','tests/credentials.ts','.github/workflows/publish.yml'])
    assert.equal(eligible(name,true),false,name);
  assert.equal(eligible('data/client.json',false),false);
  assert.equal(eligible('data/service-prices.json',true),true);
});

test('Синхронизация останавливается при признаках ключа или пароля без записи значения в лог',()=>{
  for(const line of ['sk-'+'x'.repeat(29),'-----BEGIN '+'PRIVATE KEY-----','pass'+'word="secret123"',
    ['https','//name','pw@example.invalid'].join(':'),'#access='+'z'.repeat(25)])
    assert.ok(sensitive(line));
  assert.equal(sensitive('const password = process.env.PASSWORD'),false);
});

test('Первый запуск создаёт обе ссылки одной операцией и не перезаписывает историю',()=>{
  const id='a'.repeat(40);
  const sid='refs/svyazka/snapshots',pid='refs/svyazka/published';
  let local='',head=id,changes='';
  const g=cmd=>({'for-each-ref':local,'ls-remote':id+'\trefs/heads/main\n','rev-parse':head,'merge-base':''})[cmd];
  const init=()=>initializeRefs(g,commands=>{changes+=commands});
  init();
  assert.equal(changes,'create '+sid+' '+id+'\ncreate '+pid+' '+id+'\n');
  changes='';head='b'.repeat(40);
  assert.throws(init,/first run/);
  local=sid+'\n'+pid;
  init();assert.equal(changes,'');
  local=sid;
  init();assert.equal(changes,'create '+pid+' '+id+'\n');
});
