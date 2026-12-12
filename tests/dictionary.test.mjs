import test from 'node:test';
import assert from 'node:assert/strict';
import {dictionary,dictionaryHits} from '../lib/dictionary.mjs';
import {serviceDocuments,rankCompanies,detectTopics} from '../lib/matching.mjs';
import {newInterview,applyAnswer,showMatches,publicInterview} from '../lib/interview.mjs';
import {retrieveServices} from '../lib/semantic.mjs';
import {tryLocalIntake} from '../lib/router.mjs';
import {understand} from '../lib/yandex.mjs';
import {advise} from '../lib/advisor.mjs';
import {chooseLanguage} from '../lib/dialogue.mjs';

function say(state,text) {
  chooseLanguage(state,{text,language:'auto'});
  if (!tryLocalIntake(state,text)) applyAnswer(state,text);
}

test('Словарь покрывает доступные услуги и находит каждую исходную формулировку',()=>{
 assert.deepEqual(dictionary.services.map(s=>s.id).sort(),serviceDocuments().map(s=>s.serviceId).sort());
 for(const e of dictionary.services){
  for(const phrase of e.phrases) {
    assert.ok(dictionaryHits(phrase).some(h=>h.id===e.id),e.id+' '+phrase);
    const state=newInterview();
    say(state,phrase);
    assert.ok(publicInterview(state).canMatch,phrase);
    say(state,'Покажите варианты');
    const {matches}=publicInterview(state);
    assert.ok(matches.some(m=>m.criteria.some(c=>c.source?.serviceId===e.id)),e.id+' '+phrase);
  }
 }
});
for(const [query,id] of [
 ['В магазине после ревизии нашли недостачу','m10-trade'],
 ['На складе цифры расходятся','m10-trade'],
 ['Никто не берёт трубку','m3-voice'],
 ['Никто не отвечает на телефон','m3-voice'],
 ['После пересчёта товара цифры не совпадают','m10-trade'],
 ['У нас менеджеры забывают про клиентов','m15-crm'],
 ['Сотрудники ходят без касок','m17-video'],
 ['Вручную склеиваем сводки из пяти файлов','m11-reports'],
 ['На фасаде пошли трещины','m6-inspection'],
 ['В цеху не вижу выработку по сменам','m4-mes'],
 ['Нужно напоминать о визитах по телефону','m3-outbound'],
 ['Сисадмин уволился','m2-it-outsourcing']
])test('Подбор по смысловым группам: '+query,()=>{
 const doc=retrieveServices(query,1)[0];
 assert.equal(doc.serviceId,id);
 const s=newInterview();applyAnswer(s,query);showMatches(s);
 const top=publicInterview(s).matches[0];
 assert.equal(top?.id,doc.companyId);
 assert.ok(top.criteria.some(c=>c.source?.serviceId===id));
 if(top.matchMethod==='dictionary'){
  assert.equal(top.score,null);assert.equal(top.coverage,'partial');
 }
});
test('Отрицания, общие слова и неподтверждённые возможности',()=>{
 for(const q of ['Больше не нужен обзвон клиентов','Все берут трубку','Хочу оптимизировать работу','Ищем лидера команды','На складе цифры сходятся',
   'Письма доходят','Ищем письменные договоры','Нет проблем с обзвоном','Больше не пропускаем звонки',
   'На складе всё в порядке. Есть недостача времени','Проблема на складе, у другого отдела недостача',
   'На складе люди каждый день по очереди проверяют коробки и записывают номер машины при выезде из ворот потом выяснилась недостача',
   'У нас на складе уже очень давно прекрасно работает современная система учета и совсем в другом месте недостача']){
  assert.deepEqual(dictionaryHits(q),[],q);
 }
 for(const problem of ['Не работает офисная АТС','Сделайте сайт для автоматической проверки баннеров в Figma','Нужен ИИ для генерации BIM из эскиза',
   'Нужен чат-бот, который будет ставить диагноз пациентам','Видеонаблюдение для поиска царапин на фото']){
  assert.deepEqual(rankCompanies({problem},detectTopics(problem)),[],problem);
 }
});
test('Макеты — конкретный вопрос, нет выдуманного плагина Figma',()=>{
 const s=newInterview();
 applyAnswer(s,'У меня рекламный бизнес, и проблема, делать макеты и проверять некому');
 assert.match(s.pendingQuestion,/Какие ошибки/);
 assert.equal(s.choices.length,3);
 applyAnswer(s,s.choices[0].text);
 showMatches(s);
 assert.deepEqual(publicInterview(s).matches,[]);
 assert.match(s.messages.at(-1).text,/проверки макетов/);
});

test('Отказ применяется к подходящей услуге, не отменяя соседнюю задачу',()=>{
  const state=newInterview();
  say(state,'Без исходящего обзвона. Никто не берёт трубку');
  assert.match(state.messages[1].text,/входящий звонок/);
  say(state,'Показать варианты');
  const [first]=publicInterview(state).matches;
  assert.equal(first.criteria[0].source.serviceId,'m3-voice');
  assert.doesNotMatch(first.plainSummary,/обзвон/);
  assert.deepEqual(detectTopics('Сисадмин уволился. Нужен сайт.'),['web','outsourcing']);
  const sheets=newInterview();
  say(sheets,'Вручную склеиваем сводки из пяти файлов');
  say(sheets,'Отчёты больше не нужны. Покажите варианты.');
  assert.deepEqual(publicInterview(sheets).matches,[]);
  assert.deepEqual(rankCompanies({problem:'На складе цифры расходятся, но без 1С'}),[]);
});

test('Конкретная услуга не подтверждает наличие ИИ, цену или срок',()=>{
  const s=newInterview();
  say(s,'Нужен ИИ для CRM. Кто поможет?');
  const [card]=publicInterview(s).matches;
  assert.equal(card.id,'m15');
  assert.equal(card.criteria[0].partial,true);
  assert.match(card.plainSummary,/ИИ.*подтвер/);
  assert.doesNotMatch(card.plainSummary,/₽|рубл|дней/);
});

test('В модель передаются только подходящие подсказки, пустой разбор не теряет задачу',async()=>{
  const s=newInterview();
  const message='Здравствуйте! Обзвон не нужен. Вручную склеиваем сводки из пяти файлов.';
  let input;
  const extracted=await understand({key:'fake',folder:'test',model:'test'},s,message,async(_,options)=>{
    input=JSON.parse(JSON.parse(options.body).input);
    const data={facts:{problem:'',goal:'',tools:'',business:'',budget:'',timing:''},
      needs:[],field:'business',reply:'',question:'',options:[]};
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',
      content:[{type:'output_text',text:JSON.stringify(data)}]}]});
  });
  assert.equal(input.semanticHints.length,1);
  assert.match(input.semanticHints[0].service,/отчётности/);
  assert.doesNotMatch(JSON.stringify(input.semanticHints),/обзвон|Элемент|https:|@/i);
  applyAnswer(s,message,extracted);
  assert.equal(s.brief.problem,message);
  assert.match(s.messages[1].text,/сводки/);
  showMatches(s);
  const [card]=publicInterview(s).matches;
  assert.equal(card.criteria[0].source.serviceId,'m11-reports');
  assert.equal(card.score,null);
  assert.match(card.criteria[0].source.url,/^https:\/\//);
});

test('Вопрос после подбора уточняет услугу в рамках выбранных компаний',async()=>{
  const s=newInterview();
  say(s,'Никто не берёт трубку. Кто поможет?');
  const saved=structuredClone(s);
  const answer=await advise({},s,'А можно напоминать о визитах по телефону?',false);
  assert.match(answer.text,/Айти Спектр/);
  assert.match(answer.text,/обзвон/);
  const changed=await advise({},s,'А если на складе цифры расходятся?',false);
  assert.match(changed.text,/Уточнить задачу/);
  assert.doesNotMatch(changed.text,/Айти Спектр/);
  assert.deepEqual(s,saved);
});
