import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {newInterview, unknown} from '../lib/interview.mjs';
import {tryLocalIntake} from '../lib/router.mjs';
import {dialogueContext} from '../lib/context.mjs';

async function session(t, respond) {
  const calls = [];
  const server = createApp({env:{YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'fake'},
    dbPath:':memory:', smtp:null, cloudFetch:async (_, options) => {
      const request = JSON.parse(options.body);
      calls.push(JSON.parse(request.input));
      const text = respond?.(calls.at(-1));
      if (!text) return Response.json({}, {status:503});
      return Response.json({status:'completed',output:[{type:'message',role:'assistant',
        content:[{type:'output_text',text:JSON.stringify(text)}]}]});
    }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const response = await fetch(origin + '/api/session');
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const client = {
    calls, state:await response.json(),
    async send(text, action='say') {
      const revision = client.state.revision;
      const r = await fetch(origin + '/api/turn',{method:'POST',
        headers:{origin,cookie,'content-type':'application/json'},
        body:JSON.stringify({revision,action,text,requestId:'script-test-'+revision})});
      assert.equal(r.status,200);
      client.state = await r.json();
      return client.state;
    },
  };
  return client;
}

const emptyFacts={problem:'',goal:'',business:'',tools:'',budget:'',timing:''};
test('Один сложный ход получает всю историю скрипта, консультация видит также ответ модели и подбор',async t=>{
  const c=await session(t,()=>({
    facts:emptyFacts,needs:[],field:'timing',question:'Когда хотите начать пробный запуск?',
    reply:'Можно проверить решение на одном рабочем дне.',options:['Через месяц'],
  }));
  for(const text of ['Привет!','Хочу автоматизировать бизнес','Пропускаем звонки','Клиника','А зачем вам это знать?','Пока не знаю','Всё делаем вручную','Пока не знаю']){
    await c.send(text);
  }
  const previous=c.state;
  assert.ok(previous.messages.length>10);
  const current='Хотелось бы выбрать день без большой нагрузки, что посоветуете?';
  await c.send(current);
  const input=c.calls.at(-1);
  assert.deepEqual(input.recentMessages,previous.messages);
  assert.deepEqual(input.offeredAnswers,previous.choices.map(o=>o.text));
  assert.equal(input.historyOmitted,0);
  assert.equal(input.message,current);
  assert.equal(input.pendingQuestion,previous.messages.at(-1).text);
  assert.deepEqual(input.brief,previous.brief);
  assert.equal(c.state.messages.at(-1).text,'Когда хотите начать пробный запуск?');
  await c.send('','match');
  const results=c.state;
  const question='Как проверить качество ответов на примере моей клиники?';
  await c.send(question,'consult');
  const advice=c.calls.at(-1);
  assert.deepEqual(advice.recentMessages,results.messages);
  assert.equal(advice.question,question);
  assert.equal(advice.companies[0].name,results.matches[0].name);
});

test('Длинная история сохраняет начало, последние ходы и ограничения без контактов',()=>{
  const s=newInterview();
  s.brief={problem:'Нужны ответы на вопросы клиентов',tools:'help@example.org'};
  s.refusedSystems=['1С'];
  s.refusedTopics=['web'];
  s.needs=['messages'];
  s.pendingQuestion='Чем сейчас пользуетесь?';
  for(let i=0;i<60;i++){
    s.messages.push({role:'user',text:i+' help@example.org '+ 'клиент '.repeat(60)},
      {role:'assistant',text:'Какие вопросы задают чаще? '+i});
  }
  const context=dialogueContext(s);
  assert.ok(context.historyOmitted>0);
  assert.equal(context.recentMessages.length+context.historyOmitted,s.messages.length);
  assert.match(context.recentMessages[0].text,/^0 /);
  assert.equal(context.recentMessages[2].role,'user');
  assert.deepEqual(context.recentMessages.at(-1),s.messages.at(-1));
  assert.deepEqual(context.excludedSystems,['1С']);
  assert.deepEqual(context.excludedDirections,['web']);
  assert.deepEqual(context.selectedDirections,['messages']);
  assert.doesNotMatch(JSON.stringify(context),/help@example/);
});

for(const confirm of [true,false]){
  test('Необычное описание звонков и '+(confirm?'подтверждение':'отклонение')+' догадки модели',async t=>{
    const quote='Когда два мастера заняты, на другом конце линии гудки, а потом человек выбирает конкурента';
    const c=await session(t,()=>({
      facts:{...emptyFacts,problem:quote,business:'небольшая студия'},needs:[{id:'voice',quote}],
      field:'goal',question:'Что делать дальше?',reply:'',options:[],
    }));
    await c.send('У нас небольшая студия. '+quote+'. Кого можете предложить?');
    assert.equal(c.state.canMatch,false);
    assert.deepEqual(c.state.matches,[]);
    assert.match(c.state.messages.at(-1).text,/дозвониться/);
    await c.send(c.state.choices[confirm?0:1].text);
    assert.equal(c.calls.length,1);
    if(confirm)assert.equal(c.state.matches[0].id,'m3');
    else {
      assert.equal(c.state.brief.problem,undefined);
      assert.equal(c.state.field,'problem');
      assert.deepEqual(c.state.topicIds,[]);
    }
  });
}

test('Консультация о поставщике из исследования получает опубликованное предложение',async t=>{
  const c=await session(t);
  await c.send('Мне пишут на Авито вечером, утром уже купили у других.');
  await c.send('','match');
  const result=c.state;
  assert.equal(result.market.priority,true);
  await c.send('Как проверить ответы по прайсу?','consult');
  const info=c.calls.at(-1);
  assert.deepEqual(info.recentMessages,result.messages);
  assert.equal(info.market.offers[0].offer,result.market.cards[0].offer);
  assert.equal(info.market.priority,true);
  assert.equal(c.state.market.cards[0].id,'C15');
});

for (const [label, expected] of [['Сверяем остатки вручную','Портал-Юг'],['Пропускаем звонки','Айти Спектр'],['Теряем заявки','ConvertMe']]) {
  test('Без вызовов модели от кнопки до результата — ' + label, async t => {
    const c = await session(t);
    await c.send(c.state.choices.find(x => x.label === label).text);
    for (let i=0; i<5 && c.state.stage==='intake'; i++) {
      await c.send(c.state.choices[0].text);
      assert.equal(c.state.mode,'script');
    }
    assert.equal(c.state.stage,'results');
    assert.equal(c.state.matches[0].name, expected);
    assert.equal(Object.keys(c.state.brief).length,6);
    await c.send('Как оставить заявку?', 'consult');
    assert.match(c.state.messages.at(-1).text,/форме/);
    assert.deepEqual(c.state.receipts,[]);
    assert.equal(c.calls.length,0);
  });
}

test('Приветствие и служебные вопросы не подменяют факты и не двигают опрос', async t => {
  const c = await session(t);
  for (const msg of ['Привет!','Покажите варианты','Что вы умеете?', 'test@example.org']) {
    await c.send(msg);
    assert.equal(c.state.field,'problem');
    assert.deepEqual(c.state.brief,{});
    assert.equal(c.state.choices.length,3);
  }
  await c.send('Теряем заявки.');
  assert.equal(c.state.field,'business');
  await c.send('Спасибо!');
  assert.equal(c.state.field,'business');
  assert.match(c.state.messages.at(-1).text,/сфере/);
  await c.send('Клиника');
  await c.send('Меньше ошибок');
  await c.send('CRM');
  await c.send('Пока не знаю');
  await c.send('Через 2 недели');
  assert.equal(c.state.brief.business,'Клиника');
  assert.equal(c.state.brief.tools,'CRM');
  assert.equal(c.state.brief.budget,unknown);
  assert.equal(c.state.brief.timing,'Через 2 недели');
  assert.equal(c.state.stage,'results');
  assert.equal(c.calls.length,0);
});

test('Сложное уточнение получает бриф, направления и историю одним запросом',async t=>{
  const c = await session(t, () => ({
    facts:{problem:'',business:'',goal:'сократить ручной ввод',tools:'',budget:'',timing:''},
    needs:[],field:'budget',question:'Есть бюджет?',options:['Пока не знаю'],
  }));
  await c.send(c.state.choices[0].text);
  const text = 'Хотим сократить ручной ввод, но сохранить контроль кладовщика. Пишите на manager@example.org.';
  await c.send(text);
  assert.equal(c.state.mode,'yandex');
  assert.equal(c.state.field,'budget');
  assert.equal(c.state.brief.goal,'сократить ручной ввод');
  const [input] = c.calls;
  assert.equal(input.currentField,'goal');
  assert.deepEqual(input.selectedDirections,['stock']);
  assert.match(input.brief.problem,/остатки/);
  assert.match(input.recentMessages.at(-1).text,/улучшить/);
  assert.doesNotMatch(JSON.stringify(input),/manager@example/);
  await c.send('До 100 000 рублей');
  await c.send('Покажите варианты');
  assert.equal(c.state.stage,'results');
  assert.equal(c.state.brief.budget,'До 100 000 рублей');
  assert.equal(c.calls.length,1);
});

test('Ввод с дополнительными условиями передаётся модели целиком, без изменения состояния',()=>{
  const state = newInterview();
  for (const [field,text] of [['problem','Здравствуйте! Мы хотим интегрировать 1С и сайт.'],
    ['goal','Меньше ошибок, но есть и вторая задача'], ['tools','CRM не нужна, используем Excel'],
    ['budget','До 100 000 ₽ только на сопровождение'],['budget','Теряем 300 000 ₽ в месяц'],
    ['timing','Через месяц открываемся, к этому дню нужен пилот'],['problem','Покажите варианты для склада'],
    ['business','1С'],['budget','1С'],['refine','Спасибо, но теперь нам нужны звонки']]) {
    state.field = field;
    const before = structuredClone(state);
    assert.equal(tryLocalIntake(state,text),false,text);
    assert.deepEqual(state,before);
  }
  const offer = 'До 100 000 ₽ только на сопровождение';
  Object.assign(state,{field:'budget',generatedChoices:true,choices:[{label:offer,text:offer}]});
  assert.equal(tryLocalIntake(state,offer),false);
});

test('Сбой модели после кнопки сохраняет бриф и оставляет доступ к подбору',async t=>{
  const c = await session(t);
  await c.send(c.state.choices[1].text);
  await c.send('Хотим, чтобы клиенты легко записывались вечером.');
  assert.equal(c.state.mode,'fallback');
  assert.equal(c.state.messages.filter(x => x.role==='user').length,2);
  await c.send('Подберите исполнителя');
  assert.equal(c.state.matches[0].name,'Айти Спектр');
  assert.equal(c.calls.length,1);
});
