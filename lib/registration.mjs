import {createHmac, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {validAddress} from './site-mail.mjs';

const fail = (status,message) => { throw Object.assign(new Error(message), {status}); };
const minute = 60_000;
const stale = () => fail(422,'Запросите новый код и введите его в этом же браузере.');

// One instance per server. A restart invalidates pending challenges, never accounts.
export function createRegistrationCodes(send, now = Date.now) {
  const key = randomBytes(32);
  const pending = new Map(), limits = new Map();
  const digest = (token,email,code) => createHmac('sha256',key)
    .update(JSON.stringify([token,email,code])).digest();

  function reserve(token,email,ip,time) {
    for (const [k,v] of limits) if (v.until<=time) limits.delete(k);
    for (const [k,v] of pending) if (v.until<=time) pending.delete(k);
    const rules = [['all',60,minute],['ip:'+ip,15,10*minute],
      ['session:'+token,1,minute],['email:'+email,1,minute],['hour:'+email,5,60*minute]];
    for (const [id,max] of rules) {
      const bucket=limits.get(id);
      if (bucket?.count>=max) {
        const seconds=Math.ceil((bucket.until-time)/1000);
        fail(429,'Слишком много запросов. Повторите через '+seconds+' с.');
      }
    }
    for (const [id,,period] of rules) {
      const bucket=limits.get(id) || {count:0,until:time+period};
      bucket.count++;
      limits.set(id,bucket);
    }
  }

  async function request(token,email,ip) {
    if (!validAddress(email)) fail(422,'Проверьте адрес почты.');
    const time=now();
    reserve(token,email,ip,time);
    const code=String(randomInt(1000000)).padStart(6,'0');
    try {
      await send(email,code);
    } catch {
      fail(503,'Не удалось отправить код. Повторите через минуту. Если ошибка повторится, сообщите администратору.');
    }
    pending.set(token,{email,hash:digest(token,email,code),left:5,until:now()+10*minute});
    return {sent:true,retryAfter:60};
  }

  function consume(token,email,code) {
    const item=pending.get(token);
    if (!item || item.email!==email || item.until<=now()) stale();
    if (typeof code!=='string' || !/^\d{6}$/.test(code)) fail(422,'Введите шесть цифр из письма.');
    if (!timingSafeEqual(item.hash,digest(token,email,code))) {
      if (--item.left===0) {
        pending.delete(token);
        fail(422,'Попытки закончились. Запросите новый код.');
      }
      fail(422,'Код не подошёл. Осталось попыток — '+item.left+'.');
    }
    pending.delete(token);
  }
  return {request,consume};
}
