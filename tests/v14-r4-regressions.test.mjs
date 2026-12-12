import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAnswer, labels, newInterview} from '../lib/interview.mjs';
import {detectTopics, rankCompanies} from '../lib/matching.mjs';
import {validateExtraction} from '../lib/yandex.mjs';

test('Уточнение до одного нового направления сохраняется при локальном подборе',()=>{
  const state=newInterview();
  state.language='en';
  applyAnswer(state,'We need to search incoming emails.');
  assert.deepEqual(state.needs,['mail']);
  applyAnswer(state,'We do not need email search. Only outgoing calls. Show the companies.');
  assert.deepEqual(state.needs,['voice']);
});

test('Обязательство оставить систему дополняет перенос с неназванным назначением',()=>{
  const integrations = problem => rankCompanies({problem})[0].criteria.map(c=>c.system).filter(Boolean);
  assert.deepEqual(integrations('Нужно переносить счета. Заменять Excel не будем.'),['Excel']);
  assert.deepEqual(integrations('Нужно переносить счета. Работаем в Excel.'),[]);
  assert.deepEqual(integrations('Нужно переносить счета в Google Таблицы. Заменять Excel не будем.'),['Google Таблицы']);
});

test('Сбой АТС остаётся активным после упоминания установленной сети',()=>{
  const problem='Есть Wi-Fi и в АТС обрывается связь.';
  assert.deepEqual(detectTopics(problem),['pbx']);
  const facts=Object.fromEntries(Object.keys(labels).map(field=>[field,field==='problem'?problem:'']));
  const output={facts,needs:[{id:'pbx',quote:'в АТС обрывается связь'}],field:'business',question:'',options:[],reply:''};
  assert.deepEqual(validateExtraction(output,problem).needs,['pbx']);
});

test('Стадия разработки бота не создаёт лишнее направление; отдельный продукт сохраняется',()=>{
  const bot='Нужен прототип чат-бота поддержки';
  assert.deepEqual(detectTopics(bot),['knowledge']);
  assert.deepEqual(detectTopics(bot+' и первая версия отдельного сервиса расчёта стоимости.'),['knowledge','build']);
});
