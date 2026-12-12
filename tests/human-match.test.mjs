import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {catalogInfo, detectTopics, industryLabel, members, rankCompanies, systemLabels} from '../lib/matching.mjs';
import {applyAnswer, findMatches, newInterview} from '../lib/interview.mjs';
import {createApp} from '../server.mjs';

const salon='Я работаю в салоне красоты. Клиенты пишут в Ватсап, хочется быстро отвечать и записывать их на процедуры в YCLIENTS.';
const files='Поставщики присылают счета и акты в PDF на почту. Хотим разбирать счета, накладные и отчёты и переносить данные в 1С.';

test('Салон с перепиской и записью получает объяснимые варианты с проверкой каналов',()=>{
  assert.equal(catalogInfo.memberCount,22);
  assert.equal(catalogInfo.profileCount,24);
  assert.equal(industryLabel(salon),'Салоны красоты');
  assert.deepEqual(detectTopics(salon),['messages','booking']);
  const cards=rankCompanies({problem:salon});
  const [first]=cards;
  assert.equal(first.id,'m11');
  assert.equal(first.fitLevel,'partial');
  assert.match(first.plainSummary,/вопросы клиентов/);
  assert.ok(first.whyList.includes('Ответы клиентам в переписке'));
  for (const name of ['WhatsApp','YCLIENTS']) {
    assert.equal(first.criteria.find(c=>c.system===name).met,false);
    assert.ok(first.verifyPoints.some(point=>point.includes(name)));
  }
  assert.ok(cards.every(c=>members.some(member=>member.id===c.id)));
  assert.ok(cards.every(c=>c.score===Math.round(100*c.earned/c.total) && c.fitLabel && c.task && 'proof' in c && 'rating' in c));
  const [webAndSales]=rankCompanies({problem:'Нужно сделать сайт и подключить Битрикс24 для учёта заявок'});
  assert.deepEqual(webAndSales.whyList,['Учёт заявок в CRM','Сайт или личный кабинет']);
});

test('Цветочный магазин, кофейня и клиника находят помощь с живым общением',()=>{
  const scenarios=[
    ['Цветочные магазины','У нас цветочный магазин, клиенты пишут в Telegram и соцсетях. Хотим собрать их заказы в одном месте.'],
    ['Кафе и рестораны','В кофейне нужен бот в Telegram, чтобы отвечать про меню и бронировать столики.'],
    ['Медицина','В клинике хотят, чтобы пациенты записывались через сайт и приходили напоминания в мессенджер.'],
  ];
  for (const [industry,problem] of scenarios) {
    assert.equal(industryLabel(problem),industry);
    assert.ok(detectTopics(problem).includes('messages'));
    assert.equal(rankCompanies({problem})[0].id,'m11');
  }
  assert.ok(detectTopics(scenarios[1][1]).includes('booking'));
  assert.ok(detectTopics(scenarios[2][1]).includes('booking'));
});

test('Счета, акты и PDF ведут к учёту в 1С с честным предупреждением о распознавании',()=>{
  assert.deepEqual(detectTopics(files),['documentData']);
  const [first]=rankCompanies({problem:files});
  assert.equal(first.id,'m10');
  assert.equal(first.fitLevel,'partial');
  assert.ok(first.criteria.some(c=>c.system==='1С' && c.met));
  assert.ok(first.criteria.some(c=>c.system==='Электронная почта'));
  assert.match(first.plainSummary,/прочитать ваши файлы/);
  assert.ok(first.verifyPoints.some(text=>/обезличенных файлов|обезличенных файлах/.test(text)));

  const procurement='Автоматизация закупок и сверка КП';
  assert.deepEqual(detectTopics(procurement),['documentData','procurement']);
  assert.ok(rankCompanies({problem:procurement})[0].criteria.some(c=>c.id==='procurement' && c.met));
  assert.equal(rankCompanies({problem:'Перенести данные из Excel в 1С'})[0].id,'m10');
});

test('Автоматизация бизнеса, круглосуточный помощник и MVP находят разные компетенции',()=>{
  for (const [problem,topic,name] of [
    ['Хочу автоматизировать бизнес-процессы небольшой клиники','automation','dk-ssbs'],
    ['Нужен ИИ-ассистент 24/7, чтобы отвечать на частые вопросы','knowledge','m11'],
    ['Хочу сделать MVP сервиса','build','dk-alpa'],
  ]) {
    assert.deepEqual(detectTopics(problem),[topic]);
    const [first]=rankCompanies({problem});
    assert.equal(first.id,name);
    if (topic==='knowledge') {
      assert.equal(first.criteria.find(c=>c.feature==='alwaysOn').met,false);
      assert.ok(first.verifyPoints.some(text=>text.includes('ночью')));
    }
  }
});

test('Новые разговорные направления и программы распознаются на пяти языках',()=>{
  for (const problem of [
    'We need a WhatsApp bot to reply to customers and book appointments at our beauty salon',
    'Wir brauchen einen WhatsApp-Bot zur Terminbuchung für unseren Friseursalon',
    'Notre salon de beauté veut répondre aux clients sur WhatsApp et prendre rendez-vous',
    'Queremos responder mensajes de clientes por WhatsApp y agendar citas en el salón de belleza',
  ]) {
    assert.deepEqual(detectTopics(problem),['messages','booking'],problem);
    assert.equal(rankCompanies({problem})[0].id,'m11',problem);
  }
  assert.ok(detectTopics('We need to extract invoice data from PDFs and import it into 1C').includes('documentData'));
  assert.deepEqual(new Set(systemLabels('1C Битрикс24 amoCRM Telegram WhatsApp YCLIENTS МойСклад Excel Google Таблицы почта телефония сайт')),
    new Set(['1С','Битрикс24','amoCRM','Telegram','WhatsApp','YCLIENTS','МойСклад','Excel','Google Таблицы','Электронная почта','Телефония','Сайт']));
});

test('Смежный опыт не заполняет защищённые пробелы, отказ учитывается и на следующем шаге',()=>{
  for (const problem of ['Химчистка штор','Надо настроить АТС, пропадают входящие звонки',
    'Письма теряются','Нужна общая очередь писем и назначение ответственных']) assert.deepEqual(rankCompanies({problem}),[],problem);
  assert.deepEqual(detectTopics('Нужен бот в Telegram. CRM уже есть, почта не нужна, работаем без 1С.'),['messages']);
  const germanMail='Wir wollen E-Mails ohne 1C durchsuchen';
  assert.deepEqual(detectTopics(germanMail),['mail']);
  assert.deepEqual(rankCompanies({problem:germanMail}).map(c=>c.id),['m11']);
  assert.deepEqual(detectTopics('Без 1С нужен бот в WhatsApp'),['messages']);
  const state=newInterview();
  applyAnswer(state,'В магазине хотим распознавать накладные в PDF и переносить их в 1С.');
  assert.equal(findMatches(state)[0].id,'m10');
  applyAnswer(state,'Без 1С. Сайт тоже не нужен.');
  assert.deepEqual(findMatches(state),[]);
});

test('Помощник предлагает новичку три ситуации и подбирает компании до вопросов о бюджете',async t=>{
  const server=createApp({env:{AI_OFFLINE:'1'},dbPath:':memory:',smtp:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(done=>server.close(done)));
  const origin='http://127.0.0.1:'+server.address().port;
  const session=await fetch(origin+'/api/session');
  const cookie=session.headers.get('set-cookie').split(';')[0];
  let state=await session.json();
  const turn=async (action,text='')=>{
    const response=await fetch(origin+'/api/turn',{method:'POST',
      headers:{cookie,origin,'content-type':'application/json'},
      body:JSON.stringify({action,text,revision:state.revision,requestId:randomUUID()})});
    assert.equal(response.status,200);
    state=await response.json();
  };
  assert.deepEqual(state.choices.map(c=>c.label),['Сверяем остатки вручную','Пропускаем звонки','Теряем заявки']);
  assert.equal(state.starterExamples.length,3);
  assert.ok(state.starterExamples.some(c=>c.label==='Не знаю с чего начать'));
  await turn('say','Муж попросил найти подрядчика, я не разбираюсь в ИИ. С чего начать?');
  assert.equal(state.canMatch,false);
  assert.deepEqual(state.brief,{});
  assert.match(state.messages.at(-1).text,/обычный день/);
  assert.equal(state.choices.length,3);
  await turn('say',state.choices[0].text);
  assert.equal(state.canMatch,true);
  assert.equal(state.brief.budget,undefined);
  assert.ok(state.choices.some(c=>c.label==='Пока не знаю'));
  await turn('match');
  assert.equal(state.stage,'results');
  assert.equal(state.matches[0].id,'m11');
  assert.equal(state.brief.budget,undefined);
  assert.deepEqual(state.receipts,[]);
});
