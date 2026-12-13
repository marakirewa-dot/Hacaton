import test from 'node:test';
import assert from 'node:assert/strict';
import {intakeTurn,amendResults} from '../lib/router.mjs';
import {newInterview,publicInterview} from '../lib/interview.mjs';
import {detectTopics} from '../lib/matching.mjs';
import {responses,turn} from './analyst-fixture.mjs';
import {visitors,nextGuidedLine} from './role-dialogue.mjs';
import {checkTurn,checkResult} from './role-checks.mjs';

const settings={key:'fixture',folder:'fixture',model:'deepseek-v4.1-flash'};
const begin=()=>({...newInterview(),guided:true,language:'ru'});
const approve='Да, подберите исполнителя';
const visible=s=>({...publicInterview(s),receipts:[]});

test('Вводная про ИИ не заменяет описание задачи, потери и количество не становятся бюджетом',async()=>{
  for(const [terms,budget,timing] of [
    ['В день принимаем 300 звонков. Теряем 60 тысяч рублей. На это у меня до 20 тысяч рублей. Первый результат нужен через два месяца.','до 20 тысяч рублей','через два месяца'],
    ['Можем потратить до 150 тысяч рублей. Хорошо бы запустить к концу квартала.','до 150 тысяч рублей','к концу квартала'],
    ['Могу потратить до 35 тысяч рублей. Можно попробовать за шесть недель.','до 35 тысяч рублей','за шесть недель'],
    ['Выручка за месяц 900 тысяч рублей. Теряем 40 тысяч рублей в месяц.',undefined,undefined],
    ['Обрабатываем 7 тысяч заявок в месяц. С бюджетом не определились.',undefined,undefined],
  ]){
    const s=begin();
    await intakeTurn({},s,'Знакомые советуют нейросети. С чего мне начать?');
    assert.equal(s.field,'problem');
    assert.equal(s.brief.problem,undefined);
    await intakeTurn({},s,'На складе расходятся остатки товаров. '+terms);
    assert.match(s.brief.problem,/остатки/u);
    assert.equal(s.brief.budget,budget,terms);
    assert.equal(s.brief.timing,timing,terms);
  }
});

test('Выбор в коротком меню не расходует вызов модели. Подробный план доступен по запросу',async()=>{
  for(const [opening,reply,expected] of [
    ['Нужен ИИ','2','softline-vision'],
    ['Нужна автоматизация','Настроить складской учёт в 1С','m10'],
    ['Нужен сайт','Второй вариант','m17'],
  ]){
    const s=begin(),cloud=responses();
    const say=text=>intakeTurn(settings,s,text,cloud);
    await say(opening);
    await say(reply);
    assert.equal(s.dossier.ready,true);
    assert.equal(s.dossier.concise,true);
    assert.equal(cloud.calls.length,0);
    assert.deepEqual(publicInterview(s).matches,[]);
    await say('Пересобрать ТЗ');
    assert.equal(cloud.calls[0]?.format,'project_brief');
    assert.ok(!s.dossier.concise);
    await say(approve);
    const top=publicInterview(s).matches[0];
    assert.equal(top.matchService||top.id,expected);
  }
  const s=begin(),cloud=responses();
  await intakeTurn(settings,s,'Нужен ИИ',cloud);
  await intakeTurn(settings,s,'Распознавать дефекты на фото, но без отправки данных из цеха',cloud);
  assert.ok(cloud.calls.length,'Свободное уточнение нельзя подменять готовой кнопкой');
});

test('Исправление задачи важнее старого обзвона и прежней классификации модели',async()=>{
  const s=begin();
  const first='У нас частная поликлиника. Сначала думали, что нам нужен исходящий обзвон пациентов.';
  const update='Поговорили с регистратурой. Без звонков. Нужна онлайн-запись пациентов.';
  const say=(text,...replies)=>intakeTurn(settings,s,text,responses(...replies));
  await say(first,turn(first,{next:'detail',question:'Кого и когда нужно предупредить о приёме?'}));
  await say(update,turn(update,{relation:'same',next:'review',question:''}));
  if(!s.dossier.ready)await say('Собрать ТЗ');
  assert.match(s.brief.problem,/без звонков/iu);
  assert.doesNotMatch(s.brief.problem,/исходящий обзвон/iu);
  assert.deepEqual(s.needs,['booking']);
  assert.deepEqual(publicInterview(s).matches,[]);
  await say(approve);
  const result=publicInterview(s);
  assert.equal(result.matches[0]?.matchService,'export-2311144947');
  assert.equal(result.matches[0].matchMethod,'competence');
  assert.ok(!result.matches.some(m=>m.id==='m3'));
  const original=structuredClone(s.brief);
  assert.equal(await amendResults({},s,'Как убедиться, что исполнитель понял последнее уточнение?'),false);
  assert.deepEqual(s.brief,original);
  assert.equal(s.stage,'results');
});

test('Запись партии продукции в журнале не означает бронирование визита к мастеру',()=>{
  const request='Выпуск продукции по сменам записываем на листках. Вчера одну партию записали дважды. Важно, чтобы мастер видел выпуск по каждой партии.';
  assert.deepEqual(detectTopics(request),['mes']);
  assert.deepEqual(detectTopics('Нужна онлайн-запись к мастеру.'),['booking']);
});

test('90 диалогов в режиме сайта от первых слов до подтверждённого подбора',async()=>{
  const ids=Array.from({length:10},(_,i)=>i+1);
  const coverage=new Set();
  for(const person of visitors(ids,'case-1212',9)){
    const s=begin(),turns=[];
    const context=person.id+' / '+person.topic+' / '+person.plan;
    while(s.stage==='intake'&&turns.length<11){
      const view=visible(s),text=nextGuidedLine(person,view,turns);
      assert.ok(text&&!turns.some(t=>t.text===text),context+' / повтор реплики');
      assert.deepEqual(view.matches,[]);
      if(text===approve)assert.ok(s.dossier?.ready,context+' / ТЗ не готово');
      const from=s.messages.length;
      await intakeTurn({},s,text);
      turns.push({text,field:view.field,action:'say',reply:s.messages.slice(from+1).map(m=>m.text)});
      checkTurn(person,turns,visible(s),{guided:true});
    }
    assert.equal(turns.at(-1)?.text,approve,context);
    assert.doesNotMatch(JSON.stringify(s.brief),/Собрать ТЗ|Составьте ТЗ/u,context);
    checkResult(person,visible(s),{guided:true});
    coverage.add(person.id+'-'+person.plan+'-'+person.topic);
  }
  assert.equal(coverage.size,90);
});
