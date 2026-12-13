import {ticketPrompt,networkPrompt} from './task-context.mjs';
import {fold} from './language.mjs';

const ask=(slot,question,options=[],why='',proposal='')=>({slot,question,options,why,proposal});
const skip='Пока не знаю';
const later='Пока без суммы и даты';
const conditions=ask('conditions','Есть ли важные условия для запуска, например срок, предел расходов или программа, которую нужно сохранить?',
  [later,'Сначала нужна оценка стоимости','Оставить текущие программы'],'Для предварительной оценки точную сумму называть не обязательно.');
const business=ask('business','Чем вы занимаетесь и кто сейчас с этим работает?',[],
  'Достаточно пары слов, например «магазин, заказы веду сам».');
const example=ask('problem','Вспомните последний случай, когда что-то пошло не так. Что случилось?',[],
  'Можно начать с одной фразы, без технических подробностей.');
const startingPoints=ask('problem','Что сейчас больше всего мешает работе?',
  ['Теряются заказы','В цифрах что-то не сходится','Всё приходится переписывать вручную','Не успеваем отвечать клиентам']);
const volume=ask('volume','Как часто это бывает или сколько таких случаев за обычный день?',[], 'Можно назвать порядок величины или пропустить.');
const outcome=ask('goal','Как вы поймёте, что стало лучше?',[], 'Например, что вы сможете увидеть или сделать без ручной проверки.');
const method=ask('method','Как вы сейчас с этим справляетесь?',[], 'Можно назвать привычную программу или просто описать один шаг.');
const effect=ask('impact','Чем закончился последний такой случай?',[], 'Это поможет выбрать, какую часть работы исправить первой.');
const agree=(goal,question)=>ask('goal',question,['Да, так подойдёт','Хочу другой результат'],goal,goal);
export const review=ask('review','Всё верно или хотите что-то поправить?',['Да, подберите исполнителя','Хочу поправить']);
export const adjust=ask('adjust','Что поправить в описании?',[],'Напишите, что изменилось. Остальные детали сохраню.');
export const sideQuestion=ask('aside','Отчёт нужен для контроля этих же заказов или это отдельная задача?',
  ['Сначала разберёмся с заказами','Нужен отчёт по этим заказам','Перейдём к отчётам'],
  'Сохраню всё, что вы рассказали об обработке заказов.');
export const connection=ask('aside','Как это связано с тем, что уже обсудили?',
  ['Это часть той же задачи','Вернёмся к прежней задаче','Начать с новой задачи'],
  'Пока оставлю прежнюю задачу и результат без изменений.');
const profile={
  inbox:{
    issue:ask('issue','Письма не доходят, их трудно найти или сотрудники забывают на них ответить?',
      ['Не доходят до почтового ящика','Трудно найти письма','Забываем отвечать на письма'],
      'Вспомните последнее потерянное письмо. Так проще отличить проблему доставки от трудностей в работе команды.'),
    source:ask('source','Где работают с этими письмами?',['В общем ящике','У каждого свой ящик','Почта связана с системой заявок']),
    volume:ask('volume','Как часто это случается и сколько писем приходится разбирать?')
  },
  orders:{
    break:ask('break','Что чаще срывается — не успеваете подтвердить заказ покупателю или теряете из виду, что ещё не отправили?',
      ['Не успеваю отвечать и подтверждать','Не вижу, что ещё не отправлено','И то, и другое сразу'],
      'Чтобы порядок держался даже в загруженный день, важно найти момент, когда заказ теряется.'),
    source:ask('source','Откуда приходят заказы?',['По телефону','В переписке','По телефону и в переписке','С сайта'],
      'Если заказ приходит в нескольких местах, важно учесть каждый канал.'),
    method:ask('method','Куда попадает новый заказ в момент обращения?',
      ['Сначала в голове, записываю позже','Сразу в таблицу','Записываю в блокнот','Остаётся в переписке'],
      'Вспомните последний заказ, который пришлось искать.'),
    impact:ask('impact','Как вы в последний раз заметили, что заказ пропустили?',
      ['Покупатель написал или позвонил сам','Заметил при проверке отправок','Нашёл при просмотре переписки']),
    volume:ask('volume','Сколько заказов обычно приходит за день, хотя бы примерно?',[], 'От этого зависит, хватит ли простого списка или стоит автоматизировать часть работы.'),
  },
  money:{
    issue:ask('issue','Что именно не сходится — денег на счёте меньше, чем в отчёте, непонятны списания или неясно, сколько приносит заказ?',
      ['На счёте меньше, чем в отчёте','Непонятно, на что уходят деньги','Неясно, сколько остаётся с заказа'],
      'Сначала отделим разницу в остатках от вопроса о расходах. Суммы и реквизиты здесь не нужны.')
  },
  cash:{
    position:ask('position','Где сумма больше, если сравнить на одну дату?',
      ['В банке больше, чем в отчёте','В банке меньше, чем в отчёте','Бывает по-разному'],
      'По этому признаку можно выбрать, с каких операций начинать проверку. Суммы не нужны.'),
    source:ask('source','Где вы смотрите расчётный остаток, с которым сравниваете банк?',
      ['В Excel','В 1С','В отчёте бухгалтера','В таблице, которую веду сам'],
      'Сверка начинается с двух источников. Один уже известен — банк.'),
    period:ask('period','За какой период вы заметили расхождение?',['За день','За неделю','За прошлый месяц','Расходится регулярно'],
      'Оба остатка нужно сравнить на одну дату. Точные суммы присылать не нужно.'),
    method:ask('method','Когда видите разницу, как проверяете её сейчас?',
      ['Смотрю только итоговые остатки','Вручную сверяю операции','Пока никак не проверяю']),
    goal:ask('goal','Какой результат оказался бы для вас полезнее?',
      ['Найти, из-за каких операций возникла разница','Получать сверку с расхождениями регулярно','Нужны и разбор, и регулярная сверка'],
      'Можно начать с одного периода или наладить повторяемую проверку.'),
    volume:ask('volume','Много ли движений по счёту за этот период?',[], 'Для оценки достаточно примерного числа операций. Можно пропустить.')
  },
  documents:{
    types:ask('types','Из каких документов нужно брать данные?',['Счета','Накладные','Счета и накладные']),
    fields:ask('fields','Что именно переносите из документа?',['Сумму и дату','Наименования и количество','Номер и реквизиты']),
    source:ask('source','В файлах можно выделить текст или это изображения страниц?',
      ['Текстовые PDF','Сканы или фото','Бывают и сканы, и текстовые PDF'],
      'Сканы сначала нужно распознать. Для обычного PDF можно проверить прямое извлечение текста.'),
    target:ask('target','Куда должны попадать данные?',['В 1С','В Excel','В CRM']),
    method:ask('method','Как сейчас переносите и проверяете данные?',['Ввожу вручную','Копирую по одному полю','Загружаем файлы, затем исправляем ошибки']),
    volume:ask('volume','Примерно сколько документов проходит за месяц?',[],'Подойдёт приблизительная оценка.'),
    rules:ask('rules','Что делать, если сумма или дата не читается уверенно?',['Показать бухгалтеру до записи','Отложить документ на проверку','Не записывать без подтверждения'])
  },
  queue:{
    flow:ask('flow',...ticketPrompt),
    business:ask('business','Где люди получают талон и к кому приходят на приём?'),
    method:ask('method','Как посетители попадают на приём сейчас?',['Записываем по телефону','Ведём бумажный журнал','Живая очередь без записи']),
    source:ask('source','Как посетителю удобнее получить талон?',['На сайте','В мессенджере','У сотрудника на месте','В терминале']),
    volume:ask('volume','Сколько посетителей приходит за обычный день, хотя бы примерно?')
  },
  network:{
    source:ask('source',...networkPrompt),
    volume:ask('volume','Как часто пропадает связь и надолго ли?',['Несколько раз за день','Каждый вечер','Периодически на несколько минут']),
    impact:ask('impact','Что перестаёт работать при обрыве в первую очередь?',['Касса и терминал','Все рабочие программы','Только компьютеры сотрудников']),
    method:ask('method','Что уже успели проверить или попробовать?',['Перезагружаем роутер','Обращались к провайдеру','Пока ничего'])
  },
  stock:{
    detail:ask('detail','Как расходятся остатки в последнем примере?',['В программе больше, чем на полке','На полке больше, чем в учёте','Товар числится, но его нет']),
    method:ask('method','Где ведёте учёт, с которым сверяете остатки?',['В 1С','В Excel','В МойСклад','На бумаге']),
    impact:ask('impact','В какой момент обнаруживаете расхождение?',['При продаже','При пересчёте','После возврата или списания']),
    volume:ask('volume','Как часто пересчитываете остатки и сколько примерно товаров проверяете?',[])
  }
};
export const labels={
  problem:'Рабочая ситуация',break:'Где теряется заказ',issue:'В чём расхождение',business:'Сфера и участники',
  detail:'Пример',source:'Источники',role:'Кто участвует',flow:'Выдача талонов',method:'Текущий процесс',
  impact:'Последствия',period:'Период сверки',position:'Направление разницы',volume:'Масштаб работы',rules:'Ограничения',goal:'Ожидаемый результат',
  conditions:'Условия запуска',types:'Документы',fields:'Какие данные',target:'Куда перенести',success:'Как проверить',
  review:'Проверка задачи',adjust:'Поправки',aside:'Приоритет'
};

function orderGoal(d){
  const goal=d.confirm&&d.ship?'Вести все заказы в одном месте, сразу видеть, кому ещё нужно ответить, а какие заказы пора отправить.':
    d.confirm?'Записывать каждый заказ при обращении и видеть, кому ещё нужно ответить и подтвердить заказ.':
    d.ship?'Вести список заказов с отметкой об отправке и отдельно показывать всё, что ещё предстоит отправить.':
    'Фиксировать заказ сразу при обращении и видеть, что осталось сделать по каждому покупателю.';
  return agree(goal,'Такой порядок вам подойдёт?');
}

function specialized(d,needs){
  const f=d.facts,p=profile[d.kind];
  const context=!f.business&&!f.role&&business;
  const amount=!f.volume&&(p?.volume||volume);
  const target=!f.goal;
  switch(d.kind){
    case 'inbox':{
      if(!d.mailKind)return [p.issue];
      const [question,goal]={
        mailServer:['Как вы узнаёте, что письмо не пришло?', 'Восстановить доставку и видеть, на каком этапе остановилось письмо, если оно всё же не дошло.'],
        mail:['Как вы сейчас разыскиваете письмо или вложение?', 'Быстро находить нужное письмо и вложения по доступным признакам с переходом к оригиналу.'],
        mailRouting:['Как решаете, кто отвечает клиенту и как узнаёте, что ему уже ответили?', 'Видеть, кто отвечает за обращение, и вовремя замечать письма, оставшиеся без ответа.']
      }[d.mailKind];
      return [!f.source&&p.source,!f.method&&ask('method',question),context,amount,target&&agree(goal,'Это решит вашу задачу?')];
    }
    case 'orders':return [!f.detail&&p.break,!f.source&&p.source,!f.method&&p.method,
      !f.impact&&p.impact,context,amount,target&&orderGoal(d)];
    case 'money':return [!d.moneyFocus&&p.issue,context,!f.source&&ask('source','Где сейчас видны поступления и расходы?',
      ['В банковской выписке','В программе учёта','В своей таблице']),!f.method&&method,d.moneyFocus&&amount,d.moneyFocus&&target&&outcome];
    case 'cash':return [!d.side&&p.position,!f.source&&p.source,!f.period&&p.period,!f.method&&p.method,target&&p.goal,context,amount];
    case 'queue':return [!d.booking&&p.flow,!f.business&&p.business,!f.method&&p.method,!f.source&&p.source,amount];
    case 'stock':return [!f.detail&&p.detail,!f.method&&p.method,!f.impact&&p.impact,context,amount,target&&
      agree('Найти, после какой операции учёт расходится с фактическим количеством, и показать затронутые товары.','Это решит вашу задачу или важен другой результат?')];
    case 'network':return [!f.source&&p.source,amount,!f.impact&&p.impact,!f.method&&p.method,context,target&&
      agree('Найти причину обрывов, восстановить доступ и показать по замерам, что связь стабильна.','Это тот результат, который нужен?')];
    case 'documents':return [!d.types&&p.types,!d.fields&&p.fields,!d.target&&p.target,!f.source&&!(f.volume&&f.rules&&f.method&&f.goal)&&p.source,
      !f.method&&p.method,!f.rules&&p.rules,context,amount,target&&agree('Переносить данные из документов в '+(d.target||'учётную систему')+
      ' с проверкой сомнительных значений до записи.','Такой вариант подойдёт?')];
    default:{
      const topic=needs[0];
      const focus={
        voice:[ask('detail','Что нужно делать при входящем звонке?',['Записывать клиентов','Отвечать на вопросы','Переносить запись','Принять заявку на обратный звонок']),
          ask('method','Кто сейчас отвечает, если линия занята?',['Звоним в ответ позже','Никто не отвечает','Второй администратор'])],
        messages:[ask('detail','По каким вопросам чаще всего пишут?',['Условия и цены','Запись и перенос','Статус заказа']),
          ask('source','Где ведёте переписку?',['В чате на сайте','В мессенджерах','В соцсетях'])],
        booking:[ask('detail','Что сейчас неудобнее всего в записи?',['Трудно подобрать время','Возникают двойные записи','Не видим отмены']),
          ask('method','Где сейчас видно свободное время?',['В программе записи','В таблице','В бумажном журнале'])],
        hiring:[ask('detail','На каком шаге работы с кандидатами теряется время?',['При разборе откликов','При согласовании встречи','При проверке повторных анкет']),
          ask('source','Откуда приходят отклики?',['С сайта вакансий','По почте','Из нескольких источников'])],
        crm:[ask('detail','Где теряется обращение клиента?',['При передаче между сотрудниками','После первого контакта','Когда нужно перезвонить']),
          ask('source','Откуда приходят обращения?',['Из переписки','По телефону','С сайта'])]
      }[topic];
      const detail=focus&&!f.detail&&!f.impact&&focus[0];
      const input=focus&&!f[focus[1].slot]&&focus[1];
      const suggested=d.plan?.result;
      const booking=topic==='voice'&&/записывать|записаться/iu.test(f.detail)&&!f.source
        &&ask('source','Где сейчас видно свободное время?',['В программе записи','В таблице','В бумажном журнале']);
      return [detail,booking,input,!f.method&&input?.slot!=='method'&&method,!f.detail&&!f.impact&&!focus&&effect,
        context,amount,target&&(suggested?agree(suggested,'Это будет полезно или вы хотите получить что-то другое?'):outcome)];
    }
  }
}

export function remaining(d,state){
  if(d.analyst)return d.ready?[]:[ask(d.pending||'goal',state.pendingQuestion||'')];
  const f=d.facts;
  if(!f.problem)return [d.asked.problem?startingPoints:example];
  const questions=specialized(d,state.needs);
  // Skipping estimates and unknown details is fine. Never replace the
  // customer's entire example or an unresolved choice with a default.
  const core=questions.filter(q=>q&&['flow','issue','types','fields','target','goal'].includes(q.slot));
  const pending=questions.filter(q=>q&&(!d.skipped.includes(q.slot)||core.includes(q)));
  if(!f.method&&!f.source&&!f.detail&&!f.impact&&!f.success&&
      !pending.some(q=>['source','detail','method','break','impact','flow','issue'].includes(q.slot))){
    pending.unshift(ask('detail','Что произошло в последний раз, когда это помешало работе?',[],
      'Мне не хватает одного примера, чтобы исполнитель понял, в каком месте менять процесс.'));
  }
  const restricted=f.rules&&f.volume&&f.goal&&f.business&&f.method&&/новую систему не купим|без замены|только из|нельзя|запрещ|оставить текущ/iu.test(f.rules);
  if(!pending.some(q=>q.slot==='issue')&&!d.conditions&&!(state.brief.budget&&state.brief.timing)&&!restricted&&!d.skipped.includes('conditions'))pending.push(conditions);
  return pending;
}

// Keep the draft and the active slot, so a later short answer still has
// context. No new fact, approval or search follows from repeated non-answers.
export function holdDraft(state,question){
  const d=state.dossier;
  const q=question||remaining(d,state)[0]||example;
  const hints={
    problem:'Можно вернуться, когда вспомните один случай из работы, или выбрать близкий пример ниже.',
    goal:'Для подбора нужен ожидаемый результат. Можно описать его одной фразой или вернуться к этому позже.',
    issue:d.kind==='inbox'?'Возьмите одно письмо. Как только станет ясно, пришло ли оно и что с ним случилось, сможем продолжить.':'По одной фразе о деньгах легко ошибиться с подбором. Подойдёт даже пример без сумм и реквизитов.',
    flow:'Для подбора важно, выбирает ли посетитель время заранее. Продолжим, когда будет понятно, как выдавать талон.',
    detail:'Пригодится любой случай из вашей работы. Например, что произошло вчера и что пришлось исправить.'
  };
  const message=hints[q.slot]||'Продолжить можно в любой момент. Достаточно описать, как у вас проходит один обычный случай.';
  d.held=true;
  d.ready=false;
  d.pending=q.slot;
  d.suggestion=q.proposal||'';
  state.stage='intake';
  state.decision=false;
  state.exploring=true;
  state.field=q.slot==='problem'?'problem':'goal';
  state.pendingQuestion='';
  state.generatedChoices=false;
  state.choices=[...q.options.slice(0,4),...(q.slot==='problem'?[]:['Другая задача'])].map(text=>({text,label:text}));
  state.messages.push({role:'assistant',text:(d.facts.problem?'Сохранил черновик. ':'')+
    (d.suggestion?'Предлагаемый результат — '+d.suggestion+' ': '')+message});
}
const inappropriate=/подбор|подобр|показать (?:вам |кто)|кто (?:помож|может помочь)|подрядчик|исполнител|компани[юий]|специалист[аы]? (?:помож|внедр)|бюджет|какой срок|стоимость|контакт|пришлите|пришли |реальн[а-я]* (?:сумм|данн)|как (?:вас зовут|обращаться)|заявку (?:оставить|отправ)/iu;
export function askNext(state,model,prefix='',forced){
  const d=state.dossier;
  const resuming=d.held;
  delete d.held;
  const pending=remaining(d,state);
  // A second pass uses another angle. A skipped fact never comes back as a
  // differently worded demand, even if a model tries to request it again.
  const unasked=pending.filter(q=>!d.asked[q.slot]);
  const interrupted=!resuming&&pending.find(q=>q.slot===d.pending);
  let q=forced||interrupted||unasked[0]||pending[0]||review;
  const previous=state.messages.filter(m=>m.role==='assistant').slice(-14);
  const used=value=>value&&previous.some(m=>fold(m.text).includes(fold(value)));
  const safe=value=>value&&!inappropriate.test(value)&&!used(value);
  let generated=false;
  if(!forced&&model&&model.field==='explore'&&d.kind==='general'&&safe(model.question)){
    const slot=model.research?.next||q.slot;
    const extra=['role','source','detail','rules','impact','method'].includes(slot)&&!d.asked[slot]&&!d.facts[slot]&&
      !d.skipped.includes(slot)&&!d.facts.goal&&Object.keys(d.asked).length<5&&q.slot!=='conditions';
    const candidate=unasked.find(item=>item.slot===slot)||extra;
    if(candidate&&!['conditions','review'].includes(slot)&&!(q.slot==='problem'&&slot!=='problem')){
      const choices=model.options.filter(s=>safe(s)&&!skipWord.test(s)&&!/подберите|покажите|показать|давайте (?:начнем|сначала)/iu.test(s));
      q=ask(slot,model.question.replace(/:\s+/gu,' — '),choices,safe(model.reply)?model.reply:'');
      generated=true;
    }
  }
  if(q.slot==='review'){
    const f=d.facts;
    prefix=[prefix,'Сверим задачу перед подбором. '+[f.problem,f.goal].filter(Boolean).map(s=>s.replace(/[.! ]*$/u,'.')).join(' ')].filter(Boolean).join('\n\n');
  }
  if(!prefix&&!generated&&q.slot!=='review'&&safe(model?.reply)&&model.research?.relation==='question')prefix=model.reply;
  const attempts=d.asked[q.slot]||0;
  if(attempts&&used(q.question)&&q.slot!=='review'&&!q.proposal){
    const alt={
      problem:'С чем вы столкнулись сегодня — что задержалось, потерялось или пришлось переделать?',
      goal:'Что должно появиться у вас на руках, когда работа закончена?',
      issue:d.kind==='inbox'?'Что случилось с последним письмом — не пришло, потерялось в ящике или осталось без ответа?':'Если вспомнить последнюю проверку, где вы увидели разницу?',
      flow:'Когда человеку нужен номер — ещё до визита или уже по приходу?',
      source:({cash:'Как вы получаете вторую цифру для сравнения с выпиской?',orders:'Как с вами связался последний покупатель?'})[d.kind]||'В каком месте появляются исходные данные?',
      method:'Что вы делаете первым делом, когда это происходит?',
      volume:'Какой примерно объём приходится обрабатывать? Можно без точных чисел.',
      conditions:'Что важно учесть перед началом работы? Если условий пока нет, можно пропустить.'
    }[q.slot];
    if(alt&&!used(alt))q={...q,question:alt};
  }
  d.ready=q.slot==='review';
  d.pending=q.slot;
  d.asked[q.slot]=attempts+1;
  d.suggestion=q.proposal||'';
  state.stage='intake';
  state.exploring=!d.ready;
  state.decision=d.ready;
  state.field=q.slot==='problem'?'problem':q.slot==='business'?'business':'goal';
  state.pendingQuestion=q.question;
  const choices=[...q.options];
  if(!['problem','review','aside','adjust','flow','goal','issue','break','conditions'].includes(q.slot)&&choices.length<4&&!choices.includes(skip))choices.push(skip);
  // A single "Пока не знаю" lets the UI supply contextual examples,
  // including quantity ranges. Keep that contract intact.
  if(!d.ready&&d.facts.problem&&d.facts.goal&&state.needs.length&&choices.length>1&&choices.length<4&&
      (d.facts.method||d.facts.source||d.facts.detail||d.facts.impact)&&
      !['adjust','aside'].includes(q.slot)&&!pending.some(p=>['problem','issue','flow','types','fields','target','goal'].includes(p.slot)))
    choices.push('Собрать ТЗ');
  state.choices=choices.map(text=>({text,label:text}));
  state.generatedChoices=generated;
  const intro=prefix||(!used(q.why)?q.why:'');
  state.messages.push({role:'assistant',text:[intro,q.question].filter(Boolean).join('\n\n')});
}
const skipWord=/^(?:не знаю|не понимаю|пока не знаю|давайте сначала на примере|потом|пропустить)/iu;
