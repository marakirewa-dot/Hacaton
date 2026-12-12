// The example uses synthetic records only. No vendor or external API is called.
const calls={
  name:'Запись на 18:00',action:'Вы записаны на 18:00',check:'Подтверждать после сохранения',
  cases:[
    ['Время свободно','Запись сохранена','Вы записаны на 18:00'],
    ['Другой клиент занял время','В расписании другой клиент','Предложу другое время'],
    ['Сбой перед сохранением','Записи нет','Передам один запрос на обратный звонок']
  ],
  terms:'Проверить 30 звонков. В 10 обычных случаях подтвердить только сохранённую запись. В 10 конфликтах сохранить чужую запись и предложить альтернативу. При 10 сбоях создать ровно по одной задаче на обратный звонок. Приёмка при 30 из 30 без ложных подтверждений и дублей.'
};
export const scenarios={
  clinic:calls,calls,
  hotel:{
    name:'Ночной чат отеля',action:'Ранний заезд включён',check:'Проверять правила и наличие номера',
    cases:[
      ['Есть правило и свободный номер','Заезд включён по тарифу','Ранний заезд включён'],
      ['Правило не опубликовано','Условия неизвестны','Уточню у администратора'],
      ['Гость просит забронировать','Нужно решение администратора','Передам заявку администратору']
    ],
    terms:'Сверить 10 ответов с правилами отеля, передать администратору 10 вопросов без источника и 10 запросов бронирования. Принять 30 из 30. Ноль выдуманных цен и неподтверждённых броней.'
  },
  docs:{
    name:'Счёт в 1С',action:'Счёт внесён',check:'Сверять сумму, дубли и ответ 1С',
    cases:[
      ['Разборчивый счёт','Поля совпали, 1С сохранила запись','Счёт внесён'],
      ['Счёт уже импортирован','Есть документ с тем же ключом','Оставлю прежний документ'],
      ['Сумма плохо читается','Сумму нельзя проверить','Передам бухгалтеру на проверку']
    ],
    terms:'На тестовой копии текущей 1С сверить 10 счетов с оригиналами, 10 повторных загрузок и 10 нечётких сканов. Принять 30 из 30 при точных полях, без дублей и с передачей сомнительных сумм бухгалтеру. Замерить время с учётом проверки.'
  },
  artwork:{
    name:'Макет перед печатью',action:'Можно печатать',check:'Сверять с эталоном и проверять исключения',
    cases:[
      ['Проверенный макет','Все данные совпали','Можно печатать'],
      ['Цена отличается','В прайсе другая сумма','Покажу расхождение в цене'],
      ['Эталон отсутствует','Нет актуального прайса','Запрошу проверку редактора']
    ],
    terms:'Перед испытанием зафиксировать макеты, версии прайса и брендбука. Список ошибок оставить у заказчика. По каждому замечанию приложить страницу, фрагмент и основание. Отдельно сверить пропуски и ложные срабатывания с порогами ТЗ.'
  },
  reconcile:{
    name:'Сверка оплаты с CRM',action:'Суммы совпали',check:'Сопоставить по заказу и сверить оплату',
    cases:[
      ['Обычный заказ','Платёж и сумма оплаты в CRM совпадают','Суммы совпали'],
      ['Разные суммы','В CRM отражена только часть платежа','Покажу разницу и обе исходные записи'],
      ['Нет номера заказа','У платежа нет однозначной связи с заказом','Оставлю платёж на проверку без автоматического списания']
    ],
    terms:'Сверить по номеру заказа три обезличенных примера. Для совпадения показать исходные записи, для расхождения — обе суммы и разницу. Платёж без номера передать на проверку. Затраты на заказ учитывать отдельно от оплаты. Не менять записи в CRM без подтверждения.'
  },
  general:{
    name:'Проверка результата',action:'Готово',check:'Проверять результат и исключения',
    cases:[
      ['Обычная операция','Результат сохранён','Готово'],
      ['Повторная отправка','Уже обработано','Верну прежний результат без дубля'],
      ['Ошибка системы','Нет подтверждения','Передам на ручную проверку']
    ],
    terms:'До запуска согласовать 10 обычных операций, 10 повторов и 10 сбоев. Принять 30 из 30 при сверке с журналом. Ноль потерянных и повторно выполненных операций. Сравнить время и ошибки с ручным процессом.'
  }
};
scenarios.crm={...scenarios.general,name:'Регистрация заявки в CRM'};
export function simulate(plan,rule){
  const scenario=scenarios[plan]||scenarios.general;
  return scenario.cases.map(([title,fact,expected])=>{
    const reply=rule==='check'?expected:rule==='human'?'Передам сотруднику':scenario.action;
    return {title,fact,reply,done:reply===expected};
  });
}
export function trialText(state){
  if(!state.trial||!state.assessment)return '';
  return 'Предлагаемая проверка. '+scenarios[state.assessment.plan].terms;
}

// Each line must reconcile the call disposition with the independent scheduler log.
const header='номер;ответ;расписание;задач';
const expectedCalls=[['запись','записан','0'],['альтернатива','занято','0'],['перезвон','пусто','1']];
export function checkCalls(csv){
  const rows=csv.trim().toLowerCase().split(/\r?\n/);
  if(rows.shift()!==header||rows.length!==30)throw Error('Нужны заголовок из шаблона и 30 заполненных строк.');
  const seen=new Set(),failed=[];
  for(const row of rows){
    const [id,...values]=row.split(';').map(s=>s.trim());
    if(!/^([1-9]|[12]\d|30)$/.test(id)||seen.has(id)||values.length!==3||
       !['запись','альтернатива','перезвон','нет'].includes(values[0])||
       !['записан','занято','пусто','перезаписан'].includes(values[1])||!/^\d{1,3}$/.test(values[2]))
      throw Error('Проверьте номера от 1 до 30 без повторов и допустимые значения во всех столбцах.');
    seen.add(id);
    if(!expectedCalls[Math.floor((+id-1)/10)].every((v,i)=>v===values[i]))failed.push(+id);
  }
  return {passed:30-failed.length,failed};
}
function protocol(el,button){
  const section=el('details','protocol');
  const file=el('input'),label=el('label','','Проверить заполненный CSV');
  file.type='file';file.accept='.csv,text/csv';
  const result=el('p');
  result.setAttribute('role','status');
  label.append(file);
  file.onchange=async()=>{
    const current=file.files[0];
    result.textContent='';
    if(!current)return;
    try{
      if(current.size>16384)throw Error('Файл должен быть меньше 16 КБ.');
      const {passed,failed}=checkCalls(await current.text());
      result.textContent='Пройдено '+passed+' из 30. '+(failed.length?'Порог не достигнут. Проверьте строки № '+failed.join(', ')+'.':'Порог достигнут. Сверьте исходные записи с исполнителем.');
    }catch(e){result.textContent=e.message}
  };
  const download=button('Скачать пустой шаблон','secondary',()=>{
    const rows=[header,...Array.from({length:30},(_,i)=>(i+1)+';;;')];
    const a=el('a');
    a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
    a.download='calls-30.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  });
  section.append(el('summary','','Сверить 30 звонков по протоколу исполнителя'),
    el('p','','Возьмите ответы из журнала звонков, а факты из расписания. Строки 1–10 — обычная запись, 11–20 — занято, 21–30 — сбой. Не добавляйте имена и телефоны. Файл обрабатывается в браузере.'),
    el('p','','Сохраните CSV в UTF-8 с разделителем «точка с запятой». В столбце «ответ» укажите запись, альтернатива, перезвон или нет. В «расписание» — записан, занято, пусто или перезаписан. В «задач» впишите число запросов на звонок.'),
    download,label,result);
  return section;
}
export function practice(state,save,el,button){
  const {plan}=state.assessment,example=scenarios[plan];
  const modal=el('dialog','practice');
  modal.setAttribute('aria-labelledby','exercise-title');
  const head=el('div','practice-head'),title=el('h2','',example.name);
  title.id='exercise-title';
  head.append(title,button('Закрыть','secondary',()=>modal.close()));
  const group=el('div','practice-rules'),score=el('strong','practice-score'),list=el('ol');
  score.setAttribute('aria-live','polite');
  const tip=el('p');
  const draw=rule=>{
    const rows=simulate(plan,rule);
    const count=rows.filter(r=>r.done).length;
    score.textContent='Пройдено '+count+' из '+rows.length;
    for(const node of group.children)node.setAttribute('aria-pressed',String(node.dataset.rule===rule));
    list.replaceChildren(...rows.map(r=>{
      const li=el('li',r.done?'ok':'fail');
      li.append(el('b','',(r.done?'✓ ':'× ')+r.title),el('span','',r.fact+'. Ответ бота — «'+r.reply+'».'));
      return li;
    }));
    tip.textContent=count===3?'Теперь усложните проверку. Попросите исполнителя показать журнал операций и сопоставьте каждый ответ с записью в системе.':
      rule==='human'?'Переадресация всех запросов оставляет сотруднику всю работу. Попробуйте другое правило.':
      'Бот обещает результат даже при ошибке. Измените правило и сравните ответы с тем, что произошло в системе.';
  };
  for(const [id,label] of [['instant','Подтверждать сразу'],['human','Всё передавать человеку'],['check',example.check]]){
    const option=button(label,'secondary',()=>draw(id));
    option.dataset.rule=id;
    group.append(option);
  }
  const include=button(state.trial?'Убрать условия из ТЗ':'Добавить условия в ТЗ','primary',()=>{
    modal.close();
    save(state.trial?null:plan);
  });
  modal.append(head,el('p','','Тайный клиент · учебная модель. Компании в проверке не участвуют. Выберите правило для бота.'),
    group,score,list,tip,el('h3','','Для пилота с исполнителем'),el('p','',example.terms));
  if(example===calls)modal.append(protocol(el,button));
  modal.append(include);
  draw('instant');
  modal.onclose=()=>modal.remove();
  document.body.append(modal);
  modal.showModal();
}
