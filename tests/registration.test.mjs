import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createRegistrationCodes} from '../lib/registration.mjs';
import {mailTransport} from '../lib/site-mail.mjs';
import {createApp} from '../server.mjs';

const email='visitor@example.com';
test('Код одноразовый, ограничен по времени, сессии, адресу, отправкам и попыткам',async()=>{
  let t=1000, code;
  const codes=createRegistrationCodes(async (to,value)=>{code=value;},()=>t);
  await codes.request('first',email,'local');
  assert.match(code,/^\d{6}$/);
  assert.throws(()=>codes.consume('other',email,code),{status:422});
  assert.throws(()=>codes.consume('first','other@example.com',code),{status:422});
  await assert.rejects(codes.request('next',email,'other'),{status:429});
  const wrong=code==='000000'?'111111':'000000';
  for(let i=0;i<5;i++) assert.throws(()=>codes.consume('first',email,wrong),{status:422});
  assert.throws(()=>codes.consume('first',email,code),{status:422});
  t+=60000;
  await codes.request('first',email,'local');
  t+=600000;
  assert.throws(()=>codes.consume('first',email,code),{status:422});
  await codes.request('first',email,'local');
  codes.consume('first',email,code);
  assert.throws(()=>codes.consume('first',email,code),{status:422});
});

test('До подтверждения гость остаётся гостем. Регистрация сохраняет чат, код не возвращается в API',async t=>{
  let code;
  const app=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null,
    registrationSender:async(to,value)=>{ assert.equal(to,email); code=value; }});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(done=>app.close(done)));
  const origin='http://127.0.0.1:'+app.address().port;
  const first=await fetch(origin+'/api/session');
  const cookie=first.headers.get('set-cookie').split(';')[0];
  const guest=await first.json();
  assert.equal(guest.site.brandTitle,'Связка');
  assert.equal(guest.site.brandSub,'Бизнес-ассистент');
  assert.deepEqual(guest.notifications,[]);
  assert.equal(guest.signing,true);
  assert.equal((await fetch(origin+'/sign')).status,200);
  const post=async(path,data,status)=>{
    const res=await fetch(origin+'/api/account/'+path,{method:'POST',
      headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(data)});
    const result=await res.json();
    assert.equal(res.status,status,result.error);
    return result;
  };
  const form={email,password:'test-password-only'};
  await post('register',form,422);
  assert.deepEqual(await post('request-code',{email},200),{sent:true,retryAfter:60});
  assert.match(code,/^\d{6}$/);
  await post('login',form,401);
  assert.equal((await (await fetch(origin+'/api/session',{headers:{cookie}})).json()).account.guest,true);
  const user=await post('register',{...form,code},200);
  assert.equal(user.chatId,guest.chatId);
  assert.equal(user.account.email,email);
});

test('Код отправляется через SMTP ящика без сохранения копии по IMAP',async()=>{
  let message,closed=false;
  const mail=mailTransport({provider:'regru',address:'site@example.com',password:'fake'},
    {smtp:()=>({sendMail:async m=>{message=m;return {accepted:[email]};},close(){closed=true;}}),
     imap:()=>assert.fail('IMAP не требуется')});
  await mail.sendCode(email,'003402');
  assert.equal(message.from.address,'site@example.com');
  assert.equal(message.to,email);
  assert.match(message.text,/003402/);
  assert.ok(closed);
});

test('Ошибка отправки не раскрывает детали и не разрешает создание аккаунта',async()=>{
  let code;
  const codes=createRegistrationCodes(async(to,value)=>{code=value; throw Error('SMTP password');});
  await assert.rejects(codes.request('session',email,'ip'),e=>e.status===503&&!e.message.includes('password'));
  assert.throws(()=>codes.consume('session',email,code),{status:422});
});

test('Уведомления о заявках доступны владельцу чата, без контактов, даже после начала нового чата',async t=>{
  const app=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(done=>app.close(done)));
  const origin='http://127.0.0.1:'+app.address().port;
  const init=await fetch(origin+'/api/session');
  const cookie=init.headers.get('set-cookie').split(';')[0];
  let state=await init.json();
  async function post(path,data) {
    const res=await fetch(origin+'/api/'+path,{method:'POST',
      headers:{cookie,origin,'content-type':'application/json'},
      body:JSON.stringify({chatId:state.chatId,revision:state.revision,...data})});
    state=await res.json();
    assert.equal(res.status,200,state.error);
  }
  await post('turn',{action:'say',text:'Никто не берёт трубку',requestId:'notice-test-1'});
  if(state.stage==='intake') await post('turn',{action:'match',requestId:'notice-test-2'});
  const company=state.matches[0];
  await post('leads',{companyId:company.id,contactMethod:'phone',phone:'+70000000000',name:'Тест',consent:true});
  const notice={id:state.receipts[0].id,status:state.receipts[0].status,name:company.name};
  assert.deepEqual(state.notifications,[notice]);
  await post('new',{});
  assert.deepEqual(state.notifications,[notice]);
  const other=await (await fetch(origin+'/api/session')).json();
  assert.deepEqual(other.notifications,[]);
});
