import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {newInterview,publicInterview,labels} from '../lib/interview.mjs';
import {dialogueContext} from '../lib/context.mjs';
import {intakeTurn} from '../lib/router.mjs';
import {recoverBriefing} from '../lib/briefing.mjs';
import {readResearch,readPlan,editLine} from '../lib/brief-evidence.mjs';
import {specification} from '../lib/specification.mjs';
import {analyze} from '../lib/solutions.mjs';

process.env.KV_MOCK='1';
const {setup}=await import('./deals.test.mjs');
const init=()=>({...newInterview(),guided:true,language:'ru'});
const doc=s=>specification(s,s.brief,analyze(s),publicInterview(s));
const seller='У меня есть бизнес, я продаю спортивные носки. В последнее время заказов очень много, а так как я работаю один я теряюсь в заказах';
const orders=[seller,'И то, и другое сразу','По телефону и в переписке','Сначала в голове, записываю позже',
  'Покупатель написал или позвонил сам','Собирать отчёты вручную','Показать варианты'];
const finance=['Я продаю ручки для дверей, у меня начались проблемы с отчётностью, чтобы находить куда деньги утекают',
  'На счёте денег меньше, чем должно быть по отчётам.','Показать варианты'];
const later='Пока без суммы и даты';
const show='Да, подберите исполнителя';
const cloud={key:'fixture',folder:'fixture',model:'deepseek-v4.1-flash'};
function gateway(relation,entries,next='volume'){
  const output={facts:Object.fromEntries(Object.keys(labels).map(k=>[k,''])),field:'explore',needs:[],reply:'',question:'',options:[],
    research:{intent:'project',relation,subject:'other',next,proposal:{},evidence:entries.map(([slot,quote])=>({slot,quote,summary:quote}))}};
  return async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',
    content:[{type:'output_text',text:JSON.stringify(output)}]}]});
}
async function replay(lines,s=init()){
  for(const text of lines)await intakeTurn({},s,text);
  return s;
}
async function visitor(t){
  const {browser,sent,m,key}=await setup(t);
  const api=browser();
  let s=await api('session');
  async function send(text,action=s.stage==='intake'?'say':'consult',brief){
    return s=await api('turn',{action,text,brief,revision:s.revision,requestId:randomUUID(),
      language:'auto',dialogue:'guided',chatId:s.chatId});
  }
  return {api,send,sent,m,key};
}
function pending(s){
  assert.equal(s.stage,'intake');
  assert.equal(s.canMatch,false);
  assert.deepEqual(s.matches,[]);
  assert.ok(!s.specification?.text);
  assert.ok(!s.specification?.copy);
  assert.equal(s.dossier,undefined);
}

test('Продавец один. Лишнее нажатие про отчёты не отменяет историю и не открывает подбор',async t=>{
  const {send,api,sent,m,key}=await visitor(t);
  let s;
  for(const line of orders){
    s=await send(line);
    pending(s);
    if(line===orders[5])assert.match(s.messages.at(-1).text,/этих же заказов/);
  }
  const rows=s.specification.rows.flat().join(' ');
  for(const re of [/один человек/,/подтвердить/,/отправлены/,/Звонки и переписка/,/в памяти/,/сам написал/])assert.match(rows,re);
  assert.doesNotMatch(rows,/отч[её]т|ручную|Показать/);
  pending(await send('','match'));
  pending(await send('20 в день'));
  pending(await send('Да, так подойдёт'));
  s=await send(later);
  assert.equal(s.canMatch,true);
  assert.equal(s.stage,'intake');
  const draft=s.specification.text;
  const snapshot=await api('session');
  assert.equal(snapshot.specification.text,draft);
  assert.equal(sent.length,0);
  s=await send(show);
  assert.equal(s.stage,'results');
  assert.deepEqual(s.matches.map(m=>m.id),['m15']);
  assert.ok(s.matches[0].fitLevel!=='full');
  assert.equal(s.specification.text,draft);
  for(const re of [/спортивные носки/,/20 в день/,/Пропуск/,/Желаемый результат — Вести все заказы/,
    /приём, подтверждение и отправку/,/два заказа/,/без напоминания/,/Что передать/,/Как проверить/])assert.match(draft,re);
  assert.doesNotMatch(draft,/Уточнить|ручную собир|Собирать отч[её]ты|Бюджет|Сроки|Пятый Элемент|CRM|личный чат/);
  assert.ok(draft.length<=3000);
  const approved=draft.replace('спортивные носки','одежду');
  const client=await api('leads',{chatId:s.chatId,companyId:s.matches[0].id,revision:s.revision,consent:true,name:'Тест',brief:approved});
  assert.equal(sent.length,1);
  assert.ok(sent[0].text.includes(approved));
  const {deal}=await m('deals',{actor:'manager',action:'enter',access:key()});
  const file=await m('deals',{actor:'manager',id:deal.id,action:'download',file:client.deal.files[0].id});
  assert.equal(deal.brief,approved);
  assert.equal(file.toString(),approved);
  assert.doesNotMatch(JSON.stringify([deal,sent]),/спортивные носки|Собирать отчёты вручную|И то, и другое сразу|Показать варианты/);
});

test('Отчёт и банк. После двух реплик нет подбора. Расхождение, период и критерий понятны без диалога',async t=>{
  const {send}=await visitor(t);
  for(const line of finance)pending(await send(line));
  for(const line of ['В Excel','За прошлый месяц','Смотрю только итоговые остатки','Нужны и разбор, и регулярная сверка','100'])pending(await send(line));
  const ready=await send(later);
  assert.equal(ready.canMatch,true);
  const {text}=ready.specification;
  for(const re of [/дверных ручек/,/счёте меньше/,/Excel/,/За прошлый месяц/,/итоговые остатки/,/100 операций/,
    /пропуски, повторы/,/одно списание/,/обе исходные строки/,/повторную сверку/,/остаток без объяснения/])assert.match(text,re);
  assert.doesNotMatch(text,/утекают|украл|присвоил|бюджет|Уточнить|виноват/iu);
  const s=await send('','match');
  assert.equal(s.stage,'results');
  assert.equal(s.specification.text,text);
  assert.ok(s.matches.every(m=>m.fitLevel!=='full'));
  assert.match(s.messages.at(-1).text,/смежный опыт|подтвердить/);
});

test('Клиент исправляет направление разницы и источник. Условия и сумма операций не смешиваются',async()=>{
  const s=await replay([...finance,'В Excel','Наоборот, в банке больше, я перепутал','За ноябрь',
    'Смотрю только итоговые остатки','Найти, из-за каких операций возникла разница','40','до 30 тыс, срок через неделю']);
  const {text}=doc(s);
  assert.match(text,/счёте больше/);
  assert.match(text,/убрать из отчёта одно поступление/);
  assert.match(text,/Бюджет — .*30/);
  assert.match(text,/Сроки — .*недел/);
  assert.doesNotMatch(text,/счёте меньше|одно списание|повторную сверку/);
});

test('Рабочие на склад и автоматизация найма требуют разных ответов',async()=>{
  for(const line of ['Мне нужны на склад, короче, найди мне работников-землекопов','Нужны просто живые люди, без всякого софта',
    'ищу грузчиков','найди бригаду землекопов на 2 смены','работники землекопы на склад']){
    const s=await replay([line]);
    assert.equal(s.dossier.kind,'workers',line);
    assert.match(s.messages.at(-1).text,/объявление/);
    await replay(['у меня нет времени, нужны обычные люди','Составить объявление','Тула, три человека на субботу, выгрузить грунт'],s);
    assert.match(s.messages.at(-1).text,/Тула, три человека/);
    await replay(['Где их искать?','Показать варианты'],s);
    assert.equal(publicInterview(s).canMatch,false);
    assert.deepEqual(s.needs,[]);
    assert.deepEqual(s.brief,{});
    assert.doesNotMatch(s.messages.filter(m=>m.role==='assistant').map(m=>m.text).join(' '),/Пятый Элемент|ConvertMe|автоматизация найма|отправил заявку/);
  }
  const s=await replay(['На склад нужны землекопы, но искать людей не надо, надо автоматизировать разбор откликов',
    'Один человек по пять раз шлёт резюме','С hh и по почте','HR склеивает руками','Склад','50-100 штук на одну вакансию',
    'Видеть дубли и не обзванивать человека повторно','в конце недели']);
  assert.equal(s.dossier.kind,'hiring');
  assert.deepEqual(s.needs,['hiring']);
  assert.match(doc(s).text,/дубли/);
  assert.match(doc(s).text,/конце недели/);
});

test('Один вопрос за раз. Можно начать с пустой просьбы и вернуться после паузы',async()=>{
  const s=await replay(['хочу автоматизировать бизнес','не знаю','всё пропало','покажи варианты','я уже написал']);
  assert.ok(!s.brief.problem);
  assert.equal(s.dossier.held,true);
  assert.equal(publicInterview(s).canMatch,false);
  assert.ok(!s.pendingQuestion);
  assert.ok(s.choices.length);
  await replay(['У меня магазин, я один, очень много заказов, путаюсь','3','3','1','1','1','1',later],s);
  assert.equal(s.dossier.kind,'orders');
  assert.match(doc(s).text,/1 за день/);
  assert.match(doc(s).text,/подтвер[дж].+отправк/);
  assert.doesNotMatch(doc(s).text,/автоматизировать бизнес|всё пропало|уже написал|не знаю|при обращении сразу записывают/iu);
});

test('Одним согласием с предложением нельзя задним числом заполнить текущий процесс',async()=>{
  const s=await replay([seller,orders[1],orders[2],'не знаю',orders[4],'10','да',later]);
  assert.ok(s.dossier.ready);
  assert.equal(s.dossier.facts.method,undefined);
  assert.match(doc(s).text,/Вести все заказы/);
  assert.doesNotMatch(doc(s).text,/Как работают сейчас|фиксируется сразу|памяти/);
});

test('Одинокое «да» и сплошные пропуски не создают готового ТЗ',async()=>{
  for(const first of [seller,finance[0],'Нужен талон на приём','Хочу оцифровать наши накладные PDF и перенести сумму в 1С']){
    const s=await replay([first,...Array(9).fill('Пока не знаю'),'да','Показать варианты']);
    assert.equal(publicInterview(s).canMatch,false,first);
    assert.equal(s.stage,'intake',first);
    assert.ok(!doc(s).text);
    assert.deepEqual(publicInterview(s).matches,[]);
  }
});

test('Номер варианта и названное количество различаются. Порядок реплик, сбивчивость и команды меняются',async()=>{
  const openers=[seller,'блин у меня мелкий магазинчик одежда, заказов дофига, вечно всё путаю',
    'Забыл отправить заказ и постоянно путаю заказы. Работаю один.'];
  for(const opener of openers){
    for(const n of [1,3,7,48]){
      const s=await replay([opener]);
      const answers={break:'да оба походу',source:'вотсап ну и иногда звонят',method:'на клочках бумажек, а то и просто помню',
        impact:'мне потом звонят и орут, а я алё какой заказ',business:'продаю зонты',volume:String(n),goal:'ага',conditions:'пока хз'};
      const asked=new Set();
      for(let i=0;i<12&&!s.dossier.ready;i++){
        const slot=s.dossier.pending;
        assert.ok(Object.hasOwn(answers,slot),slot);
        assert.ok(!asked.has(slot),opener+' '+slot);
        asked.add(slot);
        if(['source','impact'].includes(slot)){
          await replay(['ну давай уже'],s);
          assert.equal(publicInterview(s).canMatch,false);
          assert.equal(s.dossier.pending,slot);
        }
        if(slot==='volume'){
          await replay([n%2?'Собираю отчёты вручную':'Ещё приходится делать отчёты руками','Показать варианты'],s);
          assert.equal(s.dossier.pending,slot);
        }
        await replay([answers[slot]],s);
      }
      assert.equal(s.dossier.ready,true,opener);
      assert.equal(s.dossier.facts.volume,n+' за день');
      const body=doc(s).text;
      assert.match(body,/WhatsApp/);
      assert.match(body,/Звонки/);
      assert.match(body,/напомнил сам покупатель/);
      assert.doesNotMatch(body,/отч[её]т|ну давай уже|пока хз|Уточнить/iu);
      await replay([show],s);
      assert.ok(publicInterview(s).matches.every(m=>m.id!=='m11'));
    }
  }
});

test('Исправление канала, отказ от CRM и смена задачи не переносят старые условия',async()=>{
  const s=await replay([seller,orders[1],orders[2],orders[3],orders[4],'25 в день','ага','без CRM']);
  assert.equal(s.dossier.ready,true);
  await replay(['Нет, только в Telegram, не по телефону'],s);
  assert.match(doc(s).text,/Telegram/);
  assert.doesNotMatch(doc(s).text,/Звонки и переписка|заказ по телефону/);
  await replay([show],s);
  assert.ok(publicInterview(s).matches.length);
  assert.ok(publicInterview(s).matches.every(m=>m.id!=='m15'&&m.score===null));
  const fresh=await replay([seller,'И то и другое сразу','Новая задача. Нужен талон на приём, как выдать его людям?']);
  assert.equal(fresh.dossier.kind,'queue');
  assert.doesNotMatch(JSON.stringify(doc(fresh).rows),/носки|заказ/iu);
});

test('Восстановление ошибочного старого черновика использует предыдущий вопрос только для расшифровки «оба»',()=>{
  const s={...init(),stage:'results',brief:{problem:'заказов очень много, а так как я работаю один я теряюсь в заказах',goal:orders[5]},
    needs:['reports'],messages:orders.flatMap((text,i)=>[{role:'user',text},{role:'assistant',
      text:i?'Предлагаю внедрить 1С за 50000 рублей':'Трудно подтвердить или увидеть, что ещё не отправили?'}])};
  const guarded=structuredClone(s);
  guarded.messages.push({role:'user',text:'Другая задача'});
  recoverBriefing(guarded);
  assert.equal(guarded.dossier,undefined);
  recoverBriefing(s);
  assert.equal(s.stage,'intake');
  assert.equal(s.dossier.kind,'orders');
  assert.ok(s.dossier.confirm&&s.dossier.ship);
  assert.equal(s.brief.goal,undefined);
  assert.doesNotMatch(JSON.stringify(s.dossier.facts),/отч[её]т|50000|1С/);
  assert.equal(publicInterview(s).canMatch,false);
  const oldCash={...init(),stage:'results',brief:{problem:finance[0],goal:'Сверять поступления и выплаты с изменением остатка денег за период'},
    inquiry:{focus:'cash'},messages:finance.map(text=>({role:'user',text}))};
  recoverBriefing(oldCash);
  assert.equal(oldCash.dossier.pending,'source');
  assert.match(oldCash.brief.problem,/счёте меньше/);
  assert.ok(!doc(oldCash).text);
});

test('Непроверенная догадка модели, контакт, потерянное отрицание и выдуманные цифры не проходят в документ',()=>{
  const src='Продавцы не записывают заказы сразу. Часто приходится проверять два раза.';
  const notes=[['method','Продавцы не записывают заказы сразу.','Продавцы записывают заказы сразу.'],
    ['goal','Хочу внедрить CRM','Установить CRM'],['period','Три недели','Три недели']];
  const {evidence}=readResearch({evidence:notes.map(([slot,quote,summary])=>({slot,quote,summary}))},src,()=>true,()=>false);
  assert.equal(evidence.length,1);
  assert.equal(evidence[0].value,notes[0][1]);
  assert.deepEqual(readPlan({title:'Учесть заказы в Битрикс24',check:'Обработать 300 заказов успешно.',action:'Написать по адресу test@example.org.'},src,()=>false),{});
  assert.equal(editLine('Все продавцы записывают 500 заказов сразу.',src,()=>false),src);
  assert.equal(editLine('Продавцы записывают заказы сразу.',src,()=>false),src);
});

test('Параллельные способы передачи снимков и посторонняя поломка. Модель ошибочно предлагает записать обе темы в один проект',async()=>{
  const s=await replay(['В фотостудии клиенты долго ждут снимки. Фотографы не помнят, кому отдали альбом.']);
  const methods=['После съёмки один фотограф отдаёт снимки на диске','другой на флешке','администратор ставит отметку в журнале'];
  await intakeTurn(cloud,s,methods.join(', '),gateway('same',methods.map(line=>['method',line])));
  for(const re of [/диске/,/флешке/,/журнале/])assert.match(s.dossier.facts.method,re);
  const old=structuredClone(s.dossier.facts);
  const aside='Ой у меня на складе ещё чайник сломался';
  await intakeTurn(cloud,s,aside,gateway('aside',[['detail',aside]]));
  assert.equal(s.dossier.pending,'aside');
  assert.deepEqual(s.dossier.facts,old);
  await replay(['Вернёмся к прежней задаче'],s);
  assert.deepEqual(s.dossier.facts,old);
  assert.doesNotMatch(JSON.stringify(doc(s).rows),/чайник|складе/);
  await replay(['Новая задача. Нужен учёт заявок, постоянно теряем заказы по телефону.'],s);
  assert.match(JSON.stringify(dialogueContext(s)),/заказы по телефону/);
  assert.doesNotMatch(JSON.stringify(dialogueContext(s)),/чайник|снимки|альбом|флешк/);
  assert.match(JSON.stringify(s.messages),/альбом/);
});

test('Отказ от покупки новой CRM исключает карточку внедрения. Исправление объёма в редакторе меняет согласуемый текст',async t=>{
  for(const condition of ['без покупки новой CRM','Не хочу никакой срм','только Excel']){
    const s=await replay([...orders.slice(0,5),'20 в день','да',condition,show]);
    assert.equal(s.stage,'results',condition);
    const matches=publicInterview(s).matches;
    assert.ok(matches.length&&matches.every(m=>m.id!=='m15'&&m.matchService!=='m15-crm'),condition);
    assert.match(matches[0].verifyPoints[0],/без покупки CRM/);
    assert.match(doc(s).text,/рабочий список|список заказов/iu);
  }
  const {send,api}=await visitor(t);
  let current;
  for(const q of [...orders.slice(0,5),'20 в день','да',later,show])current=await send(q);
  const fields=Object.fromEntries(current.specification.progress.editFields.map(([key,,value])=>[key,value]));
  const edited=await send('','edit',{...fields,volume:'Около 60 за смену',source:'Телефон'});
  assert.match(edited.specification.text,/60 за смену/);
  assert.doesNotMatch(edited.specification.text,/20 в день|в переписке/);
  assert.equal((await api('session')).specification.text,edited.specification.text);
});

test('Если модель недоступна, проблема и локальные подсказки переживают сбой',async()=>{
  const s=init();
  for(const q of [...orders.slice(0,5),'11 в день','да',later]){
    await intakeTurn(cloud,s,q,async()=>{throw new Error('test timeout')});
  }
  const text=doc(s).text;
  assert.match(text,/11 в день/);
  assert.match(text,/ровно два заказа/);
  assert.doesNotMatch(text,/test timeout|undefined|ничего не известно/);
});

test('Предложение из каталога или попытка переключиться до уточнения не разрешают сокращённую заявку',async t=>{
  const {send,sent}=await visitor(t);
  pending(await send(seller));
  pending(await send('Хочу работать с «Пятый Элемент»'));
  pending(await send('','match'));
  pending(await send('Показать варианты'));
  assert.equal(sent.length,0);
});

test('Пустые поля старого брифа не разрешают преждевременный подбор. Восстановление не путает источник и систему назначения',async t=>{
  const pasted=['Бриф на подбор исполнителя','Задача — Хочу брать суммы и даты из счетов и накладных в PDF и переносить их в 1С.',
    'Сфера бизнеса — Уточнить','Желаемый результат — Уточнить','Как работаете сейчас — 1С',
    'Бюджет — Уточнить','Сроки — Уточнить','Направления — Разбор файлов и перенос данных'].join('\n');
  const {send}=await visitor(t);
  const resumed=await send(pasted);
  pending(resumed);
  assert.match(resumed.messages.at(-1).text,/выделить текст/);
  assert.doesNotMatch(JSON.stringify(resumed.specification.rows),/Уточнить|Как работают сейчас/);
  for(const a of ['Сканы или фото','Ввожу вручную','Показать бухгалтеру до записи','Оптовая торговля','350 в месяц'])pending(await send(a));
  const result=await send(later);
  assert.match(result.specification.text,/сумму и дату с оригиналом после переноса в 1С/);
  assert.match(result.specification.text,/Оптовая торговля/);
  assert.doesNotMatch(result.specification.text,/Уточнить/);
});

test('Вставка ранее скопированного ТЗ восстанавливает факты и отбрасывает рекомендации, добавленные ниже заголовка плана',async()=>{
  for(const list of [[...orders.slice(0,5),'20 в день','да',later],
    [...finance,'В Excel','За прошлый месяц','Смотрю только итоговые остатки','Нужны и разбор, и регулярная сверка','100',later]]){
    const original=await replay(list);
    const copy=doc(original).copy.replace(/Что сделать[\s\S]+/u,'Что сделать — Внедрить систему за 60000 рублей. Установить CRM.');
    const resumed=await replay([copy,later]);
    assert.deepEqual(resumed.dossier.facts,original.dossier.facts);
    assert.deepEqual(resumed.needs,original.needs);
    assert.equal(doc(resumed).text,doc(original).text);
    assert.doesNotMatch(doc(resumed).text,/60000|Установить CRM/);
  }
});

test('Упоминание банка не делает клиента банком. При разнице в обе стороны проверяются оба знака',async()=>{
  const s=await replay(['Остаток в банке не сходится с отчётом']);
  assert.ok(!s.dossier.facts.business);
  assert.equal(s.dossier.pending,'position');
  await replay(['Бывает по-разному','Excel','за май','Пока никак не проверяю',
    'Разовая проверка','магазин','20','пока нет','Показать варианты'],s);
  const text=doc(s).text;
  assert.match(text,/Сфера бизнеса — Магазин/);
  assert.match(text,/одно списание и одно поступление/);
  assert.doesNotMatch(text,/счёте меньше|счёте больше|Финансы/);
});
