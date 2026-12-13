import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server.mjs';
import {newInterview,publicInterview,refreshEmptySelection,showMatches,importBrief,labels,unknown} from '../lib/interview.mjs';
import {intakeTurn,amendResults,serviceReply} from '../lib/router.mjs';
import {contactsFrom} from '../lib/leads.mjs';
import {dialogueContext} from '../lib/context.mjs';
import {validateExtraction} from '../lib/yandex.mjs';

const original={problem:'Куда-то уходят деньги. Не понимаю куда',business:'Мастерская сувенирной продукции',
  goal:unknown,tools:'1С',budget:unknown,timing:'В этом квартале'};
const copy=b=>['Бриф на подбор исполнителя','',...Object.entries(labels).map(([field,label])=>label+' — '+(b[field]||unknown))].join('\n');
const session=()=>({...newInterview(),language:'ru',guided:true});
const output=(overrides={})=>({facts:Object.fromEntries(Object.keys(labels).map(k=>[k,''])),field:'explore',needs:[],reply:'',question:'',options:[],...overrides});
const mock=(answer,log)=>async (_,options)=>{
  const body=JSON.parse(options.body);
  const input=JSON.parse(body.input);
  assert.equal(body.store,false);
  assert.equal(body.tools,undefined);
  log.push(input);
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',
    content:[{type:'output_text',text:JSON.stringify(answer)}]}]});
};
const cloud={key:'fake',folder:'test',model:'deepseek-v4.1-flash'};

test('Импорт нерешённой задачи возобновляет разбор, включая копию с переносами строк',async()=>{
  for(const text of [copy(original),copy(original).replaceAll('\n','\\\n')]){
    const s=session();
    assert.equal(importBrief(s,text),true);
    assert.equal(s.stage,'intake');
    assert.equal(publicInterview(s).canMatch,false);
    assert.equal(s.brief.budget,undefined);
    assert.equal(s.brief.goal,undefined);
    assert.equal(s.brief.timing,original.timing);
    assert.match(s.messages.at(-1).text,/сувенир/);
    assert.match(s.messages.at(-1).text,/1С/);
    await intakeTurn({},s,s.choices[0].text);
    assert.match(s.messages.at(-1).text,/кружек/);
    await intakeTurn({},s,'Вижу только общую сумму');
    assert.equal(publicInterview(s).canMatch,true);
    assert.equal(s.brief.goal,undefined);
    await intakeTurn({},s,'Да, подберите исполнителя');
    assert.match(s.brief.goal,/заказа/);
    assert.equal(s.stage,'results');
    const card=publicInterview(s).matches[0];
    assert.equal(card.id,'m10');
    assert.equal(card.score,null);
    assert.equal(card.criteria[0].partial,true);
    assert.match(card.verifyPoints[0],/заказе/);
    const resumed=session();
    importBrief(resumed,copy(s.brief));
    assert.equal(publicInterview(resumed).matches[0].id,'m10');
    assert.equal(await amendResults({},s,'Бюджет до 50000 рублей'),true);
    assert.equal(publicInterview(s).matches[0].id,'m10');
  }
});

test('Старый пустой результат восстанавливается один раз, история сохраняется',async()=>{
  const s={...session(),stage:'results',field:null,brief:{...original},messages:[{role:'user',text:original.problem},{role:'assistant',text:'Уточните задачу.'}]};
  refreshEmptySelection(s);
  refreshEmptySelection(s);
  assert.equal(s.messages.length,3);
  assert.equal(s.stage,'intake');
  assert.equal(s.messages[0].text,original.problem);
  await intakeTurn({},s,'На счёте меньше, чем ожидали');
  assert.match(s.messages.at(-1).text,/поступления/);
  assert.doesNotMatch(s.messages.at(-1).text,/бюджет|сроки/);
});

test('Печать на заказ описывает бизнес. Просьба показать самостоятельную проверку не запускает подбор',async()=>{
  const s=session();
  importBrief(s,copy({...original,business:'Небольшая мастерская сувениров с печатью на заказ'}));
  assert.equal(s.inquiry.focus,undefined);
  assert.match(s.pendingQuestion,/или когда смотрите остаток/);
  await intakeTurn({},s,'Сколько остаётся с каждого заказа?');
  await intakeTurn({},s,'Как мне самому это проверить?');
  assert.equal(s.stage,'intake');
  assert.equal(publicInterview(s).canMatch,false);
  assert.doesNotMatch(s.pendingQuestion,/подобрать|исполнител/iu);
  assert.ok(s.choices.every(c=>!c.text.includes('исполнителя')));
  await intakeTurn({},s,'Теперь подберите исполнителя');
  assert.equal(publicInterview(s).matches[0].id,'m10');
});

test('Неопределённость меняет вопрос, ответ 1С сохраняется как инструмент',async()=>{
  const s=session();
  const questions=new Set();
  for(const text of [original.problem,'Мы продаём сувениры','Не знаю','1С','Пока не знаю']){
    await intakeTurn({},s,text);
    assert.equal(s.stage,'intake');
    assert.doesNotMatch(s.messages.at(-1).text,/бюджет|срок|исполнител[еья]м|на запуск/iu);
    questions.add(s.pendingQuestion);
  }
  assert.ok(questions.size>=4);
  assert.equal(s.brief.problem,original.problem);
  assert.match(s.brief.business,/сувенир/);
  assert.equal(s.brief.tools,'1С');
  assert.equal(s.brief.budget,undefined);
});

test('Причина не угадывается по 1С. Смена цели не оставляет прежнюю карточку',async()=>{
  const s=session();
  importBrief(s,copy(original));
  await intakeTurn({},s,'Неясно, сколько остаётся с заказа');
  await intakeTurn({},s,'Отчёт собирать не нужно, в 1С всё есть');
  assert.equal(s.inquiry.focus,'order');
  await intakeTurn({},s,'Новая задача, нужно принимать входящие звонки');
  assert.equal(s.inquiry,undefined);
  showMatches(s);
  assert.equal(s.stage,'intake');
  for(const answer of ['Записывать клиентов','В программе записи','Звоним в ответ позже','Клиника','Пока не знаю','Пока без суммы и даты'])await intakeTurn({},s,answer);
  showMatches(s);
  assert.equal(publicInterview(s).matches[0].id,'m3');
});

test('Ранняя подсказка модели не пропускает обсуждение реального процесса и результата',async()=>{
  const s=session(),log=[];
  const message='В магазине сообщения от покупателей остаются без ответа в чате';
  const first=output({needs:[{id:'messages',quote:'сообщения от покупателей остаются без ответа в чате'}],
    question:'Когда клиентам приходится ждать дольше всего?',options:['После закрытия','В выходные'],
    reply:'Попробуйте отделить типовые вопросы от случаев, когда нужен продавец. Так станет видно, где поможет автоматический ответ.'});
  first.facts.problem=message;
  await intakeTurn(cloud,s,message,mock(first,log));
  assert.equal(s.mode,'yandex');
  assert.equal(s.pendingQuestion,first.question);
  assert.ok(s.messages.at(-1).text.includes(first.reply));
  const history=structuredClone(s.messages);
  const second=output({field:'suggest',question:'Показать подходящих исполнителей?',
    reply:'Возьмите вечернюю переписку и проверьте, где хватило бы ответа по прайсу. Сложные случаи можно передать продавцу.'});
  await intakeTurn(cloud,s,'После закрытия',mock(second,log));
  assert.equal(s.mode,'yandex');
  assert.deepEqual(log[1].recentMessages,history);
  assert.equal(log[1].pendingQuestion,first.question);
  assert.equal(log[1].conversation,'guided');
  assert.equal(s.decision,false);
  assert.equal(publicInterview(s).canMatch,false);
  assert.doesNotMatch(s.pendingQuestion,/подходящих исполнителей/);
  assert.equal(log.length,2);
  for(const answer of ['На сайте','Вручную отвечаем в начале следующей смены','Пока не знаю','Получать ответ по прайсу после закрытия','Пока без суммы и даты','Показать варианты'])await intakeTurn({},s,answer);
  assert.equal(s.stage,'results');
  assert.equal(publicInterview(s).matches[0].id,'m11');
  assert.equal(s.brief.budget,undefined);
  assert.equal(s.brief.timing,undefined);
});

test('Цитата для рабочей гипотезы обязательна, а контакты и выдумки модели отбрасываются',async()=>{
  const s=session(),log=[];
  importBrief(s,copy(original));
  const text='С каждой партией работаем много, а в итоге выходим в ноль';
  const bad=output({focus:'costs',focusQuote:'непонятные платежи',question:'Как вас зовут?',reply:'Сообщите ваш телефон для консультации.'});
  const result=validateExtraction(bad,text,'ru',true);
  assert.equal(result.focus,undefined);
  assert.equal(result.reply,'');
  assert.equal(result.question,'');
  const good=output({focus:'order',focusQuote:'в итоге выходим в ноль',
    reply:'Возьмите одну партию и проверьте, учли ли вы нанесение логотипа и упаковку. Эти расходы могут попасть в общий итог за месяц.',
    question:'Печать вы делаете сами или заказываете на стороне?'});
  await intakeTurn(cloud,s,text,mock(good,log));
  assert.equal(s.inquiry.focus,'order');
  assert.equal(s.pendingQuestion,good.question);
  assert.ok(s.messages.at(-1).text.includes(good.reply));
  assert.equal(dialogueContext(s).investigation.evidence,text);
  const offTopic=output({field:'budget',question:'Какой бюджет планируете выделить на внедрение?'});
  await intakeTurn(cloud,s,'Сами',mock(offTopic,log));
  assert.doesNotMatch(s.messages.at(-1).text,/бюджет/iu);
});

test('Обратный звонок доступен после выбора, только с согласием, без почты и передачи данных модели',async t=>{
  const requests=[];
  const app=createApp({env:{YANDEX_API_KEY:'fake',YANDEX_FOLDER_ID:'test'},dbPath:':memory:',smtp:null,
    cloudFetch:mock(output(),requests)});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const origin='http://127.0.0.1:'+app.address().port;
  const r=await fetch(origin+'/api/session');
  const cookie=r.headers.get('set-cookie').split(';')[0];
  let state=await r.json();
  async function send(api,data,status=200){
    const res=await fetch(origin+'/api/'+api,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
      body:JSON.stringify({...data,revision:state.revision,requestId:randomUUID(),dialogue:'guided',chatId:state.chatId})});
    assert.equal(res.status,status);
    if(status===200)state=await res.json();
  }
  const callback={name:'Тест',phone:'+7 900 000-00-00',contactMethod:'phone',companyId:'m3'};
  await send('leads',{...callback,consent:true},400);
  await send('turn',{action:'say',text:copy({problem:'Пропускаем звонки',goal:'Принимать входящие звонки'})});
  await send('turn',{action:'consult',text:'Хочу, чтобы мне перезвонили'});
  assert.equal(state.offerCall,'m3');
  assert.deepEqual(state.receipts,[]);
  await send('leads',callback,422);
  await send('leads',{...callback,consent:true});
  assert.equal(state.receipts.length,1);
  assert.equal(requests.length,0);
  assert.doesNotMatch(JSON.stringify(state.messages),/900|Тест/);
  assert.throws(()=>contactsFrom({...callback,contactMethod:'email',consent:true}));
  assert.throws(()=>contactsFrom({...callback,phone:'123',consent:true}));
  assert.equal(serviceReply(session(),'Хочу, чтобы мне перезвонили'),'');
});
