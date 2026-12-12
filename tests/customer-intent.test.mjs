import test from 'node:test';
import assert from 'node:assert/strict';
import {detectTopics,rankCompanies} from '../lib/matching.mjs';
import {newInterview,applyAnswer,showMatches,publicInterview} from '../lib/interview.mjs';

function interview(...turns) {
  const state=newInterview();
  for (const turn of turns) applyAnswer(state,turn);
  showMatches(state);
  return publicInterview(state);
}

test('Отказ от входящих звонков оставляет исходящий обзвон и соответствующее основание',()=>{
  for (const problem of [
    'Нужен исходящий обзвон.',
    'Не нужны входящие звонки, только исходящий обзвон.',
    'Нужен только исходящий обзвон. Входящие звонки не нужны.',
    'Нужен исходящий обзвон, без входящих звонков.',
  ]) {
    const result=interview(problem);
    assert.deepEqual(result.topicIds,['voice'],problem);
    const [top]=result.matches;
    assert.equal(top?.id,'m3',problem);
    assert.match(top.criteria.find(c=>c.id==='voice').source.text,/обзвон/iu);
    assert.match(top.plainSummary,/обзвон/iu);
    assert.doesNotMatch(top.plainSummary,/отвечает на звонки|входящ/iu);
    assert.ok(top.verifyPoints.some(point=>/обзвон/iu.test(point)));
  }
});

test('Направление звонков учитывается в уточнениях, без отмены полного отказа',()=>{
  assert.equal(interview('Нужен исходящий обзвон.','Входящие звонки не нужны.').matches[0]?.id,'m3');
  assert.equal(interview('Нужна обработка входящих звонков.','Без исходящих звонков.').matches[0]?.id,'m3');
  assert.equal(interview('Нужен исходящий обзвон.','Обзвон не нужен.').matches.length,0);
  for (const s of ['Не нужны входящие звонки','Без входящих звонков','Без обзвона','Нужен обзвон. Без звонков.']) {
    assert.ok(!detectTopics(s).includes('voice'),s);
    assert.deepEqual(rankCompanies({problem:s},['voice']),[],s);
  }
});

test('Отказ от обоих направлений не оставляет рекомендацию по телефонии',()=>{
  for (const refusal of ['Не нужны входящие и исходящие звонки','Не нужны исходящие и входящие звонки','Без входящих и исходящих звонков']) {
    const result=interview('Нужна обработка входящих звонков',refusal);
    assert.deepEqual(result.topicIds,[],refusal);
    assert.deepEqual(result.matches,[],refusal);
  }
});

test('Уточнение меняет направление, сохраняет бриф и подтверждение конкретной услуги',()=>{
  for (const [first,second,expected] of [
    ['Нужна обработка входящих звонков','Не нужны входящие звонки, только исходящий обзвон',/обзвон/iu],
    ['Нужен исходящий обзвон','Не нужен исходящий обзвон, только входящие звонки',/горячей линии/iu],
    ['Пропускаем звонки','Без обзвона',/горячей линии/iu],
  ]) {
    const r=interview(first,second);
    assert.notEqual(r.brief.business,second);
    const [company]=r.matches;
    assert.equal(company?.id,'m3',second);
    assert.match(company.criteria[0].source.text,expected);
    assert.equal(company.proof,null);
    assert.deepEqual(rankCompanies(r.brief).map(m=>m.id),['m3']);
  }
  const state=newInterview();
  for (const text of ['Нужны входящие звонки и исходящий обзвон','Обзвон не нужен','Услуги']) applyAnswer(state,text);
  assert.doesNotMatch(state.pendingQuestion,/обзвон/iu);
});

test('Технопарк может помочь найти площадку, но изготовитель не подтверждён',()=>{
  const [park]=interview('Контрактное производство электроники').matches;
  assert.equal(park.id,'m18');
  assert.equal(park.fitLevel,'partial');
  assert.equal(park.criteria.find(c=>c.id==='hardware').met,false);
  assert.match(park.plainSummary,/изготовител/iu);
  assert.ok(park.verifyPoints.some(p=>/изготов|выпуст/iu.test(p)));
  for (const problem of [
    'Нужен завод, который выпустит 1000 плат по нашим чертежам. Ищем контрактное производство электроники, площадка нам не нужна.',
    'Контрактное производство электроники. Площадка не нужна, нужен сам изготовитель.',
    'Ищем контрактное производство электроники. Нам нужен изготовитель, а не площадка.',
  ]) {
    const result=interview(problem);
    assert.ok(result.topicIds.includes('hardware'));
    assert.ok(result.matches.every(c=>c.id!=='m18'),problem);
  }
  for (const followup of ['Площадка нам не нужна','Без площадки','Технопарк не нужен','Нужен изготовитель, а не площадка','Завод, площадка нам не нужна','Не ищем площадку']) {
    const result=interview('Контрактное производство электроники',followup);
    assert.notEqual(result.brief.business,followup);
    assert.deepEqual(result.matches,[],followup);
    assert.deepEqual(rankCompanies(result.brief),[],followup);
  }
});
