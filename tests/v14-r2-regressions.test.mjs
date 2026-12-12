import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {advise} from '../lib/advisor.mjs';
import {localizedMatches} from '../lib/dialogue.mjs';
import {applyAnswer, findMatches, labels, newInterview} from '../lib/interview.mjs';
import {validateExtraction} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

const settings={key:'synthetic',folder:'synthetic',model:'deepseek-v4.1-flash'};
const response = text => Response.json({status:'completed',output:[{
  type:'message',role:'assistant',content:[{type:'output_text',text}],
}]});
const extraction = (message, needs) => ({
  facts:Object.fromEntries(Object.keys(labels).map(field=>[field,field==='problem'?message:''])),
  needs:needs.map(([id,quote])=>({id,quote})), field:'business', question:'', options:[], reply:'',
});
const criterionSystems = state => [...new Set(findMatches(state)
  .flatMap(card=>card.criteria.map(criterion=>criterion.system).filter(Boolean)))];
function firstTurn(message, language, needs) {
  const state=newInterview();
  state.language=language;
  const model=needs ? validateExtraction(extraction(message,needs),message,language) : null;
  applyAnswer(state,message,model);
  return {state,model};
}

test('Отдельное предложение о действующей CRM не подтверждает заказ по CRM',()=>{
  const message='Our team already has a CRM. However, we need inventory management at the second shop.';
  const {state,model}=firstTurn(message,'en',[['stock','inventory management'],['crm','CRM']]);
  assert.deepEqual(model.needs,['stock']);
  assert.deepEqual(state.needs,['stock']);
  assert.ok(findMatches(state).length);
  assert.ok(!criterionSystems(state).includes('CRM'));

  const background=firstTurn('We already have a CRM and a website. We need inventory management.','en',[
    ['stock','inventory management'],['web','a website'],
  ]);
  assert.deepEqual(background.model.needs,['stock']);
  assert.deepEqual(background.state.needs,['stock']);

  const linked=firstTurn('Our team already has a CRM. We need inventory management integrated with our CRM.','en').state;
  assert.ok(linked.needs.includes('stock'));
  assert.ok(criterionSystems(linked).includes('CRM'));
});

for (const [language,message,primary] of [
  ['ru','Для спортивного клуба нужны онлайн-запись плюс учёт остатков товаров в магазине при клубе.',['booking','онлайн-запись']],
  ['en','We need inventory management as well as online booking for the studio. However, each team needs its own view.',['stock','inventory management']],
]) {
  test('Самостоятельная цель в перечислении дополняет верный ответ модели · '+language,()=>{
    const local=firstTurn(message,language).state;
    const {state,model}=firstTurn(message,language,[primary,['network',primary[1]]]);
    assert.deepEqual(model.needs,[primary[0]]);
    assert.deepEqual(local.needs,['stock','booking']);
    assert.deepEqual(state.needs,local.needs);
  });
}

test('Отказ от установки CRM исключает критерий, явные интеграции сохраняются',()=>{
  const message='Dans notre boutique de jeux de société, on reçoit beaucoup de messages Instagram sur l’âge conseillé et les jeux encore disponibles. Un assistant pourrait répondre aux questions simples et passer les autres à la boutique. On continue de décrocher nous-mêmes et on ne veut pas installer de CRM.';
  const {state,model}=firstTurn(message,'fr',[['messages','répondre aux questions simples'],['crm','installer de CRM']]);
  assert.ok(!model.needs.includes('crm'));
  assert.deepEqual(state.needs,['messages']);
  assert.ok(findMatches(state).length);
  assert.ok(!criterionSystems(state).includes('CRM'));

  const linked=firstTurn('Il faut répondre aux messages de clients dans Telegram et transmettre les demandes à notre amoCRM. On ne veut pas installer WhatsApp.','fr').state;
  assert.ok(linked.needs.includes('messages'));
  assert.ok(criterionSystems(linked).includes('Telegram'));
  assert.ok(criterionSystems(linked).includes('amoCRM'));
  assert.ok(!criterionSystems(linked).includes('WhatsApp'));
});

test('Корректный по форме план с отвергнутым переносом заменяется резервом',async()=>{
  const {state}=firstTurn('Нужно разбирать PDF из электронной почты. Перенос в учёт исключён. Без 1С.','ru');
  const draft='1. Подготовьте тестовое письмо с вложением.\n2. Проверьте перенос данных из документа в учётную систему.\n3. Бухгалтер сверит данные с оригиналом.';
  const denied=await advise(settings,state,'Как проверить?',true,async()=>response(draft));
  assert.equal(denied.mode,'fallback');
  assert.match(denied.text,/из тестового письма/u);
  assert.doesNotMatch(denied.text,/перенос|в уч[её]т|1С/iu);

  const accepted='1. Подготовьте накладную из тестового письма.\n2. Проверьте перенос полей из накладной в 1С.\n3. Сравните результат с оригиналом.';
  const allowedState=firstTurn('Нужно переносить накладные из электронной почты в 1С.','ru').state;
  const allowed=await advise(settings,allowedState,'Как проверить?',true,async()=>response(accepted));
  assert.equal(allowed.mode,'yandex');
});

test('Интернет-магазин задаёт сферу, а исходящий звонок подтверждает заказ',async()=>{
  const message='В интернет-магазине запчастей нужен исходящий обзвон клиентов для подтверждения существующих заказов и уточнения адреса доставки. Входящие звонки не нужны.';
  const {state,model}=firstTurn(message,'ru',[
    ['voice','исходящий обзвон клиентов для подтверждения существующих заказов'],['web','интернет-магазине запчастей'],
  ]);
  assert.deepEqual(model.needs,['voice']);
  assert.deepEqual(state.needs,['voice']);
  const cards=findMatches(state);
  assert.equal(cards[0].id,'m3');
  assert.match(cards[0].verifyPoints.join(' '),/статуса уже оформленного заказа/u);
  assert.match(localizedMatches({language:'es'},cards)[0].verifyPoints.join(' '),/pedido existente/u);
  const bad='Попросите записать клиента на свободное время и показать расписание.';
  const result=await advise(settings,state,'Что спросить у исполнителя?',false,async()=>response(bad));
  assert.equal(result.mode,'fallback');
  assert.match(result.text,/подтверждения заказа/u);
  assert.doesNotMatch(result.text,/свободное время|записать|запись на/iu);

  const online=firstTurn('В интернет-магазине запчастей нужен личный кабинет покупателя.','ru').state;
  assert.deepEqual(online.needs,['web']);
  const refused=firstTurn('В интернет-магазине запчастей не нужен новый сайт. Нужен исходящий обзвон.','ru',[
    ['web','нужен новый сайт'],['voice','исходящий обзвон'],
  ]);
  assert.deepEqual(refused.model.needs,['voice']);
  assert.deepEqual(refused.state.needs,['voice']);
});

test('Исправный сайт и исключённое приложение не становятся заказом при потере звонков',()=>{
  const message='У нас сеть шиномонтажей: сайт уже работает хорошо, мобильное приложение в проект не включаем, а вот входящие звонки в сезон теряем и клиенты не могут записаться.';
  const {state,model}=firstTurn(message,'ru',[
    ['web','сайт'],['mobile','мобильное приложение'],['voice','входящие звонки в сезон теряем'],
  ]);
  assert.deepEqual(model.needs,['voice']);
  assert.deepEqual(state.needs,['voice']);
  assert.ok(!criterionSystems(state).includes('Сайт'));
});

test('Исправная почтовая доставка не запускает уточнение вместо подбора для Telegram',async t=>{
  const app=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null,
    cloudFetch:()=>assert.fail('provider call')});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const origin='http://127.0.0.1:'+app.address().port;
  const initial=await fetch(origin+'/api/session');
  const cookie=initial.headers.get('set-cookie').split(';',1)[0];
  const headers={origin,cookie,'content-type':'application/json'};
  let state=await initial.json();
  async function turn(action,text='') {
    const reply=await fetch(origin+'/api/turn',{method:'POST',headers,body:JSON.stringify({
      chatId:state.chatId,revision:state.revision,requestId:randomUUID(),language:'es',action,text,
    })});
    assert.equal(reply.status,200);
    state=await reply.json();
    assert.deepEqual(state.receipts,[]);
  }
  await turn('say','El correo llega sin problemas, pero necesitamos responder mensajes de clientes en Telegram las 24 horas.');
  assert.deepEqual(state.topicIds,['messages']);
  assert.ok(state.canMatch);
  await turn('match');
  assert.equal(state.stage,'results');
  assert.ok(state.matches.some(card=>card.criteria.some(criterion=>criterion.system==='Telegram')));
});
