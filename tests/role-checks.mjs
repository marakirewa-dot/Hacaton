import assert from 'node:assert/strict';

export function checkTurn(person,turns,state) {
  const turn=turns.at(-1);
  assert.equal(state.language,'ru','Чат неожиданно сменил язык');
  assert.equal(state.receipts.length,0,'Появилась заявка');
  assert.ok(turn.reply.length && turn.reply.every(line=>line?.trim()),'Помощник не ответил');
  if(turns.length===1) {
    if(person.id>=9) assert.equal(state.stage,'results','Готовое ТЗ не привело сразу к подбору');
    if(person.plan==='guide' || person.id===4) {
      assert.equal(state.canMatch,false,'Подбор доступен до уточнения проблемы');
      assert.equal(state.field,'problem','Нужен вопрос о конкретной ситуации');
      assert.match(turn.reply.at(-1),/\?/,'Помощник не задал уточняющий вопрос');
    }
    if(person.id===7) assert.deepEqual(state.topicIds,['voice'],'Первоначальная задача про обзвон не распознана');
  }
  const supplied=value=>value && turns.some(t=>t.text.includes(value));
  const amount=state.brief.budget || '';
  if(supplied(person.budget)) {
    assert.ok(amount.includes(person.budget),'Не сохранена сумма на внедрение «'+person.budget+'»');
  } else {
    assert.doesNotMatch(amount,/\d/,'В бюджет попала посторонняя сумма или количество');
  }
  if(supplied(person.timing)) assert.ok(state.brief.timing?.includes(person.timing),'Не сохранён срок «'+person.timing+'»');
}

export function checkResult(person,state) {
  assert.equal(state.stage,'results','Диалог не завершился подбором');
  assert.ok(state.brief.problem?.trim(),'В брифе нет задачи');
  assert.deepEqual(state.topicIds,[person.topic],'Ожидалось «'+person.topic+'», получено «'+state.topicIds.join(', ')+'»');
  // No confirmed mail assignment service. The only related booking service takes calls,
  // which the clinic expressly rules out when switching to self-service.
  if(person.topic==='mailRouting' || (person.id===7 && person.topic==='booking')) {
    assert.equal(state.matches.length,0,'Предложили неподтверждённую или исключённую услугу');
  } else {
    assert.ok(state.matches[0]?.criteria.some(c=>c.id===person.topic && (c.met||c.partial)),
      'У первого исполнителя нет подтверждения нужного направления');
  }
  if(person.id===7 && person.topic==='voice') {
    const evidence=state.matches[0].criteria.find(c=>c.id==='voice').source?.text;
    assert.match(evidence,/горячей линии|входящ/iu,'Обзвон не заменён входящими звонками');
  }
}
