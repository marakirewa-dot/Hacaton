import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {newInterview,publicInterview,cleanMessage,beginRevision} from '../lib/interview.mjs';
import {intakeTurn,amendResults} from '../lib/router.mjs';
import {editNotes} from '../lib/briefing.mjs';
import {checkedProposal,finishDraft} from '../lib/brief-editor.mjs';
import {specification} from '../lib/specification.mjs';
import {analyze} from '../lib/solutions.mjs';
import {fall,where,cancel,first,second,third,proposal,wrong,finish,evidence,turn,responses,fallQuestion,approved,ask} from './analyst-fixture.mjs';

const cloud={key:'fixture',folder:'fixture',model:'deepseek-v4.1-flash'};
const init=()=>({...newInterview(),guided:true,language:'ru'});
const doc=s=>specification(s,s.brief,analyze(s),publicInterview(s));
const say=(s,text,fetcher)=>intakeTurn(fetcher?cloud:{},s,cleanMessage(text),fetcher);
const show='Да, подберите исполнителя';
const assertFall=text=>{
  const [rows,plan]=text.split('Предлагаемый план работ и приёмки');
  assert.match(rows,/Задача — .*паден.+скор/iu);
  assert.match(plan,/обнаруж|распозна/iu);
  assert.match(plan,/выз[оы]/iu);
  assert.match(plan,/Как проверить — .*стенд.*имитатор/iu);
  assert.doesNotMatch(text,/реестр|отметк[аиу] о вызове|черновик|следующий участник|внести событие|вручную ввод|CRM|записать клиент/iu);
};

test('Знакомство не требует вспоминать неудачу и не заменяет первую настоящую задачу',async()=>{
  const intro='Так я работаю в газпроме, владелцем.';
  for(const evidenceList of [[],[evidence('role',intro)]]){
    const s=init(),send=responses(turn(intro,{intent:'unclear',relation:'aside',next:'problem',evidence:evidenceList,
      question:'Вспомните последний случай, когда что-то пошло не так?',options:['Потерялся заказ']}),
      first,second,ask,third,finish(proposal),approved);
    await say(s,intro,send);
    assert.match(s.pendingQuestion,/создать|изменить/iu);
    assert.doesNotMatch(s.messages.at(-1).text,/не так|случай|газпром|произошло/iu);
    assert.ok(!s.dossier.facts.problem&&!s.dossier.ready);
    assert.deepEqual(s.choices,[]);
    await say(s,fall,send);
    assert.equal(s.pendingQuestion,fallQuestion);
    assert.equal(s.dossier.facts.goal,fall);
    await say(s,where,send);
    await say(s,cancel,send);
    assertFall(doc(s).copy);
    assert.doesNotMatch(doc(s).copy,/владелцем|газпром/iu);
  }
});

test('До появления задачи облако уточняет замысел без заранее выбранного решения',async()=>{
  const intro='Хочу автоматизировать бизнес',question='Какую часть работы вы хотели бы поручить системе?';
  const s=init(),send=responses(turn(intro,{intent:'unclear',next:'problem',question,evidence:[],options:['CRM']}));
  await say(s,intro,send);
  assert.equal(s.pendingQuestion,question);
  assert.deepEqual(s.choices,[]);
  assert.ok(!s.dossier.ready&&!s.dossier.facts.goal);
  const uncertain=responses(turn(fall,{intent:'unclear',next:'review',evidence:[],question:''}));
  await say(s,fall,uncertain);
  assert.match(s.pendingQuestion,/паден/iu);
  assert.equal(s.dossier.facts.goal,fall);
});

test('Модель выбирает вопрос, не заполняет анкету и не получает личных данных. Проверяем всю цепочку вызова',async()=>{
  const s=init(),send=responses(first,second,ask,third,finish(proposal),approved);
  await say(s,fall,send);
  assert.equal(s.pendingQuestion,fallQuestion);
  assert.deepEqual(s.choices.map(o=>o.text),[...first.options,'Пока не знаю','Собрать ТЗ']);
  assert.ok(!doc(s).text&&!publicInterview(s).canMatch);
  await say(s,where,send);
  assert.equal(s.pendingQuestion,second.question);
  await say(s,cancel,send);
  assert.equal(s.mode,'yandex');
  assert.equal(s.stage,'intake');
  assert.equal(publicInterview(s).canMatch,true);
  assert.equal(doc(s).progress.provisional,false);
  assert.equal(send.calls.length,6);
  assert.equal(send.calls[1].input.pendingQuestion,first.question);
  assert.deepEqual(send.calls[1].input.recentMessages,s.messages.slice(0,2));
  assert.equal(send.calls[0].input.semanticHints,undefined);
  assert.ok(send.calls.every(c=>c.store===false));
  const editor=send.calls.at(-2);
  const review=send.calls.at(-1);
  assert.equal(review.format,'brief_review');
  assert.deepEqual(Object.keys(review.input),['facts','plan']);
  assert.equal(review.input.plan.title,proposal.title);
  assert.deepEqual(review.input.facts,editor.input.facts);
  assert.equal(editor.format,'project_brief');
  assert.equal(editor.input.recentMessages,undefined);
  assert.match(editor.input.facts.goal,/вызовет скорую/);
  assert.match(editor.input.facts.rules,/Без камер.*не отменит/);
  assertFall(doc(s).copy);
  assert.match(doc(s).copy,/место падения/);
  assert.match(doc(s).copy,/Что согласовать до запуска/);
  await say(s,show,send);
  assert.equal(s.stage,'results');
  assert.equal(send.calls.length,6);
  const matches=publicInterview(s).matches;
  assert.equal(matches[0].matchService,'mts-iot');
  assert.ok(matches.every(m=>m.matchMethod==='competence'&&m.score===null&&!/vision|video/u.test(m.matchService)));
  assert.equal(publicInterview(s).market,undefined);
  assertFall(doc(s).copy);
});

test('Одного совпадающего слова недостаточно для подмены цели учётом. Неприемлемый план отклоняется целиком',async()=>{
  const s=init(),send=responses(first,finish(wrong));
  await say(s,fall,send);
  await say(s,'Собрать ТЗ',send);
  assert.equal(s.mode,'fallback');
  assert.equal(doc(s).progress.provisional,true);
  assert.equal(s.dossier.plan,undefined);
  assertFall(doc(s).copy);
  assert.equal(checkedProposal({...proposal,check:'Вызвать скорую в реальном случае падения и замерить время прибытия.'},s.dossier.facts,true),null);
  assert.equal(checkedProposal({...proposal,result:'Внедрить систему регистрации падений за 75000 рублей.'},s.dossier.facts,true),null);
  assert.equal(checkedProposal({...proposal,action:'Внести падение в базу и просто передать данные на example@invalid.example.'},s.dossier.facts,true),null);
});

test('Неизвестный источник, повторный вопрос, сломанная модель. Нет выдуманного оборудования и ложных исполнителей',async()=>{
  for(const send of [undefined,responses(new Response('',{status:429})),responses(first,first,finish(wrong))]){
    const s=init();
    await say(s,fall,send);
    const q=s.pendingQuestion;
    assert.match(q,/паден/iu);
    await say(s,'Пока не знаю',send);
    assert.notEqual(s.pendingQuestion,q);
    if(!s.dossier.ready)await say(s,'Собрать ТЗ',send);
    assertFall(doc(s).copy);
    assert.doesNotMatch(doc(s).copy,/камера|камер[уы]|браслет|видеонаблюдение|Пока не знаю|test timeout/iu);
    await say(s,show,send);
    const matches=publicInterview(s).matches;
    assert.ok(matches.length>0&&matches.every(m=>m.fitLevel==='partial'&&m.score===null));
    assert.match(matches[0].plainSummary,/не подтверждено/);
  }
});

test('Введённый ответ не исчезает, когда в цитатах модель повторила историю. Процесс и редкость не замещают цель',async()=>{
  const s=init(),method='Сейчас мы вызываем скорую, но пока человека найдёт человек, человек может умереть';
  const send=responses(first,turn(method,{scope:'critical',evidence:[evidence('goal',method)],
    next:'rules',question:'Какой участок требуется контролировать на случай падения?'}),ask,
    turn(cancel,{...third,evidence:[evidence('goal',fall)]}),finish(proposal),approved);
  await say(s,fall,send);
  await say(s,method,send);
  assert.equal(s.dossier.facts.goal,fall);
  assert.equal(s.dossier.facts.method,method);
  await say(s,cancel,send);
  assert.match(send.calls.at(-1).input.facts.rules,/не отменит сигнал/);
  assert.match(JSON.stringify(send.calls.at(-1).input.facts),/место падения/);
  assert.doesNotMatch(s.dossier.facts.goal,/может умереть/);
});

test('Иные отрасли и похожие слова не запускают типовую анкету. Срабатывают вопросы по смыслу, даже если цель уже ясна',async()=>{
  for(const [request,question,next] of [
    ['Я хочу показывать субтитры к спектаклю, даже если актёр импровизирует.','Откуда брать текст субтитров при импровизации актёра?','source'],
    ['Нужно по гулу пчёл понять, когда они собираются роиться, и заранее сообщить об этом.','За сколько до роения нужно получить предупреждение?','success'],
    ['Нужно по видео с моста считать выдр на ночных кадрах, исключая брёвна.','Повторный проплыв той же выдры считать отдельным проходом?','rules'],
    ['На складе падают коробки. Система должна узнавать об этом по звуку.','Какие звуки на складе можно спутать с падением коробки?','detail'],
    ['У нас теряются заказы на реставрацию, но задача другая. Хочу по фрагментам восстановить узор старой плитки.','Сохранились фотографии исходного узора плитки?','source'],
    ['Нужна система для рабочих, которая различает траву и сорняки на поле.','Какие растения нужно отличать от сорняков?','goal']
  ]){
    const s=init();
    await say(s,request,responses(turn(request,{question,next})));
    assert.equal(s.pendingQuestion,question,request);
    assert.equal(s.dossier.kind,'general');
    assert.equal(s.dossier.analyst.scope,'custom');
    assert.deepEqual(s.needs,[]);
    assert.ok(!s.dossier.ready);
    assert.doesNotMatch(s.messages.at(-1).text,/бюджет|какой срок|чем закончился|какой сфере|обычный день|справляетесь/iu);
  }
});

test('Полное описание в одной реплике ведёт к проверке ТЗ без лишних вопросов или автоматической заявки',async()=>{
  const s=init(),message=[fall,where,cancel].join(' ');
  const send=responses(turn(message,{scope:'critical',next:'review',question:'',evidence:[...first.evidence,...second.evidence,...third.evidence]}),finish(proposal),approved);
  await say(s,message,send);
  assert.equal(s.stage,'intake');
  assert.equal(s.dossier.ready,true);
  assert.equal(s.dossier.asked.conditions,undefined);
  assertFall(doc(s).copy);
  assert.ok(doc(s).copy.length<=3000);
  assert.deepEqual(publicInterview(s).matches,[]);
});

test('Неразобранная жалоба и вопрос о цене не создают готового ТЗ или вымышленного бюджета',async()=>{
  const s=init(),message='На складе опять что-то сломалось';
  await say(s,message,responses(turn(message,{evidence:[evidence('problem',message)],next:'review',question:''})));
  assert.equal(s.dossier.ready,false);
  await say(s,'Сколько будет стоить?',responses(turn('',{relation:'question',evidence:[],next:'review',question:''})));
  assert.ok(!s.dossier.ready&&!doc(s).copy);
  assert.equal(s.brief.budget,undefined);
});

test('Старое ТЗ и разметка из чата восстанавливают запрос, не ошибочный заголовок и не условия из плана',async()=>{
  const facts=[['Задача',wrong.title],['Сфера бизнеса','Так я работаю в газпроме, владелцем.'],['Что происходит',fall],
    ['Как работают сейчас','Пока человека не найдут, помощь не вызовут.'],['Последствия','Человек выжил.'],['Масштаб работы','Очень редко'],
    ['Желаемый результат','У нас такая проблема, мы её хотим решить, сейчас мы вызываем скорую, но пока человека найдёт человек, человек может умереть']];
  for(const markdown of [true,false]){
    const lines=markdown?['## Бриф и ТЗ для исполнителя',...facts.flatMap(([k,v])=>['**'+k+'**',v]),'### Предлагаемый план работ и приёмки']:
      ['Бриф и ТЗ для исполнителя',...facts.map(row=>row.join(' — ')),'Предлагаемый план работ и приёмки'];
    const s=init();
    await say(s,[...lines,wrong.action,'Выделить 250000 руб. Внедрить CRM.'].join(markdown?'\n\n':'\\\n'));
    assert.equal(s.dossier.ready,true);
    assert.equal(s.dossier.facts.goal,fall);
    assertFall(doc(s).copy);
    assert.doesNotMatch(doc(s).copy,/газпром|250000|владелцем|мы её хотим решить/iu);
  }
});

test('Изменение условий и смена задачи не возвращают старый план в редактор или новый запрос',async()=>{
  const s=init(),send=responses(first,second,ask,third,finish(proposal),approved);
  for(const t of [fall,where,cancel])await say(s,t,send);
  const fields=Object.fromEntries(doc(s).progress.editFields.map(([k,,v])=>[k,v]));
  assert.equal(editNotes(s,{...fields,source:'Только данные смартфона.'}),true);
  assert.equal(s.dossier.plan,undefined);
  assert.doesNotMatch(doc(s).copy,/браслет/iu);
  await finishDraft(cloud,s,responses(finish(wrong)));
  assert.doesNotMatch(doc(s).copy,/браслет|реестр/iu);
  const next='Нужны субтитры для театра во время спектакля.';
  const changed=responses(turn(next,{question:'Где зрители будут видеть субтитры?'}));
  await say(s,'Новая задача. '+next,changed);
  assert.equal(s.pendingQuestion,'Где зрители будут видеть субтитры?');
  assert.doesNotMatch(JSON.stringify(changed.calls[0].input.recentMessages),/скорую|браслет|смартфон/iu);
  assert.doesNotMatch(JSON.stringify(doc(s).rows),/скорую|браслет|смартфон/iu);
});

test('Нестандартное действие нельзя заменить реестром, а запрошенный заказчиком реестр остаётся допустимым',()=>{
  const fake={title:'Создать реестр проходов выдр под мостом',result:'Реестр проходов выдр с отметкой наблюдателя.',
    action:'Добавить проход выдры в журнал после сообщения наблюдателя.',check:'Внести проход выдры и убедиться, что он виден в реестре.'};
  const text='Нужно автоматически считать выдр на ночных кадрах под мостом.';
  assert.equal(checkedProposal(fake,{problem:text,goal:text}),null);
  const records='Нужен реестр проходов выдр под мостом с отметкой наблюдателя.';
  assert.ok(checkedProposal(fake,{problem:records,goal:records}));
});

test('Выбор варианта передаётся модели, как и свободный ответ. Приватная ремарка и придуманные цитаты не попадают в ТЗ',async()=>{
  const s=init(),answer=first.options[1];
  const send=responses(first,turn(answer,{scope:'critical',evidence:[evidence('source',answer),evidence('rules','Внедрить CRM за 800 рублей')],
    question:'Нужно ли дать человеку возможность отменить тревогу?',next:'rules'}),ask);
  await say(s,fall+' Мой телефон +7 900 000-00-00.',send);
  await say(s,'2',send);
  assert.equal(send.calls[1].input.message,answer);
  assert.equal(s.dossier.facts.source,answer);
  assert.doesNotMatch(JSON.stringify(send.calls),/900 000-00/);
  assert.doesNotMatch(JSON.stringify(doc(s).rows),/телефон|800|CRM|промпт/iu);
  assert.equal(s.messages.at(-2).text,'2');
});

test('После подбора уточнение снова проходит через ИИ, затем требуется подтверждение',async()=>{
  const s=init(),send=responses(first,second,ask,third,finish(proposal),approved);
  for(const t of [fall,where,cancel,show])await say(s,t,send);
  const fix='Добавьте, что нужен запасной канал передачи при потере связи.';
  const provider=responses(turn(fix,{scope:'critical',next:'review',question:'',evidence:[evidence('rules',fix)]}),finish(proposal),approved);
  assert.equal(await amendResults(cloud,s,fix,provider),true);
  assert.equal(s.stage,'intake');
  assert.equal(s.dossier.pending,'review');
  assert.match(doc(s).copy,/запасной канал передачи/);
  assert.equal(provider.calls.length,3);
});

test('Отдельное чтение сопоставляет получателя и результат, проверяет исправленный заголовок',async()=>{
  const task='Показывать на телефонах зрителей реплики актёров во время спектакля.';
  const swapped={
    title:'Показывать актёрам реплики на телефонах зрителей',
    action:'Синхронно показывать зрителям на их телефонах реплики актёров во время спектакля.',
    result:'Система показа реплик актёров на телефонах зрителей во время спектакля.',
    check:'Во время спектакля актёр произносит тестовую реплику. На телефонах зрителей появляется её текст.'
  };
  const s=init(),title='Показывать зрителям реплики актёров во время спектакля';
  const send=responses(turn(task,{next:'review',question:''}),finish(swapped),{verdict:'title',title});
  await say(s,task,send);
  assert.equal(s.dossier.plan.title,title);
  assert.ok(s.messages.at(-1).text.includes(title));
  assert.ok(!doc(s).copy.includes(swapped.title));
  assert.equal(send.calls.length,3);
  const bad=responses(turn(task,{next:'review',question:''}),finish(swapped),{verdict:'title',title:'Показывать реплики. example@invalid.example'});
  const other=init();
  await say(other,task,bad);
  assert.equal(doc(other).progress.provisional,true);
  assert.doesNotMatch(doc(other).copy,/invalid|Показывать актёрам/u);
});

test('Отрицательное заключение вызывает единственную повторную сборку по фактам. Отказ сети не меняет подтверждённое ТЗ',async()=>{
  const s=init(),send=responses(first,finish(proposal),{verdict:'outcome',title:'Внедрить скрытую CRM'},finish(proposal),approved);
  await say(s,fall,send);
  await say(s,'Собрать ТЗ',send);
  assert.equal(s.mode,'yandex');
  assert.deepEqual(send.calls.map(c=>c.format),['interview_turn','project_brief','brief_review','project_brief','brief_review']);
  assert.deepEqual(send.calls[1].input,send.calls[3].input);
  assert.doesNotMatch(send.calls[3].instructions,/скрытую CRM/);
  assert.match(send.calls[3].instructions,/Восстановите полное действие/);
  const a=init(),rejected=responses(first,finish(wrong),finish(wrong));
  await say(a,fall,rejected);
  await say(a,'Собрать ТЗ',rejected);
  assert.equal(rejected.calls.length,3);
  assert.equal(doc(a).progress.provisional,true);
  const draft=doc(a).copy;
  await say(a,show,rejected);
  assert.equal(rejected.calls.length,3);
  assert.equal(doc(a).copy,draft);
  const b=init(),failed=responses(first,finish(proposal),new Response('',{status:429}));
  await say(b,fall,failed);
  await say(b,'Собрать ТЗ',failed);
  assert.equal(failed.calls.length,3);
  assert.equal(doc(b).progress.provisional,true);
  const retry=responses(finish(proposal),approved);
  await say(b,'Пересобрать ТЗ',retry);
  assert.equal(doc(b).progress.provisional,false);
  assert.equal(retry.calls.length,2);
});

test('Запрет автоматического вызова, обращение через дежурного и условная отмена — разные требования',async()=>{
  const human='При падении человека нужно только уведомить дежурного. Скорую не вызывать.';
  const s=init();
  await say(s,human);
  await say(s,'Собрать ТЗ');
  assert.doesNotMatch(doc(s).copy,/автоматически (?:вызывать|инициировать вызов)|направлять вызов/u);
  assert.match(doc(s).copy,/уведомить дежурного/);
  assert.equal(checkedProposal(proposal,{problem:human,goal:human},true),null);
  assert.equal(checkedProposal(proposal,{problem:fall,goal:fall,rules:'Вызов только через дежурного.'},true),null);
  assert.ok(checkedProposal(proposal,{problem:fall,goal:fall,rules:'При отмене сигнала скорую не вызывать.'},true));
  assert.equal(checkedProposal({...proposal,check:'Попросить человека упасть на стенде и совершить реальный вызов скорой.'},{problem:fall,goal:fall},true),null);
});

test('Старое несогласованное ТЗ по просьбе клиента пересобирается даже после подбора',async()=>{
  const s=init(),method='Сейчас мы вызываем скорую, но сначала нужно найти человека.';
  s.dossier={kind:'general',facts:{problem:fall,goal:method,method,business:'Так я работаю в газпроме, владелцем.'},
    origin:fall,plan:wrong,title:wrong.title,pending:'review',asked:{},skipped:[],ready:true};
  s.stage='results';
  s.brief={problem:fall,goal:method};
  s.field=null;
  const provider=responses(finish(proposal),approved);
  assert.equal(await amendResults(cloud,s,'Пересобрать ТЗ',provider),true);
  assert.equal(s.dossier.facts.goal,fall);
  assert.equal(s.stage,'intake');
  assert.equal(s.dossier.analyst.scope,'critical');
  assertFall(doc(s).copy);
  assert.doesNotMatch(doc(s).copy,/газпром|владелцем/iu);
  assert.doesNotMatch(JSON.stringify(provider.calls),/газпром|владелцем/iu);
});

test('«Уточнить задачу» не стирает цель. Правка совпадающих полей убирает устаревшие сведения',async()=>{
  const s=init(),send=responses(first,second,ask,third,finish(proposal),approved);
  for(const t of [fall,where,cancel,show])await say(s,t,send);
  beginRevision(s);
  assert.equal(s.dossier.pending,'adjust');
  const fix='Нужен также запасной путь передачи при обрыве связи.';
  const updated=responses(turn(fix,{scope:'critical',evidence:[evidence('rules',fix)],next:'review',question:''}),finish(proposal),approved);
  await say(s,fix,updated);
  assert.equal(updated.calls[0].input.research.confirmed.problem,fall);
  assertFall(doc(s).copy);
  assert.match(doc(s).copy,/запасной путь передачи/);
  const clean=init();
  await say(clean,fall,responses(first));
  assert.equal(editNotes(clean,{problem:'Нужны субтитры на телефонах зрителей во время спектакля.'}),true);
  assert.doesNotMatch(JSON.stringify(clean.dossier.facts),/скорую|падение/iu);
  assert.equal(clean.dossier.facts.goal,clean.dossier.facts.problem);
});

test('Разрозненные цитаты не меняют условие и действие местами. ИИ получает дословную цель',async()=>{
  const s=init();
  const send=responses({...first,evidence:[evidence('goal','если человек упал, вызовет скорую'),
    evidence('goal','система, которая будет тречить людей')]},second,ask);
  await say(s,fall,send);
  await say(s,where,send);
  assert.equal(send.calls[1].input.research.confirmed.goal,fall);
  assert.match(JSON.stringify(doc(s).rows),/отслеживать людей и если человек упал, вызовет скорую/);
});

test('Короткий ответ раскрывается только при однозначном выборе предложенных вариантов',async()=>{
  for(const [text,choices,expected] of [
    ['да',['Да, на участке есть датчики','Нет, датчиков на участке нет'],'Да, на участке есть датчики'],
    ['нет',['Да, на участке есть датчики','Нет, датчиков на участке нет'],'Нет, датчиков на участке нет'],
    ['оба',['Несколько камер','Носимые датчики'],'Несколько камер. Носимые датчики.'],
    ['да',['Несколько камер','Носимые датчики'],'да']
  ]){
    const s=init();
    const send=responses({...first,options:choices},turn(expected,{scope:'critical',evidence:[evidence('source',expected)],next:'rules',
      question:'Когда должно уйти сообщение о падении?'}),ask);
    await say(s,fall,send);
    await say(s,text,send);
    assert.equal(send.calls[1].input.message,expected);
    if(expected==='да')assert.equal(s.dossier.facts.source,undefined);
    else assert.equal(s.dossier.facts.source,expected);
    assert.equal(s.messages.at(-2).text,text);
  }
});

test('При недоступности облака фоновые упоминания людей и телефона не запускают найм или телефонию',async()=>{
  for(const text of [
    'У нас рабочие из-за ветра падают на льду. Нужно автоматически оповещать медицинский пункт.',
    'Сотрудники ежедневно звонят клиентам. Нужно по интонации звонка включать в кабинете синюю лампу, когда клиент сердится.',
    'По походке собаки определять усталость и предупреждать кинолога'
  ]){
    const s=init();
    await say(s,text,responses(new Response('',{status:503})));
    assert.equal(s.dossier.analyst.scope,'custom');
    assert.deepEqual(s.needs,[]);
    assert.match(s.messages.at(-1).text,/ИИ недоступен/);
    assert.doesNotMatch(s.messages.at(-1).text,/входящем звонке|объявлени|сфера бизнеса|последний случай/iu);
    assert.ok(s.choices.some(c=>c.text==='Собрать ТЗ'));
    await say(s,'Собрать ТЗ',responses(new Response('',{status:503})));
    assert.equal(doc(s).progress.provisional,true);
    if(text.includes('льду'))assert.match(doc(s).copy,/льду/);
    if(text.includes('лампу'))assert.match(doc(s).copy,/синюю лампу/);
  }
});

test('Заказчик описывает процесс вместо ответа про датчики. Новая формулировка того же вопроса не зацикливает диалог',async()=>{
  const phrase='Сейчас мы вызываем скорую, но пока человека найдёт человек, человек может умереть';
  const source={...first,question:'Откуда система должна узнавать, что человек упал — с камеры в помещении, с датчика на теле или по сигналу с телефона?',
    options:['С камеры в помещении','С носимого датчика на человеке','По сигналу с его телефона']};
  for(const [next,options] of [['source',[]],['detail',['С камеры в помещении','С носимого датчика на человеке','С его телефона']]]){
    const s=init();
    const repeat=turn(phrase,{next,options,scope:'critical',evidence:[evidence('method',phrase)],
      question:'Каким способом система на удалённом участке заметит падение человека?'});
    const send=responses(source,repeat,...(next==='source'?[]:[ask]),finish(proposal),approved);
    await say(s,fall,send);
    await say(s,phrase,send);
    assert.equal(s.dossier.pending,'review');
    assert.equal(s.dossier.facts.method,phrase);
    assert.equal(s.dossier.facts.goal,fall);
    assert.equal(send.calls[1].input.research.asked[0],'source');
    assert.doesNotMatch(s.messages.at(-1).text,/каким способом|камер|датчик/iu);
    if(next==='source')assert.deepEqual(send.calls[2].input.unknown,[source.question]);
    assertFall(doc(s).copy);
  }
});

test('Ответ не по теме без новой задачи не порождает вопрос о смене темы или ложный факт',async()=>{
  const s=init();
  const unused='Человек выжил.';
  const send=responses(first,turn(unused,{scope:'critical',relation:'aside',evidence:[],next:'review',question:''}),
    finish(proposal),approved);
  await say(s,fall,send);
  await say(s,unused,send);
  assert.equal(s.dossier.pending,'review');
  assert.doesNotMatch(doc(s).copy,/выжил/iu);
  assert.equal(s.dossier.facts.goal,fall);
});

test('Пропущенное второе правило остаётся открытым у редактора и проверяющего, даже если первое уже известно',async()=>{
  const task='Громкость аудиогида в каждом зале должна меняться по уровню шума.';
  const rule='Нельзя записывать и хранить голоса посетителей.';
  const question='Как должна меняться громкость аудиогида при росте шума?';
  const input=turn(task,{evidence:[evidence('goal',task),evidence('rules',rule)],next:'rules',question,
    options:['Повышать громкость','Снижать громкость']});
  const plan={title:'Регулировать громкость аудиогида по уровню шума в зале',
    action:'Менять громкость аудиогида в каждом зале по согласованному правилу без записи голосов.',
    result:'Аудиогид с автоматической регулировкой громкости по уровню шума.',
    check:'В шумном зале громкость аудиогида снижается.',
    open:'Согласовать правило регулировки громкости.'};
  const fixed={...plan,check:'Изменить уровень шума в одном зале. Громкость аудиогида меняется по согласованному правилу только в этом зале.'};
  const send=responses(input,finish(plan),{verdict:'pass',assumedAnswer:'громкость аудиогида снижается'},
    finish(fixed),{...approved,assumedAnswer:'Повышать громкость'}),s=init();
  await say(s,task+' '+rule,send);
  assert.equal(s.pendingQuestion,question);
  assert.equal(s.dossier.facts.rules,rule);
  await say(s,'Собрать ТЗ',send);
  assert.deepEqual(send.calls.slice(1).map(c=>c.format),['project_brief','brief_review','project_brief','brief_review']);
  for(const {input} of send.calls.slice(1)){
    assert.deepEqual(input.unknown,[question]);
    assert.equal(input.facts.rules,rule);
    assert.equal(input.recentMessages,undefined);
  }
  assert.match(send.calls[3].instructions,/Не выбирайте за заказчика/);
  assert.doesNotMatch(doc(s).copy,/снижа|повыш/iu);
  assert.match(doc(s).copy,/Как проверить — .*согласованному правилу/iu);
  assert.match(doc(s).copy,/Нельзя записывать/iu);
  assert.equal(doc(s).progress.provisional,false);
});

test('Для пропуска уточнения нужна цитата из текущей задачи. Перефразированное условие не спрашиваем второй раз',async()=>{
  const task='Зрители должны видеть на телефоне реплики актёров, в том числе при импровизации.';
  const microphones='У каждого актёра есть микрофон.';
  const firstQuestion=turn(task,{question:'Откуда брать звук спектакля?'});
  const redundant=turn(microphones,{evidence:[evidence('source',microphones)],next:'rules',
    question:'Показывать ли реплики, которые актёр говорит не по сценарию?'});
  const plan={title:'Показывать реплики актёров на телефонах зрителей',
    action:'Передавать на телефоны зрителей реплики актёров с микрофонов, в том числе импровизацию.',
    result:'Сервис показа реплик актёров на телефонах зрителей.',
    check:'Актёр произносит реплику, которой нет в сценарии. На телефонах зрителей видна эта реплика.'};
  const s=init();
  const send=responses(firstQuestion,redundant,{verdict:'answered',quote:'в том числе при импровизации'},finish(plan),approved);
  await say(s,task,send);
  await say(s,microphones,send);
  assert.equal(send.calls[2].format,'question_review');
  assert.deepEqual(Object.keys(send.calls[2].input),['facts','previous','question']);
  assert.equal(send.calls[2].input.previous,firstQuestion.question);
  assert.equal(s.dossier.pending,'review');
  assert.ok(!JSON.stringify(s.messages).includes(redundant.question));
  assert.match(doc(s).copy,/импровизац/);
  for(const audit of [{verdict:'answered',quote:'Только по сценарию'},{verdict:'repeat',quote:'Спектакль без субтитров'},ask,new Response('',{status:503})]){
    const user=init();
    const service=responses(firstQuestion,redundant,audit);
    await say(user,task,service);
    await say(user,microphones,service);
    assert.equal(user.pendingQuestion,redundant.question);
    assert.equal(service.calls.length,3);
    assert.ok(!user.dossier.ready);
  }
});

test('Правка со словом «Уточню» заменяет цель. Запрет в формулировке плана не считается вызовом',async()=>{
  const replacement='Уточню, только передавать дежурному тревогу при падении и место.';
  const rule='Скорую автоматически не вызывать.';
  const correction=turn('',{scope:'critical',relation:'correction',next:'review',question:'',
    evidence:[evidence('goal',replacement),evidence('rules',rule)]});
  const notify={
    title:'Передавать дежурному тревогу с местом при падении',
    action:'Распознавать падение и передавать дежурному тревогу и место. Автоматический вызов скорой не выполнять.',
    result:'При падении дежурный получает тревогу с местом происшествия.',
    check:'На стенде воспроизвести сигнал падения и убедиться, что дежурный получил тревогу с местом, а скорая не вызывалась.'
  };
  const s=init(),send=responses(first,correction,finish(notify),approved);
  await say(s,fall,send);
  await say(s,replacement+' '+rule,send);
  assert.equal(s.dossier.facts.goal,'Только передавать дежурному тревогу при падении и место.');
  assert.equal(s.dossier.facts.goal,s.dossier.facts.problem);
  assert.equal(s.dossier.facts.rules,rule);
  assert.equal(s.dossier.plan.title,notify.title);
  assert.equal(doc(s).progress.provisional,false);
  assert.doesNotMatch(doc(s).copy,/вызовет скорую|автоматически инициировать вызов/iu);
  assert.match(doc(s).copy,/Автоматический вызов скорой не выполнять/);
  assert.equal(checkedProposal({...notify,action:'При падении автоматически вызывать скорую и передавать дежурному место.'},s.dossier.facts,true),null);
  // Reversing this restriction must not clear an unrelated decision.
  const fields=Object.fromEntries(doc(s).progress.editFields.map(([key,,value])=>[key,value]));
  assert.equal(editNotes(s,{...fields,rules:rule+' Без камер.'}),true);
  const revert='При падении человека система должна автоматически вызвать скорую и передать место.';
  const again=responses(turn(revert,{relation:'correction',scope:'critical',next:'review',question:''}),finish(proposal),approved);
  await say(s,revert,again);
  assert.equal(s.dossier.facts.rules,'Без камер.');
  assert.equal(s.dossier.facts.goal,revert);
  assertFall(doc(s).copy);
});

test('Редактор не переносит исход последнего случая в обещание результата',async()=>{
  const impact='Человек выжил.';
  const s=init(),send=responses(first,turn(impact,{scope:'critical',next:'review',question:'',evidence:[evidence('impact',impact)]}),
    {proposal,notes:[{slot:'goal',text:'Система отслеживает людей, при падении человека вызывает скорую и тем самым способствует тому, чтобы человек выжил.'}]},approved);
  await say(s,fall,send);
  await say(s,impact,send);
  const fields=Object.fromEntries(doc(s).rows);
  assert.equal(fields['Последствия'],impact);
  assert.doesNotMatch(fields['Желаемый результат'],/выжил|способствует/iu);
  assert.match(fields['Желаемый результат'],/вызовет скорую/);
});

test('HTTP — сохранение, повтор запроса, смена сессии и отсутствие побочной отправки',async t=>{
  const cloudFetch=responses(first,second,ask,third,finish(proposal),approved);
  const app=createApp({env:{YANDEX_API_KEY:'fake',YANDEX_FOLDER_ID:'test'},dbPath:':memory:',smtp:null,cloudFetch});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const origin='http://127.0.0.1:'+app.address().port;
  const r=await fetch(origin+'/api/session');
  const cookie=r.headers.get('set-cookie').split(';')[0];
  let state=await r.json();
  const post=async data=>{
    const r=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(data)});
    assert.equal(r.status,200);
    return r.json();
  };
  for(const text of [fall,where,cancel,show]){
    const body={action:'say',text,revision:state.revision,requestId:randomUUID(),dialogue:'guided',language:'auto',chatId:state.chatId};
    state=await post(body);
    if(text===fall)assert.equal(state.messages.at(-1).text,fallQuestion);
    if(text===cancel)assert.deepEqual((await post(body)).specification,state.specification);
  }
  assert.equal(state.stage,'results');
  assertFall(state.specification.copy);
  assert.deepEqual(state.receipts,[]);
  assert.equal(state.matches[0].solution.serviceId,'mts-iot');
  assert.match(state.matches[0].solution.source,/^https:\/\/business\.mts\.ru\/kuban\//u);
  assert.ok(state.matches.every(m=>!m.matchService.includes('video')));
  const reopened=await (await fetch(origin+'/api/session',{headers:{cookie}})).json();
  assert.equal(reopened.specification.copy,state.specification.copy);
  const outsider=await (await fetch(origin+'/api/session')).json();
  assert.notEqual(outsider.chatId,state.chatId);
  assert.ok(!outsider.specification);
  assert.equal(cloudFetch.calls.length,6);
});
