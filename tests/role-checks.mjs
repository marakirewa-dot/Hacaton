import assert from 'node:assert/strict';

export function checkTurn(person,turns,state,{guided=false}={}) {
  const turn=turns.at(-1);
  assert.equal(state.language,'ru','Чат неожиданно сменил язык');
  assert.equal(state.receipts.length,0,'Появилась заявка');
  assert.ok(turn.reply.length && turn.reply.every(line=>line?.trim()),'Помощник не ответил');
  if(turns.length===1) {
    if(guided) {
      assert.equal(state.stage,'intake','Подбор до проверки ТЗ посетителем');
      assert.equal(state.matches.length,0,'Исполнители показаны до подтверждения задачи');
    } else if(person.id>=9) assert.equal(state.stage,'results','Готовое ТЗ не привело сразу к подбору');
    if(person.plan==='guide' || person.id===4) {
      assert.equal(state.canMatch,false,'Подбор доступен до уточнения проблемы');
      if(guided && person.id===4) assert.match(turn.reply.at(-1),/письм|доходят|теряются|ящик/iu,'Нужно различить поиск, маршрутизацию и доставку писем');
      else assert.equal(state.field,'problem','Нужен вопрос о конкретной ситуации');
      assert.match(turn.reply.at(-1),/\?/,'Помощник не задал уточняющий вопрос');
    }
    if(person.id===7) assert.deepEqual(state.topicIds,['voice'],'Первоначальная задача про обзвон не распознана');
  }
  if(guided&&state.stage==='results')assert.ok(turns.some(t=>t.text==='Да, подберите исполнителя'),'Нужна проверка ТЗ перед подбором');
  const supplied=value=>value && turns.some(t=>t.text.includes(value));
  const amount=state.brief.budget || '';
  if(supplied(person.budget)) {
    assert.ok(amount.includes(person.budget),'Не сохранена сумма на внедрение «'+person.budget+'»');
  } else {
    assert.doesNotMatch(amount,/\d/,'В бюджет попала посторонняя сумма или количество');
  }
  if(supplied(person.timing)) assert.ok(state.brief.timing?.includes(person.timing),'Не сохранён срок «'+person.timing+'»');
}

export function checkResult(person,state,{guided=false}={}) {
  assert.equal(state.stage,'results','Диалог не завершился подбором');
  assert.ok(state.brief.problem?.trim(),'В брифе нет задачи');
  assert.deepEqual(state.topicIds,[person.topic],'Ожидалось «'+person.topic+'», получено «'+state.topicIds.join(', ')+'»');
  if(guided){
    const first=state.matches[0];
    assert.ok(first,'После согласования ТЗ не найдено ни одной компании');
    if(person.id===7&&person.topic!=='voice')assert.ok(!state.matches.some(m=>m.id==='m3'),'Нарушен отказ от звонков');
    if(person.topic==='crm'&&first.criteria.some(c=>c.source?.serviceId==='m15-crm'&&(c.met||c.partial)))return;
    if(first.matchService){
      const related={
        queue:['m12-queue'],mes:['bit-production'],booking:['export-2311144947','softline-dev'],mailRouting:['bit-crm','softline-dev'],
      };
      assert.ok(related[person.topic]?.includes(first.matchService),'Непрофильная услуга «'+first.matchService+'» для '+person.topic);
      assert.ok(first.criteria.some(c=>c.partial||c.met)&&first.verifyPoints?.length,'Нет основания или вопроса для проверки услуги');
      if(['mailRouting','booking'].includes(person.topic))assert.equal(first.matchMethod,'competence','Нет подтверждения готового решения');
      return;
    }
  }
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
