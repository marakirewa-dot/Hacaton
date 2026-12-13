import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomBytes} from 'node:crypto';
import {createAdminMail,seal} from '../lib/admin-mail.mjs';

test('sent history merges pages, skips saved copies and keeps codes and access links private',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings(id TEXT PRIMARY KEY,payload TEXT)');
  const key=randomBytes(32);
  const env={MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:key.toString('hex')};
  const rows=Array.from({length:44},(_,i)=>({id:String(i),date:new Date(100000-i*1000)}));
  const mail=createAdminMail(db,env,()=>({}),null,account=>({
    verify:async()=>{},sendCode:async()=>{},send:async b=>({accepted:true,saved:b.to==='saved@example.org'}),
    list:async(folder,offset=0,limit=20)=>account.address.startsWith('sales@')?{total:0,letters:[]}:
      {total:rows.length,letters:rows.slice(offset,offset+limit)},
    read:async()=>({from:env.MAILBOX_ADDRESS,text:'https://rtyujbvb.ru/manager#access=secret'})
  }));
  await mail('connect',{provider:'regru',password:'fake'});
  await assert.rejects(mail('list',{folder:'salesInbox'}));
  db.prepare('INSERT INTO settings VALUES(?,?)').run('sales_mail',seal({address:'sales@rtyujbvb.ru',provider:'regru',password:'fake'},key));
  assert.equal((await mail('list',{folder:'salesInbox'})).total,0);
  assert.doesNotMatch(JSON.stringify(await mail('read',{folder:'salesInbox',id:'1-1'})),/secret/);
  await mail('send',{requestId:randomUUID(),to:'saved@example.org',subject:'saved'});
  for(let i=0;i<32;i++){
    await mail.sendCode('a@example.org','123456');
    db.prepare('UPDATE sent_history SET stamp=? WHERE id=?').run(101500-i*2000,i+1);
  }
  const all=[];
  for(const offset of [0,20,40,60,80]){
    const page=await mail('list',{folder:'sent',offset});
    assert.equal(page.total,76);
    all.push(...page.letters);
  }
  assert.equal(new Set(all.map(r=>r.id)).size,76);
  assert.equal(all.length,76);
  assert.ok(all.every((r,i)=>!i || +new Date(r.date)<=+new Date(all[i-1].date)));
  const receipt=await mail('read',{folder:'sent',id:'log-1'});
  assert.equal(receipt.message.to,'a@example.org');
  assert.doesNotMatch(JSON.stringify(receipt),/123456/);
  db.close();
});
