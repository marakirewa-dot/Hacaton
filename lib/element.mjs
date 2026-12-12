import {randomUUID} from 'node:crypto';
import {fieldNames,say} from './dialogue.mjs';
import {findMatches,importBrief,newInterview} from './interview.mjs';
import {validAddress} from './site-mail.mjs';
import {fail} from './deal-files.mjs';

const brief={
  "problem": "Покупатели интернет-магазина часто спрашивают, сколько стоит доставка и как вернуть товар. Операторы вручную ищут ответы в инструкциях. Нужен помощник, который отвечает по базе знаний и даёт ссылку на нужный пункт.",
  "business": "Интернет-магазин товаров для дома, Краснодар",
  "goal": "По восьми типовым вопросам дать верный ответ со ссылкой на правило. Ещё два вопроса без ответа в инструкциях передать оператору, не придумывая условий.",
  "tools": "Правила доставки и возврата, таблица тарифов и десять обезличенных вопросов покупателей.",
  "timing": "Согласовать на первой встрече"
};
export const elementText=`Демонстрационное ТЗ для «Пятого Элемента»
Помощник по доставке и возвратам

Заказчик — интернет-магазин товаров для дома в Краснодаре. Пример вымышленный.

Задача
Покупатели спрашивают о цене доставки и правилах возврата. Сейчас оператор каждый раз ищет ответ вручную. Нужен помощник, который отвечает по инструкциям магазина и приводит ссылку на конкретный пункт.

Что проверить
Для пилота предлагаем взять правила доставки и возврата, таблицу тарифов и 10 обезличенных вопросов. Если сведений недостаточно, помощник должен передать вопрос оператору вместе с контекстом.

Критерий успеха
8 из 8 типовых вопросов получают верный ответ со ссылкой. Оба вопроса вне инструкций переданы оператору без выдуманных условий.

Первый шаг
Уточните, какие материалы вам нужны для оценки, и предложите время короткой встречи. Бюджет и сроки обсудим после уточнения задачи.`;

// Prepared only from an authenticated administrator session. Public leads never supply a recipient.
export function elementPilot(db){
  db.exec('CREATE TABLE IF NOT EXISTS partner_mailboxes (company TEXT PRIMARY KEY, address TEXT NOT NULL, version TEXT NOT NULL)');
  const route=company=>db.prepare('SELECT * FROM partner_mailboxes WHERE company=?').get(company);
  const routes=()=>db.prepare('SELECT company,address FROM partner_mailboxes').all();
  function configure(company,address){
    if(typeof address!=='string')fail(422,'Проверьте адрес.');
    address=address.trim();
    if(!address)db.prepare('DELETE FROM partner_mailboxes WHERE company=?').run(company);
    else{
      if(!validAddress(address)||/^(sales|info)@rtyujbvb\.ru$/i.test(address))
        fail(422,'Укажите рабочую почту партнёра.');
      db.prepare('INSERT OR REPLACE INTO partner_mailboxes VALUES(?,?,?)').run(company,address,randomUUID());
    }
    return routes();
  }
  db.exec(`CREATE TABLE IF NOT EXISTS element_drafts (
    chat TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    ticket TEXT NOT NULL, address TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS element_invitations (
    deal TEXT PRIMARY KEY REFERENCES deals(id) ON DELETE CASCADE, address TEXT NOT NULL);`);
  const draft=db.prepare('SELECT * FROM element_drafts WHERE chat=?');
  const destination=db.prepare('SELECT address FROM element_invitations WHERE deal=?');
  function prepare(req,res,accounts,address){
    address=typeof address==='string'?address.trim():'';
    if(!validAddress(address)||/^(sales|info)@rtyujbvb\.ru$/i.test(address))
      fail(422,'Укажите один рабочий адрес представителя «Пятого Элемента».');
    const state={...newInterview(),language:'ru',guided:true,mode:'script'};
    const lines=Object.entries(fieldNames('ru')).map(([k,v])=>v+' — '+(brief[k]||say('ru','unknown')));
    const input=[say('ru','title'),...lines].join('\n');
    if(!importBrief(state,input,{editing:true})||!findMatches(state).some(m=>m.id==='m11'&&m.name==='Пятый Элемент'))
      fail(409,'Проверка подбора не пройдена. Проверьте карточку «Пятый Элемент».');
    state.revision=1;
    const prior=accounts.read(req);
    const {chat}=prior?accounts.changeChat(prior,null,false):accounts.start(req,res,false);
    const ticket=randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try{
      if(!db.prepare('UPDATE sessions SET revision=1,state=?,touched=? WHERE id=? AND revision=0')
        .run(JSON.stringify(state),Date.now(),chat).changes)fail(409,'Откройте новый диалог.');
      db.prepare('DELETE FROM element_drafts WHERE expires<=?').run(Date.now());
      db.prepare('INSERT INTO element_drafts VALUES(?,?,?,?)').run(chat,ticket,address,Date.now()+8*3600000);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
    return {chatId:chat};
  }
  function preview(chat){
    const row=draft.get(chat);
    return row?{ticket:row.ticket,text:elementText,expired:row.expires<=Date.now()}:null;
  }
  function bind(chat,id,body,authorized){
    const row=draft.get(chat);
    if(!row&&!authorized&&!body.elementTicket){
      const partner=route(body.companyId);
      if(!partner&&!body.partnerVersion)return;
      if(!partner||partner.version!==body.partnerVersion||body.partnerConsent!==true)
        fail(409,'Изменились условия передачи ТЗ. Откройте заявку ещё раз.');
      db.prepare('INSERT INTO element_invitations VALUES(?,?)').run(id,partner.address);
      return;
    }
    if(!authorized||body.companyId!=='m11'||!row||row.expires<=Date.now()||
       row.ticket!==body.elementTicket||body.partnerConsent!==true)
      fail(409,'Откройте ТЗ заново в разделе «Пятый Элемент» панели управления.');
    db.prepare('INSERT INTO element_invitations VALUES(?,?)').run(id,row.address);
    db.prepare('DELETE FROM element_drafts WHERE chat=?').run(chat);
  }
  return {prepare,preview,bind,route,routes,configure,invited:id=>!!destination.get(id)};
}
