import test from 'node:test';
import assert from 'node:assert/strict';
import {newInterview,applyAnswer,publicInterview} from '../lib/interview.mjs';
import {chooseLanguage} from '../lib/dialogue.mjs';
import {tryLocalIntake} from '../lib/router.mjs';
import {detectTopics} from '../lib/matching.mjs';
import {roles} from './role-personas.mjs';
import {createPerson,nextLine,visitors} from './role-dialogue.mjs';
import {checkTurn,checkResult} from './role-checks.mjs';

test('В каждой роли меняются поведение, задача и человек, а набор воспроизводится по seed',()=>{
  assert.equal(roles.length,10);
  for(const [index] of roles.entries()) {
    const id=index+1;
    const people=[...visitors([id],'повтор',9)];
    const distinct=key=>new Set(people.map(key)).size;
    assert.equal(distinct(p=>p.plan),3);
    assert.equal(distinct(p=>p.topic),3);
    assert.equal(distinct(p=>p.plan+'/'+p.topic),9);
    assert.equal(distinct(p=>[p.name,p.age,p.city].join()),9);
    assert.equal(distinct(p=>[p.first,p.detail].join()),9);
    assert.deepEqual(people[4],createPerson(id,'повтор',4));
    assert.notDeepEqual(people[4],createPerson(id,'другой набор',4));
  }
});

test('У экспертов даже короткие запросы различаются при многократном запуске',()=>{
  const people=[...visitors([9,10],'fresh_3',90)];
  assert.equal(people.length,180);
  assert.equal(new Set(people.map(person=>person.first)).size,people.length);
  assert.deepEqual(people.filter(p=>p.id===10),[...visitors([10],'fresh_3',90)]);
});

const normalize=text=>text.toLowerCase().replace(/[^\p{L}\d]/gu,'');
for(const [index,role] of roles.entries()) test('Текстовый диалог · '+role.title,()=>{
  for(const person of visitors([index+1],'проверка',9)) {
    const state=newInterview(), turns=[];
    while(state.stage==='intake' && turns.length<12) {
      const {field,stage,canMatch,choices,starterExamples}=publicInterview(state);
      const text=nextLine(person,{field,stage,canMatch},turns);
      assert.ok(text && text.length<=1800 && !/undefined|\[object|^\d+$/u.test(text),text);
      const cards=[...choices,...starterExamples].flatMap(c=>[c.label,c.text]).map(normalize);
      assert.ok(!cards.includes(normalize(text)),'Повтор карточки «'+text+'»');
      assert.ok(!turns.some(t=>t.text===text),'Повтор реплики «'+text+'»');
      const from=state.messages.length;
      chooseLanguage(state,{text,channel:'text',language:'auto'});
      if(!tryLocalIntake(state,text)) applyAnswer(state,text);
      const [user,...replies]=state.messages.slice(from);
      assert.deepEqual(user,{role:'user',text});
      turns.push({text,field,action:'say',reply:replies.map(m=>m.text)});
      checkTurn(person,turns,{...publicInterview(state),receipts:[]});
    }
    const result=publicInterview(state);
    checkResult(person,result);
    if(person.plan==='early') assert.equal(turns.at(-1).text,person.early);
    if(person.plan==='defer') assert.equal(turns.filter(t=>t.field==='budget').length,2);
    if(person.id>=9) assert.equal(turns.length,1);
    assert.equal(nextLine(person,result,turns),person.follow);
    assert.equal(nextLine(person,result,[...turns,{action:'consult'}]),'');
  }
});

test('Отмена обзвона вместе с суммой или целью сохраняет онлайн-запись в брифе',()=>{
  for(const detail of ['Бюджет до 130 тысяч рублей.', 'Хочу, чтобы пациент сам выбрал время.']) {
    const state=newInterview();
    applyAnswer(state,'У нас клиника. Нужен исходящий обзвон.');
    assert.equal(state.field,'goal');
    applyAnswer(state,'Без звонков. Нужна онлайн-запись пациентов. '+detail);
    assert.deepEqual(state.needs,['booking']);
    assert.match(state.brief.goal,/онлайн-запись/);
    assert.deepEqual(detectTopics(state.brief.problem+' '+state.brief.goal),['booking']);
  }
});

test('Сообщение от директора и запрос на ответы в директе различаются',()=>{
  assert.deepEqual(detectTopics('Директор просит назначить ответственных за письма и следить за ответами.'),['mailRouting']);
  assert.deepEqual(detectTopics('Клиенты пишут в директ, ответ нужен сразу.'),['messages']);
  assert.deepEqual(detectTopics('Покупатели ждут ответа в директе.'),['messages']);
});
