import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {advise} from '../lib/advisor.mjs';
import {applyAnswer, cleanMessage, newInterview} from '../lib/interview.mjs';
import {yandexSettings} from '../lib/yandex.mjs';
import {withLocalAI} from '../lib/windows-ai.mjs';

const names = ['brief-interview','service-routing','acrkk-match','pilot-brief'];
const env = {YANDEX_FOLDER_ID:'test',YANDEX_API_KEY:'test-key',
  YANDEX_SKILLS:JSON.stringify(Object.fromEntries(names.map((name,i)=>[name,{id:'skill_'+i,version:'1'}])))};
const config = yandexSettings(env);
const answer = text => Response.json({status:'completed',output:[
  {type:'message',role:'assistant',content:[{type:'output_text',text:'Загружаю справочник'}]},
  {type:'message',role:'assistant',content:[{type:'output_text',text}]},
]});
const pilot = '1. Подготовьте тестовый звонок.\n2. Проверьте два звонка на одно время.\n3. Сравните с расписанием администратора.';
const sample = () => ({...newInterview(),stage:'results',needs:['voice'],
  brief:{problem:'пропускаем звонки',business:'Фитнес в Анапе',tools:'Секретное название CRM'}});

test('Прямая просьба о вариантах работает в первом сообщении при наличии задачи',()=>{
  const state = newInterview();
  applyAnswer(state,'Клиенты не дозваниваются. Кто поможет?', {facts:{problem:'Клиенты не дозваниваются'},needs:['voice']});
  assert.equal(state.stage,'results');
  assert.match(state.messages.at(-1).text,/Айти Спектр/);
  const unknown = newInterview();
  applyAnswer(unknown,'Покажите варианты',{facts:{},needs:[]});
  assert.equal(unknown.stage,'intake');
});

test('Отказ от услуги исключает её из следующего подбора',()=>{
  const state = newInterview();
  applyAnswer(state,'Нужен сайт и приём звонков',{facts:{problem:'Нужен сайт и приём звонков'},needs:['web','voice']});
  applyAnswer(state,'Сайт не нужен. Только звонки. Покажите варианты.', {facts:{goal:'Только звонки'}, needs:['voice']});
  assert.deepEqual(state.needs,['voice']);
  assert.equal(state.stage,'results');
});

test('Локальные ключи не применяются при внешнем запуске или при явной конфигурации',()=>{
  for (const supplied of [{HOST:'0.0.0.0'}, {AI_OFFLINE:'1'}, {YANDEX_API_KEY:'provided'}])
    assert.equal(withLocalAI(supplied),supplied);
});

test('План использует только выбранные версии навыков и обезличенные данные из справочника', async()=>{
  let request;
  const result = await advise(config,sample(),'Секретное сообщение',true,async (url,options)=>{
    request=JSON.parse(options.body);return answer(pilot);
  });
  assert.equal(result.text,pilot);
  assert.equal(result.mode,'yandex');
  assert.equal(request.store,false);
  assert.deepEqual(request.tools[0].environment.skills,[{type:'skill_reference',skill_id:'skill_3',version:'1'}]);
  assert.equal(request.max_tool_calls,1);
  assert.equal(request.text,undefined);
  assert.doesNotMatch(request.input,/Секретное|Анапе/);
  assert.match(request.input,/Фитнес/);
});

test('Ответ по брифу использует отобранные карточки без доступа к инструментам', async()=>{
  let request;
  const text='Уточните, может ли исполнитель показать связь с вашей системой на тестовом звонке.';
  const result=await advise(config,sample(),'Что проверить?',false,async(url,options)=>{
    request=JSON.parse(options.body);return answer(text);
  });
  assert.equal(result.text,text);
  assert.equal(request.tools,undefined);
  const input=JSON.parse(request.input);
  assert.deepEqual(input.companies.map(c=>c.name),['Айти Спектр']);
  assert.doesNotMatch(request.input,/test-key|@/);
  assert.equal(cleanMessage('Напишите на адрес пример@пример.рф, 999 111-22-33'),'Напишите на адрес [почта], [телефон]');
});

test('Выдуманные пороги приёмки и цены заменяются проверяемым советом',async()=>{
  for(const [isPilot,text] of [[true,pilot+' Достаточно 8 из 10.'],[false,'Подключение стоит точно 30 000 ₽.']]){
    const result=await advise(config,sample(),'Сколько стоит?',isPilot,async()=>answer(text));
    assert.equal(result.mode,'fallback');
    assert.doesNotMatch(result.text,/30 000|8 из 10/);
  }
});

test('Бюджет из брифа можно повторить, но он не подтверждает цену компании',async()=>{
  const state=sample();
  state.brief.budget='до 80 000 ₽';
  const ask = text => advise(config,state,'Что спросить у исполнителя?',false,async()=>answer(text));
  const actual = await ask('Уточните, что именно войдёт в бюджет до 80 000 ₽.');
  assert.equal(actual.mode,'yandex');
  for (const text of ['Внедрение стоит 80 000 ₽.', 'Ваш бюджет 90 000 ₽.', 'Бюджет до 80 000 ₽. За работу нужно 50 тысяч.']) {
    assert.equal((await ask(text)).mode,'fallback');
  }
});

test('После подбора доступен диалог, повторный план берётся из сессии, заявка не отправляется',async t=>{
  let calls=0;
  const server=createApp({env,dbPath:':memory:',smtp:null,cloudFetch:async(url,options)=>{
    calls++;
    const params=JSON.parse(options.body);
    if(params.text) return answer(JSON.stringify({facts:{problem:'Пропускаем звонки',business:'',goal:'',tools:'',budget:'',timing:''},
      needs:[{id:'voice',quote:'звонки'}],field:'business',question:'В какой сфере работаете?',options:[]}));
    return answer(params.tools?pilot:'Попросите показать, как администратор увидит запись.');
  }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const res=await fetch(origin+'/api/session');
  const cookie=res.headers.get('set-cookie').split(';')[0];
  let state=await res.json();
  async function send(action,text=''){
    const r=await fetch(origin+'/api/turn',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
      body:JSON.stringify({action,text,revision:state.revision,requestId:'new-turn-'+state.revision})});
    assert.equal(r.status,200);
    state=await r.json();
    assert.doesNotMatch(JSON.stringify(state),/test-key|skill_0/);
  }
  await send('say','Пропускаем звонки. Кто поможет?');
  await send('consult','Что спросить?');
  assert.match(state.messages.at(-1).text,/администратор/);
  await send('pilot');
  await send('pilot');
  assert.equal(calls,3);
  assert.equal(state.messages.at(-1).text,pilot);
  assert.equal(state.matches[0].name,'Айти Спектр');
  assert.deepEqual(state.receipts,[]);
  await send('refine');
  assert.equal(state.field,'refine');
});
