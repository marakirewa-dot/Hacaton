function starterLabel(id,lang){
  if(lang==='ru'&&id==='exampleFiles')return 'Вносим счета вручную';
  if(lang==='ru'&&id==='exampleStart')return 'Не знаю, с чего начать';
  return tr(id);
}
// Send an example as ordinary text only after a click. Never
// replace a decision, confirmation or a set of choices from the assistant.
function quickReplies(session){
  const {choices,messages,stage,topicIds,specification}=session;
  if(specification?.progress?.adaptive)return choices;
  const last=messages.at(-1);
  if(stage!=='intake'||session.language!=='ru'||last?.role!=='assistant'||
     choices.length!==1||choices[0].text!=='Пока не знаю')return choices;
  const slot=specification?.progress?.next;
  const topic=topicIds?.[0];
  const q=last.text.trim().split('\n').at(-1).toLowerCase().replaceAll('ё','е');
  if(!q.includes('?'))return choices;
  const options=(...items)=>[...items.map(text=>({text,label:text})),...choices];
  const range=(unit,low,high)=>options('До '+low+' '+unit,(low+1)+'–'+high+' '+unit,'Больше '+high+' '+unit);
  if(slot==='Масштаб работы'){
    if(/движений по счету|операций за период/.test(q))return range('операций за период',50,200);
    if(/пересчитываете остатки|сколько.*товар/.test(q))return range('позиций за раз',100,500);
    if(/как часто/.test(q)&&!/сколько/.test(q))return options('Ежедневно','Несколько раз в неделю','Реже раза в неделю');
    const period=/месяц/.test(q)?'в месяц':/недел/.test(q)?'в неделю':/смену/.test(q)?'за смену':
      /(?:в|за) час(?:[ ?,.]|$)/.test(q)?'в час':/день|сутки|ежедневно|сколько писем/.test(q)?'в день':'';
    if(!period)return choices;
    const unit=[[/документ|накладн/,'документов'],[/заказ/,'заказов'],[/посетител/,'посетителей'],
      [/звонк/,'звонков'],[/письм|писем/,'писем'],[/обращен/,'обращений'],[/заявок/,'заявок'],
      [/сообщен/,'сообщений'],[/записей/,'записей']].find(([match])=>match.test(q))?.[1]||
      ({voice:'звонков',messages:'сообщений',booking:'записей',hiring:'откликов',crm:'заявок',
        documentData:'документов',queue:'посетителей'})[topic];
    if(!unit)return options(period==='в день'?'Раз в неделю':'Один раз '+period,'Несколько раз '+period,'Десятки раз '+period);
    return period==='в месяц'?range(unit+' '+period,50,200):range(unit+' '+period,10,50);
  }
  if(slot==='Сфера и участники'){
    if(/талон/.test(q))return options('В клинике, к врачу','В офисе, к специалисту');
    if(!/занимаетесь|сфер|какой.*бизнес/.test(q))return choices;
    if(topic==='documentData')return options('Торговля, бухгалтер','Производство, отдел закупок','Услуги, веду сам');
    if(['voice','booking','messages'].includes(topic))return options('Салон, администратор','Клиника, регистратура','Частная практика, веду сам');
    return options('Магазин, веду сам','Услуги, администратор','Оптовая торговля, менеджеры');
  }
  if(slot==='Текущий процесс'){
    if(/письмо не пришло/.test(q))return options('Клиент звонит сам','Проверяем по списку отправлений');
    if(/разыскиваете письмо/.test(q))return options('Ищу по отправителю','Просматриваю папки вручную');
    if(/кто отвечает клиенту/.test(q))return options('Договариваемся в чате','Назначаем ответственного в CRM');
    if(/с этим справляетесь|первым делом|как.*сейчас.*работ/.test(q))
      return options('Ведём таблицу вручную','Обсуждаем в рабочем чате','Записываю в блокнот');
  }
  if(slot==='Последствия'&&/чем закончил|последств|к чему прив/.test(q))
    return options('Сорвали срок','Пришлось переделать работу','Клиент отказался');
  if(slot==='Пример'&&/что произошло|что случилось/.test(q))
    return options('Забыли ответить клиенту','Дважды ввели одни данные','Не заметили ошибку в отчёте');
  if(slot==='Источники'&&/где|откуда|в каком месте/.test(q))
    return options('Из переписки','Из таблицы','Из учётной системы');
  if(slot==='Ограничения'&&/ограничен|важно.*сохранить/.test(q))
    return options('Без замены программы','Без передачи данных наружу');
  return choices;
}
