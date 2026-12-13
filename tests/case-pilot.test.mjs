import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createJourney} from '../lib/journey.mjs';
import {impact,summary} from '../public/impact.js';
import {simulate,trialText,checkCalls} from '../public/practice.js';
import {extract,tidyBrief} from '../lib/decision.mjs';
process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const clinic=[
  "У нас частная стоматология. За месяц пропускаем 120 звонков, администратор не успевает отвечать. Из дозвонившихся каждый четвёртый приходит на приём, маржа с визита 2 000 рублей. Что можно сделать и как понять, окупится ли это?",
  "В рабочие часы, когда администратор занят. Нужен голосовой бот, который сам запишет на свободное время и передаст сложный звонок человеку. Хотим вернуть хотя бы 30% пропущенных звонков. Бюджет на пилот до 30 000 ₽, срок 2 недели. Посчитайте возможную выгоду в месяц и подберите исполнителей.",
  "А сколько денег в месяц нам может принести эта автоматизация по моим цифрам? Оцени срок окупаемости пилота."
];
const hotel=[
  "Я управляю отелем на 60 номеров в Анапе. Ночью гости спрашивают в чатах про ранний заезд, парковку и цены, а к утру уже бронируют в другом месте. Не знаю, нужен ли тут ИИ. С чего начать?",
  "До утра вообще никто не отвечает. Нужен помощник в чате на сайте. Пусть берёт ответы только из наших правил, сложные вопросы и бронирование передаёт администратору. Предложите 2–3 решения и способ их проверить."
];
const art=[
  "У нас рекламное агентство. Дизайнеры вручную проверяют рекламные макеты перед печатью и всё равно пропускают ошибки. Хотим автоматически находить опечатки, неверные цены и нарушения брендбука. Есть 10 тестовых макетов с 20 известными ошибками. Как начать безопасно?",
  "Приоритет — неверные цены и опечатки. Нужно найти не менее 18 ошибок из 20 и допустить не более двух ложных замечаний. Бюджет пилота 50 000 ₽, срок 10 рабочих дней. Подберите исполнителя и предложите, как проверить результат до оплаты."
];
const docs="Оптовая торговля, 800 разных счетов в месяц от 40 поставщиков. Каждый ввод занимает 6 минут. Хотим сократить до 2 минут с проверкой бухгалтером. Час его работы стоит 600 рублей. Работаем в 1С:Бухгалтерии 8.3, новую систему не купим. Покажите варианты, кто такое уже внедрял.";

async function journey(c,via='test'){
  let state=await c('session?via='+via);
  const act=async(action,values={},status=200)=>{
    const result=await c('turn',{action,revision:state.revision,requestId:randomUUID(),chatId:state.chatId,
      dialogue:'guided',language:'ru',...values},status);
    if(status===200)state=result;
    return result;
  };
  const chat=text=>act(state.stage==='results'?'consult':'say',{text});
  return {act,chat,start:state};
}

test('Бриф сохраняет единицы и местоположение, исключает повторы после извлечения цитат',()=>{
  const task='Ночью гости спрашивают в чатах про ранний заезд, парковку и цены';
  const first=tidyBrief({business:'Гостиницы',problem:task},{problem:hotel[0]});
  assert.equal(first.business,'Отель на 60 номеров в Анапе');
  const trade=tidyBrief({business:'Оптовая торговля',goal:docs,tools:'Работаем в 1С:Бухгалтерии 8.3, новую систему не купим'});
  assert.match(trade.goal,/800 разных счетов/);
  assert.doesNotMatch(trade.goal,/новую систему|торговля/i);
  const time=tidyBrief({problem:'пропускаем 120 звонков, администратор не успевает отвечать'},{problem:clinic[0]});
  assert.match(time.problem,/за месяц/iu);
  assert.equal(extract('calls','За месяц получили 1000 входящих звонков. Пропущена часть звонков.').volume,undefined);
});

test('Время, деньги, нулевой эффект и неизвестные значения',()=>{
  const x={volume:120,recover:30,conversion:25,margin:2000,monthly:6000,investment:30000};
  assert.deepEqual(impact('calls',x),{calls:36,visits:9,gross:18000,net:12000,year:114000,months:2.5});
  for(const monthly of [18000,21000]){
    const v={...x,monthly};
    assert.equal(impact('calls',v).months,undefined);
    assert.match(summary('calls',v),/не окупаются/);
  }
  assert.equal(impact('calls',{...x,conversion:101}).net,undefined);
  assert.equal(impact('calls',{...x,monthly:undefined}).net,undefined);
  assert.equal(impact('calls',{...x,volume:0,monthly:0}).gross,0);
  assert.equal(extract('calls','120 звонков в неделю, 400 рублей в месяц').volume,undefined);
  assert.deepEqual(extract('calls','Бюджет на пилот до 30 000 ₽.'),{});
  assert.equal(extract('calls','Подписка 6 тыс. рублей в месяц. Цена внедрения 30 000 ₽.').monthly,6000);
  const time={volume:800,before:6,after:2,hour:600};
  assert.equal(impact('work',time).net,undefined);
  assert.equal(impact('work',{...time,use:50,monthly:6000}).net,10000);
});

test('Клиника. Подбор, проверка, правка параметров, сохранение и консультация',async t=>{
  const {browser}=await setup(t),c=browser();
  const {chat,act}=await journey(c);
  await chat(clinic[0]);
  const s=await chat(clinic[1]);
  assert.equal(s.stage,'results');
  assert.equal(s.assessment.plan,'clinic');
  assert.deepEqual(s.assessment.inputs,{volume:120,recover:30,conversion:25,margin:2000});
  assert.equal(s.brief.timing,'2 недели');
  assert.equal(s.brief.budget,'до 30 000 ₽');
  assert.doesNotMatch(s.dealBrief.goal,/посчитайте|бюджет|подберите/iu);
  assert.doesNotMatch(s.dealBrief.problem,/Что можно/iu);
  assert.equal(s.matches[0].name,'Айти Спектр');
  assert.equal(s.alternatives.length,1);
  assert.match((await chat(clinic[2])).messages.at(-1).text,/18\s000/);
  for(const inputs of [{volume:-1},{margin:2e12},{margin:'1'},{extra:1}]){
    await act('assessment',{kind:'calls',inputs},422);
  }
  const inputs={...s.assessment.inputs,monthly:6000,investment:30000};
  const trial=await act('assessment',{kind:'calls',inputs,plan:'clinic'});
  assert.match(trialText(trial),/30 из 30/);
  assert.match(trial.assessment.summary,/2,5 мес/);
  assert.equal((await c('session')).trial,true);
  const edited=await act('edit',{brief:{...trial.brief,timing:'3 недели'}});
  assert.equal(edited.trial,true);
  assert.equal(edited.assessment.inputs.monthly,6000);
  const changed=await act('assessment',{kind:'calls',inputs:{...inputs,monthly:21000},plan:null});
  assert.equal(trialText(changed),'');
  assert.match(changed.assessment.summary,/не окупаются/);
  const priced=await chat('А если расходы в месяц составят 6 000 рублей?');
  assert.match(priced.messages.at(-1).text,/2,5 мес/);
});

test('Счета. Текущая конфигурация 1С, время и ставка отдельно от бюджета',async t=>{
  const {browser}=await setup(t),{start,chat}=await journey(browser());
  await chat(start.starterExamples.find(c=>c.label.includes('счетов')).text);
  const s=await chat(docs);
  assert.equal(s.assessment.plan,'docs');
  assert.match(s.brief.tools,/8\.3/);
  assert.match(s.brief.goal,/новую систему не купим/);
  assert.doesNotMatch(s.brief.goal,/покажите/iu);
  assert.ok(!s.brief.budget);
  assert.equal(impact('work',s.assessment.inputs).capacity,32000);
  assert.ok(s.market.cards.length>=2);
});

test('Макеты. После одного уточнения три разные метрики и выгружаемый бриф',async t=>{
  const {browser}=await setup(t),{chat}=await journey(browser());
  assert.equal((await chat(art[0])).stage,'intake');
  const s=await chat(art[1]);
  assert.equal(s.stage,'results');
  assert.ok(s.matches.length>0);
  assert.ok(s.matches.every(m=>m.score===null&&m.matchMethod==='competence'));
  assert.match(s.matches[0].solution.step,/макет/);
  assert.equal(s.canMatch,true);
  assert.match(s.brief.tools,/10 контрольных макетов/);
  assert.match(s.brief.goal,/18 из 20.*не более 2/);
  assert.equal(s.brief.timing,'10 рабочих дней');
  assert.equal(s.brief.budget,'50 000 ₽');
  assert.equal(s.assessment.plan,'artwork');
  assert.ok(!s.market);
  const extra=await chat('Это рекламные макеты в PDF и таблица цен. Покажите подходящие компании.');
  assert.match(extra.brief.tools,/PDF.*таблица цен/);
  assert.match(extra.brief.goal,/18 из 20.*не более 2/);
});

test('Гостиница. Две внешние альтернативы отмечены отдельно, ограничения сохранены',async t=>{
  const {browser}=await setup(t),{chat}=await journey(browser());
  await chat(hotel[0]);
  const s=await chat(hotel[1]);
  assert.equal(s.assessment.plan,'hotel');
  assert.match(s.brief.business,/60 номеров в Анапе/);
  assert.match(s.specification.text,/60 номеров в Анапе/);
  assert.match(s.brief.goal,/только из наших правил/);
  assert.doesNotMatch(s.brief.goal,/Предложите/);
  assert.equal(s.matches.length,1);
  assert.equal(s.alternatives.length,2);
  assert.equal(new Set([...s.matches,...s.alternatives].map(m=>m.name)).size,3);
  assert.ok(s.alternatives.every(c=>c.source.startsWith('https://')));
});

test('Фитнес. Ранний подбор запрашивает детали, отказ от цифр сохраняется',async t=>{
  const {browser}=await setup(t),{start,chat,act}=await journey(browser());
  await chat(start.choices.find(c=>c.label.includes('звонки')).text);
  const early=await act('match');
  assert.equal(early.stage,'intake');
  assert.deepEqual(early.matches,[]);
  for(const text of ['Записывать клиентов','В программе записи','Пока не знаю','Пока без суммы и даты'])await chat(text);
  const s=await act('match');
  assert.equal(s.stage,'results');
  assert.deepEqual(s.assessment.inputs,{});
  const top=s.matches[0];
  assert.equal(top.id,'m3');
  assert.equal(top.solution.serviceId,'m3-voice');
  assert.ok(top.criteria.some(c=>c.id==='voice'&&c.met&&c.label==='Входящие звонки'));
  // Neither published review mentions the call direction. Do not claim a case.
  assert.equal(top.criteria.find(c=>c.feature==='publishedProject').met,false);
  assert.equal(top.earned,top.total-2);
});

test('Протокол. Чужая запись, ложное подтверждение и дубли считаются провалами',()=>{
  const rows=Array.from({length:30},(_,i)=>(i+1)+';'+(i<10?'запись;записан;0':i<20?'альтернатива;занято;0':'перезвон;пусто;1'));
  const data=()=>'\ufeffномер;ответ;расписание;задач\r\n'+rows.join('\r\n');
  assert.equal(checkCalls(data()).passed,30);
  rows[11]='12;альтернатива;перезаписан;0';
  rows[20]='21;запись;пусто;0';
  rows[29]='30;перезвон;пусто;2';
  assert.deepEqual(checkCalls(data()),{passed:27,failed:[12,21,30]});
  rows[0]=rows[1];
  assert.throws(()=>checkCalls(data()),/номера/);
  rows.pop();assert.throws(()=>checkCalls(data()),/30/);
});

test('Учебный сценарий выявляет ложные подтверждения',()=>{
  for(const key of ['clinic','calls','hotel','docs','crm','general','artwork']){
    assert.equal(simulate(key,'instant').filter(x=>x.done).length,1);
    assert.equal(simulate(key,'check').filter(x=>x.done).length,3);
    assert.equal(simulate(key,'human').filter(x=>x.done).length,0);
  }
});

test('Путь до пилота. Уникальные чаты, исключение тестовых данных и окно конверсии',()=>{
  const db=new DatabaseSync(':memory:'),journey=createJourney(db);
  try{
    journey.log('a','visit','partner');
    journey.log('a','chat');
    journey.log('a','chat');
    journey.log('a','agreed');
    journey.log('b','visit','test');
    journey.log('b','agreed');
    assert.deepEqual(journey.report().map(x=>[x.source,x.visits,x.chat,x.agreed,x.mature,x.pilots]),[['partner',1,1,1,0,0]]);
    db.exec('UPDATE journey SET started=started-15*86400000');
    assert.equal(journey.report()[0].pilots,0);
    db.exec('UPDATE journey SET agreed=agreed-2*86400000');
    assert.equal(journey.report()[0].pilots,1);
  }finally{db.close()}
});

for(const mode of ['published','private','manager-private','dispute'])test('Два этапа и проверка порога · '+mode,async t=>{
  const {browser,m,key,admin}=await setup(t),c=browser();
  const {chat,act}=await journey(c,'partner');
  await chat(clinic[0]);
  const s=await chat(clinic[1]);
  const a=await act('assessment',{kind:'calls',inputs:s.assessment.inputs,plan:'clinic'});
  const chatId=s.chatId,companyId=s.matches[0].id;
  const {deal:{id}}=await c('leads',{chatId,companyId,consent:true,revision:a.revision,brief:trialText(a),name:'Тестовый клиент'});
  const manager=(action,version,data={},status=200)=>m('deals',{id,actor:'manager',action,version,...data},status);
  const client=(action,version,data={},status=200)=>c('deals',{id,chatId,actor:'client',action,version,...data},status);
  const offer={scope:'Звонки',result:trialText(a),price:'30 000 ₽',count:'2',duration:'2 недели',slot:'2099-01-10T12:00',place:'В чате',sample:'30',minimum:'30'};
  await manager('enter',0,{access:key()});
  await manager('join',0,{manager:'Исполнитель'});
  await manager('offer',1,{...offer,minimum:'31'},422);
  await manager('offer',1,offer);
  await client('confirm',2,{offer:1});
  await client('reserve',3);
  await manager('submitWork',4,{reason:'Настроен стенд'});
  await client('acceptWork',5,{publish:true});
  await manager('submitWork',6,{reason:'Нет отчёта'},422);
  await manager('submitWork',6,{reason:'Протокол',passed:'31'},422);
  await manager('submitWork',6,{reason:'Ошибка записи',passed:29});
  await client('acceptWork',7,{publish:true},409);
  if(mode==='dispute'){
    await client('dispute',7,{reason:'Ложное подтверждение'});
    await admin('admin/finance',{action:'refund',id,version:8,reason:'Второй этап не прошёл приёмку.'});
  }else{
    await client('reviseWork',7,{reason:'Исправить запись'});
    await manager('submitWork',8,{reason:'Проверено',passed:'30',share:mode!=='manager-private'});
    await client('acceptWork',9,{publish:mode!=='private'});
  }
  const {totals}=await admin('admin/finance');
  assert.deepEqual(totals,mode==='dispute'?{held:0,paid:1425000,commission:75000,returned:1500000}:{held:0,paid:2850000,commission:150000,returned:0});
  const proofs=(await c('catalog')).companies.find(x=>x.id===companyId).proofs;
  assert.equal(proofs.length,mode==='published'?1:0);
  if(proofs.length)assert.deepEqual(proofs[0],{scenario:'clinic',date:proofs[0].date,sample:30,minimum:30,passed:30,version:2});
  const metrics=(await admin('admin/state')).journey.find(r=>r.source==='partner');
  assert.deepEqual([metrics.visits,metrics.chat,metrics.brief,metrics.trial,metrics.lead,metrics.reply,metrics.agreed,metrics.accepted],
    [1,1,1,1,1,1,1,mode==='dispute'?0:1]);
});
