import {fold} from './language.mjs';
import {trialText} from '../public/practice.js';
import {documentTitle,proposalHeading,publicFact} from './task-context.mjs';
import {workScope} from './work-scope.mjs';
import {linkedTo,professionalLine} from './brief-evidence.mjs';
import {remaining,labels} from './brief-questions.mjs';
import {acceptablePlan,provisionalPlan} from './brief-editor.mjs';
import {emergency} from './analyst.mjs';

const norm=t=>fold(t||'').replace(/[.!? ]+$/u,'');
const sentence=s=>s?s.trim().replace(/[. ]*$/u,'.'):'';
const join=(...items)=>items.filter(Boolean).map(sentence).join(' ');
const sourceName={orders:'Каналы заказов',cash:'Откуда берут данные',documents:'Формат документов',network:'Где пропадает связь',queue:'Получение талона'};
const scopeName={orders:'Заказы',cash:'Операции',queue:'Поток посетителей',network:'Частота и длительность',documents:'Объём документов'};

function orderScope(d){
  const f=d.facts,s=fold(f.source||'');
  const phone=/звон|телефон/.test(s);
  const chat=/переписк|чат|телеграм|telegram|whatsapp|авито|сообщени|мессенджер/.test(s);
  const one=/один человек|работаю од/.test(fold(f.role||''));
  const how=one?'Заполнение должно занимать минимум действий, чтобы один человек успевал вести запись прямо во время обращения.':'По каждой записи должно быть видно, кто сейчас ведёт заказ.';
  const sample=phone&&chat?'Принять заказ по телефону и другой в переписке. В чате повторно спросить о первом заказе.':
    'Принять два заказа из используемых каналов и повторное обращение по первому.';
  const detail=d.ship&&d.confirm?'Упорядочить приём, подтверждение и отправку заказов':
    d.confirm?'Взять под контроль ответы покупателям и подтверждение заказов':
    d.ship?'Организовать учёт заказов и контроль неотправленных заказов':'Организовать учёт и контроль обработки заказов';
  const actions=[
    'Сделать единый список. При обращении записывать канал, время, состав заказа и способ связаться с покупателем. '+how,
    'Разделить отметки о подтверждении и отправке. Из списка должно быть сразу видно, кому ещё нужно ответить и что уже подтверждено, но пока не отправлено.',
    'Повторное сообщение связать с существующим заказом. Если совпадение спорное, показать обе записи для ручной проверки.'
  ];
  if(d.confirm&&!d.ship)actions[1]='Показать обращения без ответа. Разделить отметки «ответили» и «заказ подтверждён», чтобы не потерять заказ во время согласования.';
  if(d.ship&&!d.confirm)actions[1]='Вывести отдельный список неотправленных заказов. После фактической отправки сохранять её дату и убирать заказ из очереди.';
  if(/отч[её]т по этим заказам/iu.test(f.rules))actions.push('Сформировать отчёт по статусам с переходом к исходным заказам.');
  const check=d.confirm&&!d.ship?'Пока покупатель не получил ответ, его обращение видно в списке. Подтверждение отмечается отдельно.':
    d.ship&&!d.confirm?'Отправить один заказ. Второй остаётся в очереди до своей отправки.':
    'Один заказ оставить без подтверждения, другой подтвердить и не отправлять. Оба видны в нужных списках. После отправки второго первый остаётся на контроле.';
  return {title:detail,action:actions.join('\n'),result:'Рабочий список заказов со статусами и короткая инструкция для ежедневной проверки.',
    check:sample+' В учёте ровно два заказа. '+check+(f.impact&&/напом|сам написал/.test(f.impact)?' Пропуск виден без напоминания покупателя.':''),
    questions:[['Состав записи','Какие данные, кроме состава и статуса, нужны при оформлении заказа?']]};
}

function cashScope(d){
  const f=d.facts;
  const recurrent=/регуляр|кажд|повтор|постоян|ежемесяч/.test(fold(f.goal));
  const source=f.source&&/1[сc]|excel|таблиц|отч[её]т бухгалтера/iu.test(f.source)?' Источник расчётного остатка — '+sentence(f.source):'';
  return {
    title:'Найти расхождения между банковским остатком и отчётом'+(recurrent?' и наладить повторную сверку':''),
    action:['Взять выписку и данные отчёта за один и тот же период по одному счёту. Сопоставить начальные остатки и границы периода.'+source,
      'Сравнить поступления и списания по дате, сумме и признаку платежа. Отдельно вывести пропуски, повторы, несовпадения сумм и операции на границе периода.',
      'Для каждой разницы показать обе исходные строки и вклад в итог. Если пары нет, отметить это. Причину считать установленной только после проверки.'+
      (recurrent?' Сохранить правила для следующей выгрузки.':'')].join('\n'),
    result:'Таблица сверки с переходом к исходным операциям. Отдельно показать разницу на начало и конец периода, объяснённую часть и остаток без объяснения.',
    check:'На контрольном периоде с совпадающими данными разница нулевая. '+
      (['more','less'].includes(d.side)?'Затем убрать из отчёта одно '+(d.side==='more'?'поступление':'списание')+
      '. Проверка должна найти именно эту операцию и показать, что на счёте '+(d.side==='more'?'больше':'меньше')+' ровно на её сумму.':
      'По очереди исключить из отчёта одно списание и одно поступление, каждый раз начиная с исходных данных. Проверка находит исключённую строку, показывает верную сумму и направление разницы.')+
      ' После возврата строки итог снова сходится.'+
      (recurrent?' Повторить загрузку без удвоения операций.':''),
    questions:[['Формат выгрузки','В каком формате можно получить обезличенный пример отчёта?']]};
}
const titles={
  stock:'Найти причину расхождений между учётом и фактическими остатками',
  network:'Восстановить стабильное подключение к интернету и проверить результат',
  queue:'Организовать выдачу талонов',
  documents:'Перенести данные из документов в учётную систему',
};

// Two people may sell or reserve the same unit before the other sees its
// status. A journal written at the end of the shift cannot prevent that.
function allocationScope(f){
  const situation=fold([f.problem,f.detail,f.impact,f.goal].filter(Boolean).join(' '));
  const duplicate=/дважды|дво[йеия]|два раз|еще раз|второй раз|повторн|одн[уоа] и т[оу]|одновременно|на одно время|у двоих|один и тот же/.test(situation);
  const sale=/прода(?:ли|л[аи]? |ть|н[оаы])|двойная продаж/.test(situation);
  const booking=/брониро|бронь|заброни|запис[ьи].{0,26}(?:время|дату|прием|окно|визит)|прокат|аренд[ауе]/.test(situation);
  if(!duplicate||!sale&&!booking||/письм|отчет|платеж.{0,12}дважды|чек.{0,10}повтор|постоянн[а-я]* покупател|повторн[а-я]+ продаж[аиу] клиент/.test(situation))return;
  const all=fold(Object.values(f).join(' '));
  const paid=/оплат|принима[ею]т деньги|деньги (?:уже )?(?:взял|принял)/.test(all)&&!/без оплат|без предоплат|оплат[ау] (?:не |уже не )/.test(all);
  const listing=/объявлени|на сайт|с сайта/.test(all);
  if(sale){
    const sync=listing?'При продаже сразу менять статус в объявлении на «Продано». Проверить возможность обновления в действующей системе. Если прямой связи нет, показать сотруднику задание снять объявление и проконтролировать выполнение.':
      'Показывать проданные позиции отдельно. Повторно открыть позицию для продажи можно только после оформленного возврата.';
    return {
      title:'Исключить повторную продажу одной и той же позиции'+(listing?' на месте и через объявление':''),
      action:['Присвоить каждой единице товара свой номер. Все сотрудники проверяют остаток по этому номеру перед подтверждением продажи.',
        'В момент выбора закрепить позицию за одним покупателем. Даже при одновременном обращении второй сотрудник сразу видит, что позиция занята.'+
          (paid?' Повторную оплату заблокировать до списания денег.':'')+' При отмене освободить резерв.',
        sync].join('\n'),
      result:'Общий список с состояниями «Свободно», «В резерве», «Продано» и историей изменений. В каждой записи видны сотрудник и время операции.',
      check:'Два сотрудника одновременно оформляют одну позицию'+(listing?' на месте и по объявлению':'')+'. Завершается только одна продажа.'+
        (paid?' Деньги списываются один раз.':'')+(listing?' В объявлении виден статус «Продано».':'')+
        ' На другой позиции отменить резерв и проверить, что её снова можно продать. Первая позиция остаётся недоступной.'
    };
  }
  return {
    title:'Предотвратить двойное бронирование на одно время',
    action:['Объединить заявки в одном календаре. В записи хранить объект бронирования, начало и конец интервала и кто принял заявку.',
      'Перед подтверждением повторно проверить пересечение с действующими записями. Закрепить время за одной заявкой. Остальным показать ближайшее свободное время.'+
        (paid?' Принимать оплату только после закрепления брони.':''),
      'При отмене освобождать интервал, при переносе сначала проверять новое время. Если оно занято, прежняя запись сохраняется.'].join('\n'),
    result:'Календарь занятости, доступный сотрудникам во всех точках приёма брони. История изменений для каждой записи.',
    check:'Одновременно забронировать один объект на пересекающиеся интервалы из двух заявок. Подтверждение получает один клиент.'+
      (paid?' Второму не предлагается оплата.':'')+' Отменить первую бронь и повторить вторую заявку. Освободившееся время доступно.'
  };
}

function outline(state,brief,d,analysis){
  if(d.analyst||emergency(d.facts.problem)){
    if(d.ready&&d.plan&&acceptablePlan(d.plan,d.facts,d.analyst?.scope==='critical'))return d.plan;
    return provisionalPlan(d);
  }
  if(d.kind==='orders')return orderScope(d);
  if(d.kind==='cash')return cashScope(d);
  if(d.kind==='general'){
    const conflict=allocationScope(d.facts);
    if(conflict)return conflict;
  }
  const all=Object.values(d.facts).join(' ');
  const fallback=workScope(state,{...brief,details:[all,d.fields,d.target].filter(Boolean).join(' ')},analysis);
  let title=titles[d.kind];
  if(d.kind==='inbox')title=({mailServer:'Проверить и восстановить доставку входящих писем',mail:'Упростить поиск писем и вложений',
    mailRouting:'Организовать распределение писем и контроль ответов'})[d.mailKind]||'Выяснить, где теряются письма';
  if(d.kind==='queue')title+=({advance:' по предварительной записи',walkin:' в порядке живой очереди',mixed:' по записи и в живой очереди'})[d.booking]||'';
  if(d.kind==='documents'&&d.target)title='Организовать перенос данных из документов в '+d.target;
  const plan=d.plan||{};
  if(!title&&plan.title&&linkedTo(plan.title,all))title=plan.title;
  if(!title&&state.needs[0]==='voice'&&/входящ|дозвон|пропуска/iu.test(all))title=/запис/iu.test(all)?'Принимать входящие звонки и записывать клиентов на свободное время':'Организовать обработку входящих звонков';
  if(!title)title=d.facts.problem;
  const open=/Возьмите один обезличенный пример|где возникает затруднение/.test(fallback.action);
  const goal=d.facts.goal;
  const custom=!titles[d.kind]&&!state.inquiry;
  const action=custom&&plan.action&&linkedTo(plan.action,all)?plan.action:open?
    'Разобрать реальный случай «'+norm(d.facts.problem)+'». Зафиксировать исходное состояние'+(d.facts.method?' и воспроизвести текущий порядок работы':'')+
    '. На том же примере показать новый порядок с результатом «'+norm(goal)+'». Сохранить исходные данные для сравнения.':fallback.action;
  const check=custom&&plan.check&&linkedTo(plan.check,all)?plan.check:open?
    'Повторить случай самостоятельно по инструкции. Проверить, достигнут ли согласованный результат «'+norm(goal)+'». При неполных данных работа должна остановиться на понятном шаге с возможностью исправления.':fallback.check;
  const deliverable={
    documents:'Настроенный перенос в '+(d.target||'систему учёта')+', таблица соответствия полей и список документов, которые требуют ручной проверки.',
    network:'Журнал замеров до и после работ, описание обнаруженной причины или перечень неподтверждённых версий и порядок действий при новом сбое.',
    queue:d.booking==='advance'?'Форма записи и выдачи талона. Сотрудник видит расписание и может найти запись по номеру талона.':undefined,
    inbox:d.mailKind==='mailRouting'?'Список обращений с ответственным, последним действием и отдельным фильтром писем без ответа.':undefined
  }[d.kind];
  const result=deliverable||(custom&&plan.result&&linkedTo(plan.result,all)?plan.result:fallback.result);
  return {title,result,action,check,questions:open?[]:fallback.questions};
}

// Keep full facts in the dialogue. For the sendable version, reserve space for
// the complete acceptance test and avoid cutting off a condition or a number.
function asText(rows,proposal){
  const limit=3000-documentTitle.length-2;
  const form=items=>[items.map(([name,value])=>name+' — '+value).join('\n'),proposalHeading,proposal.join('\n\n')].join('\n\n');
  let body=form(rows);
  if(body.length<=limit)return body;
  const compact=rows.map(([name,value])=>[name,value]);
  for(const item of compact.slice().sort((a,b)=>b[1].length-a[1].length)){
    const parts=item[1].split(/(?<=[.!?])\s+/u);
    if(parts.length<2||item[1].length<150||/условия|сроки|бюджет|ограничения/iu.test(item[0]))continue;
    item[1]=parts[0];
    body=form(compact);
    if(body.length<=limit)return body;
  }
  // An over-limit edit stays visible to the client with the existing form's
  // character counter. Never silently truncate a word, a price or a deadline.
  return body;
}

export function handoff(state,brief,analysis,interview){
  const d=state.dossier,f={...d.facts,...(d.ready&&d.edited)};
  const plan=outline(state,brief,d,analysis);
  const rows=[];
  const add=(name,value)=>{
    const line=professionalLine(publicFact(value));
    if(line&&!rows.some(([,v])=>norm(v)===norm(line)||norm(line).length>20&&norm(v).includes(norm(line))))rows.push([name,line]);
  };
  add('Задача',d.title||plan.title);
  add('Сфера бизнеса',f.business);
  add('Кто работает',f.role);
  const plainRequest=d.kind==='queue'&&/^(?:(?:мне|нам|хочу|помогите|нужно|надо|организовать|наладить|выдачу|выдать|выдавать|сделать|получать|нужны|электронные) )+талон[а-я]*[.! ]*$/iu.test(f.problem);
  const singleGoal=d.analyst&&norm(d.facts.goal).includes(norm(d.facts.problem));
  if(!plainRequest&&!singleGoal)add('Что происходит',f.problem);
  add(d.kind==='orders'?'Где возникает сбой':'Подробности',f.detail);
  add(sourceName[d.kind]||'Источники',f.source);
  add('Как работают сейчас',f.method);
  add('Последствия',f.impact);
  add('Период сверки',f.period);
  add(scopeName[d.kind]||'Масштаб работы',f.volume);
  if(d.kind==='documents'){
    if(typeof d.types==='string')add('Документы',d.types);
    if(d.fields&&!f.goal?.includes(d.fields))add('Поля документа',d.fields);
    add('Куда перенести данные',d.target);
  }
  add('Желаемый результат',f.goal);
  add('Критерий заказчика',f.success);
  // A constraint can be quoted independently and also be part of a complete
  // goal. Render it once, without leaving a disconnected "если …" fragment.
  const rules=d.analyst&&f.rules?f.rules.split(/(?<=[.!?])\s+/u)
    .filter(part=>norm(part).length<14||!norm(f.goal).includes(norm(part))).join(' '):f.rules;
  add('Условия',rules);
  add('Бюджет',brief.budget);
  add('Сроки',brief.timing);
  const left=remaining(d,state).map(q=>labels[q.slot]);
  const editFields=['problem','business','role','source','method','detail','impact','volume','period','goal','rules','success','budget','timing']
    .filter(k=>d.facts[k]||['problem','business','goal','method','budget','timing'].includes(k))
    .map(k=>[k,({business:'Сфера бизнеса',source:sourceName[d.kind],detail:'Подробности',volume:scopeName[d.kind],
      rules:'Условия',budget:'Бюджет',timing:'Сроки'})[k]||labels[k],d.facts[k]||brief[k]||'']);
  const progress={ready:d.ready,next:labels[d.pending],remaining:left,editFields,
    ...(d.analyst?{adaptive:true,...(d.concise?{concise:true}:{}),custom:['critical','custom'].includes(d.analyst.scope),provisional:d.ready&&(!d.plan||!!d.reviewPending)}:{})};
  if(!d.ready)return {rows,progress,text:'',copy:'',questions:[]};
  const proposed=[];
  const parts=plan.action.split('\n');
  proposed.push(parts.length>1?'Что сделать\n'+parts.map((p,i)=>(i+1)+'. '+p).join('\n'):'Что сделать — '+plan.action);
  if(plan.result&&norm(plan.result)!==norm(f.goal))proposed.push('Что передать — '+plan.result);
  proposed.push('Как проверить — '+plan.check);
  if(plan.open)proposed.push('Что согласовать до запуска — '+plan.open);
  const pilot=!progress.custom&&trialText(interview);
  if(pilot)proposed.push(pilot);
  const text=asText(rows,proposed);
  return {rows,progress,text,proposal:proposed,copy:documentTitle+'\n\n'+text,questions:plan.questions||[],
    analysis:{...analysis,situation:join(f.problem,f.detail),goal:f.goal,action:plan.action,check:plan.check}};
}
