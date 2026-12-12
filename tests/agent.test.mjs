import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {applyAnswer, beginRevision, cleanMessage, labels, newInterview, publicInterview, showMatches, unknown} from '../lib/interview.mjs';
import {topics, rankCompanies} from '../lib/matching.mjs';
import {understand, validateExtraction, yandexSettings} from '../lib/yandex.mjs';
import {createApp} from '../server.mjs';

const fitness = 'У нас фитнес-клуб. Уже ведём CRM, пропускаем звонки. Теряем 30 000 ₽ в месяц.';
const facts = values => ({...Object.fromEntries(Object.keys(labels).map(k => [k, ''])), ...values});
const turn = (values, field, question = '', needs = [], options = []) =>
  ({facts: facts(values), field, question, needs, options});
const sample = {...turn({problem: 'пропускаем звонки', business: 'фитнес-клуб', tools: 'Уже ведём CRM'},
  'goal', 'Какой результат звонка вам нужен?', [{id: 'voice', quote: 'пропускаем звонки'}], ['Записать клиента']),
  reply:'Понимаю, звонки легко пропустить, когда администратор занят. Давайте подумаем, как ему помочь.'};
const reply = answer => Response.json({status: 'completed', output: [
  {type: 'message', content: [{type: 'output_text', text: JSON.stringify(answer)}]},
]});

test('Прямой вызов передаёт серверную инструкцию, все направления и строгую схему без инструментов', async () => {
  const state = newInterview();
  const settings = yandexSettings({YANDEX_FOLDER_ID: 'test', YANDEX_API_KEY: 'test-key'});
  const result = await understand(settings, state, fitness, async (url, request) => {
    const body = JSON.parse(request.body);
    const input = JSON.parse(body.input);
    assert.equal(body.model, 'gpt://test/deepseek-v4.1-flash');
    assert.equal(body.instructions, readFileSync(new URL('../agent-instructions.md', import.meta.url), 'utf8'));
    assert.equal(body.text.format.strict, true);
    assert.equal(body.text.format.type, 'json_schema');
    assert.deepEqual(body.text.format.schema.required, ['facts','needs','field','question','options','reply']);
    assert.deepEqual(Object.keys(input.directions), topics.map(t => t.id));
    assert.equal(input.message, fitness);
    assert.equal(body.store, false);
    assert.equal(body.tools, undefined);
    return reply(sample);
  });
  applyAnswer(state, fitness, result);
  assert.deepEqual(state.needs, ['voice']);
  assert.equal(state.brief.budget, undefined);
  assert.equal(state.brief.tools, 'Уже ведём CRM');
  assert.equal(state.field, 'goal');
  assert.equal(state.messages.at(-2).text, sample.reply);
  assert.equal(state.messages.at(-1).text, sample.question);
  assert.equal(state.choices[0].text, 'Записать клиента');
});

test('Извлечение принимает словоформы и вопросы о работе с почтой', () => {
  const message='В салоне красоты мы разбираем входящую почту.';
  const result=validateExtraction({...turn({business:'салон красоты',problem:'разбираем входящую почту',
    tools:'работаем в YCLIENTS',budget:'100 000 ₽'},'goal','Как сейчас разбираете рабочую почту?',
  [{id:'mail',quote:'разбираем входящую почту'},{id:'stock',quote:'салон'}],
  ['Вручную сортируем почту','Моя личная почта','Оставьте рабочую почту']),reply:'Понимаю, входящие отнимают время. Давайте начнём с одной ситуации.'},message);
  assert.deepEqual(result.facts,{business:'салон красоты',problem:'разбираем входящую почту'});
  assert.deepEqual(result.needs,['mail']);
  assert.deepEqual(result.options,['Вручную сортируем почту']);
  assert.equal(result.question,'Как сейчас разбираете рабочую почту?');
  assert.match(result.reply,/входящие отнимают время/);
  assert.deepEqual(validateExtraction(turn({tools:'1С',problem:'нужна почта'},'ready'),
    'Работаем без 1С, не нужна почта.').facts,{});
});

test('Подтверждение задачи проходит фильтр ссылок, контактов, цен и названий компаний', () => {
  const message='Хочу найти того, кто поможет ответить клиентам.';
  const unsafe=[
    'Понимаю задачу. Давайте посмотрим на example.org.',
    'Понимаю. Давайте начнём с вашего личного телефона.',
    'Понимаю, настройка стоит пять тысяч рублей.',
    'Понимаю, компания фейксервис подойдёт вам.',
    'Понимаю, СуперБот возьмёт это на себя.',
    'Понимаю, здесь поможет fox systems.',
  ];
  for (const reply of unsafe) {
    const result=validateExtraction({...turn({},'problem','Какая у вас почта?'),reply},message);
    assert.equal(result.reply,'',reply);
    assert.equal(result.question,'');
  }
  const reply='Понимаю, вам важно не пропускать сообщения. Давайте начнём с одного примера.';
  assert.equal(validateExtraction({...turn({},'problem'),reply},message).reply,reply);
});

test('Запрос без конкретной операции оставляет вопрос открытым и сохраняет сферу', () => {
  const state = newInterview();
  const msg = 'У меня магазин в Анапе, хочу ИИ.';
  applyAnswer(state, msg, validateExtraction(turn({business:'магазин'}, 'problem',
    'Что отняло больше всего времени в магазине?'), msg));
  assert.deepEqual(state.brief, {business:'магазин'});
  assert.equal(state.field, 'problem');
  assert.equal(publicInterview(state).canMatch, false);
  assert.deepEqual(state.needs, []);
});

test('Неподтверждённые цитаты, выдуманное направление и запрос контактов отбрасываются', () => {
  const msg = cleanMessage('Сверяем остатки. Пишите на test@example.org или +7 (999) 111-22-33.');
  assert.doesNotMatch(msg, /example|999/);
  const answer = turn({problem:'Сверяем остатки', business:'аптека', budget:'200000 ₽', tools:'[почта]'},
    'business', 'Оставите номер телефона?', [
      {id:'stock',quote:'остатки'}, {id:'web',quote:'личный кабинет'}, {id:'fake',quote:'остатки'},
    ], ['Услуги','https://example.org','Мой номер телефона','[телефон]']);
  const parsed = validateExtraction(answer, msg);
  assert.deepEqual(parsed.facts,{problem:'Сверяем остатки'});
  assert.deepEqual(parsed.needs,['stock']);
  assert.deepEqual(parsed.options,['Услуги']);
  assert.equal(parsed.question,'');
  const state = newInterview();
  applyAnswer(state, msg, parsed);
  assert.equal(state.field,'business');
  assert.doesNotMatch(state.messages.at(-1).text,/телефон/);
});

test('Пропуск бюджета, срок и готовность определяются по полям брифа', () => {
  const state = newInterview();
  applyAnswer(state, fitness, validateExtraction(sample, fitness));
  const goal = 'Записать клиента';
  applyAnswer(state, goal, validateExtraction(turn({goal}, 'ready'), goal));
  assert.equal(state.field, 'budget');
  const skip = 'Пока не знаю';
  applyAnswer(state, skip, validateExtraction(turn({budget:skip}, 'timing'), skip));
  assert.equal(state.brief.budget, unknown);
  assert.equal(state.field,'timing');
  const timing = 'В течение месяца';
  applyAnswer(state, timing, validateExtraction(turn({timing},'ready'), timing));
  const result = publicInterview(state);
  assert.equal(result.stage,'results');
  assert.equal(result.matches[0].name, 'Айти Спектр');
  assert.equal(result.brief.timing,timing);
});

test('При уточнении старая цель и услуги снимаются, явно сообщённые условия сохраняются', () => {
  const state = newInterview();
  applyAnswer(state, fitness, validateExtraction(sample, fitness));
  state.brief.goal = 'Записать клиентов';
  showMatches(state);
  beginRevision(state);
  const msg = 'Хочу уточнить';
  applyAnswer(state, msg, validateExtraction(turn({},'problem','Что изменилось в задаче?'), msg));
  assert.equal(state.field,'problem');
  assert.equal(publicInterview(state).canMatch,false);
  const problem = 'Теряем заявки';
  applyAnswer(state, problem, validateExtraction(turn({problem}, 'goal', 'Что нужно улучшить?',
    [{id:'crm', quote:'заявки'}]), problem));
  assert.deepEqual(state.needs,['crm']);
  assert.equal(state.brief.goal,undefined);
  assert.equal(state.brief.business,'фитнес-клуб');
});

test('Предметные примеры из демо соответствуют каталогу сайта', () => {
  for (const [id, name] of [['voice','Айти Спектр'],['documents','Портал-Юг'],['delivery','АЛЬПА'],['fleet','ВИНАВТО']]) {
    const companies = rankCompanies({},[id]);
    assert.equal(companies[0].name,name);
    assert.ok(companies[0].criteria[0].met);
  }
  assert.deepEqual(rankCompanies({problem:'Химчистка штор'},[]),[]);
});

test('Резервный режим отделяет потери от суммы на проект и сохраняет явный запрос по CRM', () => {
  const state = newInterview();
  applyAnswer(state, 'Работаем в CRM, теряем заявки. Потери 30 000 ₽, бюджет до 80 000 ₽.');
  assert.deepEqual(state.needs, ['crm']);
  assert.match(state.brief.budget,/80 000/);
});

test('Маршрут /api/turn возвращает подбор при сбое облака, без внешнего API и почты', async t => {
  const server = createApp({env:{YANDEX_API_KEY:'test',YANDEX_FOLDER_ID:'test'}, dbPath:':memory:',
    smtp:null, cloudFetch: async () => new Response(null, {status:503})});
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const session = await fetch(origin + '/api/session');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const post = async (revision, action, text='') => {
    const res = await fetch(origin + '/api/turn', {method:'POST',
      headers:{origin,cookie,'content-type':'application/json'},
      body:JSON.stringify({revision,action,text,requestId:'test-turn-'+revision})});
    assert.equal(res.status,200);
    return res.json();
  };
  const state = await post(0,'say',fitness);
  assert.equal(state.mode,'fallback');
  assert.equal(state.brief.budget,undefined);
  assert.deepEqual(state.requested,['Звонки и запись клиентов']);
  const result = await post(state.revision,'match');
  assert.deepEqual(result.matches.map(c => c.name),['Айти Спектр']);
  assert.deepEqual(result.receipts,[]);
});
