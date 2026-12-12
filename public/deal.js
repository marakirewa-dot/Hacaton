'use strict';
// A separate walkthrough with example data. It never writes to the deal API.
const cols=['Этап','Кабинет заказчика','Связка и партнёры','Кабинет исполнителя'];
const routes=['Приёмка','Доработка','Спор и возврат'];
const steps=[
['Согласование','Проверьте договор и ТЗ. Порог приёмки — 18 из 20 ошибок, максимум два ложных замечания.','Проверьте предложенные условия и стоимость пилота.','Подписать и отправить',0],
['Входящие у исполнителя','Ваша подпись получена. Ожидается ответ исполнителя.','Подпишите версию заказчика и выставьте счёт на 50 000 ₽.','Подписать и выставить счёт',1],
['Ожидается оплата','Получен счёт. Переведите сумму банку-партнёру.','Дождитесь подтверждения резерва перед началом работ.','Внести 50 000 ₽',0],
['Проверка платежа','Платёж отправлен. Подтверждения банка пока нет.','Резерв ещё не подтверждён.','Показать подтверждение резерва',2],
['Работа над пилотом','Деньги зарезервированы. Ожидайте уведомления о сдаче.','Передайте решение, протокол проверки и подписанный акт.','Сдать работу и подписать акт',1],
['Приёмка · 3 рабочих дня','Протокол указывает 19 из 20 ошибок и одно ложное замечание. Сверьте результат с тестом.','Результат отправлен. Ожидается ответ заказчика.','Принять и подписать акт',0],
['Выплата в обработке','Акт подписан обеими сторонами. Запрос отправлен в банк.','Ждём подтверждения перевода.','Подтвердить выплату',2],
['Сделка закрыта','В архиве доступны документы сделки.','Банк подтвердил выплату 50 000 ₽.'],
['Доработка','Замечание отправлено. В отчёте отсутствует разметка макета № 4.','Исправьте разметку и приложите новый протокол и акт.','Передать исправления',1],
['Спор открыт','Переданы контрольные макеты. Выплата приостановлена.','Приложите исходный отчёт и ответ на замечания.','Отправить пояснения куратору',1],
['Предложение куратора','Куратор предложил расторжение с полным возвратом. Подпишите при согласии.','Рассмотрите предложение куратора. Без согласия сторон возврат не запустится.','Подписать соглашение',0],
['Согласование возврата','Ожидается подпись исполнителя.','Подпишите соглашение о возврате 50 000 ₽ заказчику.','Согласовать возврат',1],
['Банк обрабатывает возврат','Обе подписи получены. Ожидайте зачисления.','Запрос на возврат направлен банку.','Подтвердить возврат',2],
['Деньги возвращены','Банк подтвердил возврат 50 000 ₽.','Сделка закрыта по соглашению сторон.']];
function rowsFor(branch){
  return [
['Условия','Из брифа создаёт сделку на 50 000 ₽. Прикладывает 10 тестовых макетов.','Собирает договор и ТЗ. Фиксирует срок, цену и критерии приёмки.','Сверяет условия и предлагает правки к ТЗ.'],
['Подписи','Подписывает согласованную версию договора и ТЗ.','Оператор ЭДО проверяет обе подписи. Версия документов фиксируется.','Подписывает тот же комплект и направляет счёт.'],
['Резерв','Переводит 50 000 ₽ по реквизитам партнёра.','Банк подтверждает резерв. Статус виден в обоих кабинетах.','Получает уведомление о резерве и начинает работу.'],
['Сдача','Получает результат и сверяет отчёт с контрольным набором.','Сохраняет версию результата и запускает срок проверки в 3 рабочих дня.','Загружает решение, протокол испытаний и подписанный акт.'],
...[
[['Приёмка','Подтверждает результат и подписывает акт.','Проверяет подписи и отсутствие спора. Передаёт банку запрос на выплату.','Получает акт с двумя подписями. Видит статус выплаты.'],['Выплата','Получает архив документов и подтверждение расчёта.','Банк подтверждает перевод 50 000 ₽ исполнителю. Сделка закрыта.','Получает деньги и скачивает документы для бухгалтерии.']],
[['Замечания','Указывает, какие ошибки пропущены, и возвращает работу.','Оставляет деньги в резерве. Сохраняет замечания и первую версию.','Принимает замечания и согласует срок исправления.'],['Новая сдача','Проверяет исправления. Может принять работу или открыть спор.','Возвращает сделку на этап 04. Выплата возможна после приёмки.','Передаёт новую версию результата, отчёта и акта.']],
[['Спор','Прикладывает замечания и контрольные примеры.','Блокирует команду выплаты. Куратор изучает ТЗ, версии и протокол.','Передаёт доказательства и свою позицию куратору.'],['Возврат','Подписывает соглашение о расторжении и возврате.','После двух подписей запрашивает возврат. Банк подтверждает зачисление заказчику.','Подписывает соглашение. Получает копию и статус возврата.']]
][branch]];
}
const rules=['В этом пилоте нужно найти минимум 18 из 20 контрольных ошибок и дать не более двух ложных замечаний. Решение о приёмке принимает заказчик.','Замечания привязаны к версии отчёта. Если срок резерва заканчивается, стороны заранее согласуют дальнейшие действия с банком.','Здесь показан возврат по соглашению сторон. Открытие спора само по себе не даёт права на возврат.'];

const screenNode=document.getElementById('screen');
let branch=0, step=0, version=1;
const historyLog=[];

function element(tag,cls,...children){
  const node=document.createElement(tag);
  node.className=cls;
  node.append(...children);
  return node;
}
const block=(cls,...children)=>element('div',cls,...children);
function icon(i){
  const node=element('span','deal-icon '+['client','shield','provider','document'][i]);
  node.setAttribute('aria-hidden','true');
  return node;
}
function button(label,fn,cls=''){
  const b=element('button',cls,label);
  b.addEventListener('click',fn);
  return b;
}
function money(status,refund){
  const names=['ООО «Пиксель»',status,'ООО «Контур ИИ»'];
  return block('flow',...['Заказчик','Банк-партнёр','Исполнитель'].map((label,i)=>
    block(i===1?'box bank'+(refund?' refund':''):'box',icon(i),element('small','',label),element('strong','',names[i]))));
}
function scheme(){
  const tabs=block('switch');
  routes.forEach((route,i)=>{
    const choice=button(route,()=>{
      branch=i;
      render();
      screenNode.querySelector('.switch .on').focus({preventScroll:true});
    },branch===i?'on':'');
    choice.setAttribute('aria-pressed',String(branch===i));
    tabs.append(choice);
  });
  const matrix=block('grid'+(branch?' alt':''));
  cols.forEach((c,i)=>matrix.append(element('b','head',i?icon(i-1):'',c)));
  rowsFor(branch).forEach((row,i)=>row.forEach((text,j)=>{
    const cell=j?block('',text):element('b','',element('i','',String(i+1).padStart(2,'0')),text);
    if(j)cell.dataset.label=cols[j];
    if(i===5)cell.className='last';
    matrix.append(cell);
  }));
  screenNode.replaceChildren(
    money(['50 000 ₽ до приёмки','50 000 ₽ в резерве','50 000 ₽ к возврату'][branch],branch===2),
    block('row tools',element('h2','','Как проходит сделка'),tabs),
    block('sheet',matrix,block('note',element('b','','Правило сделки. '),rules[branch])));
}
function advance(next,label){
  return button(label,()=>{
    historyLog.unshift(['Заказчик','Исполнитель','Банк'][steps[step][4]]+' · '+label);
    if(step===8)version++;
    step=next;
    render();
  },next===8||next===9?'':'primary');
}
function cabinets(){
  const [title,client,provider,action,actor]=steps[step];
  const docs=[['Договор № 024 и ТЗ · v1',step<1?'Проект':step===1?'Подпись заказчика':'Подписано обеими сторонами']];
  if(step>=2)docs.push(['Счёт на 50 000 ₽','Исполнитель → Заказчик']);
  for(let i=1;step>=5&&i<=version;i++){
    const status=i<version||step===8?'Возвращено с замечаниями':
      step===6||step===7?'Подписано обеими сторонами':step>=9?'Приёмка оспорена':'Подпись исполнителя';
    docs.push(['Протокол и акт · v'+i,status]);
  }
  if(step>=9)docs.push(['Материалы спора',step===9?'Ожидаются пояснения':'Обе позиции получены']);
  if(step>=10)docs.push(['Соглашение о возврате',step===10?'Проект':step===11?'Подпись заказчика':'Подписано обеими сторонами']);
  if(step===7||step===13)docs.push(['Подтверждение банка',step===7?'Выплата':'Возврат']);
  const reserve=step<3?'Резерв не создан':step===3?'Платёж на проверке':step===7?'Выплачено 50 000 ₽':
    step===13?'Возвращено 50 000 ₽':'В резерве 50 000 ₽';
  const reset=button('↺ Начать заново',()=>{step=0;version=1;historyLog.length=0;render()});
  const pair=block('pair');
  [client,provider].forEach((text,i)=>{
    const actions=block('actions');
    if(actor===i)actions.append(advance(step===8?5:step+1,action));
    if(step===5&&i===0)actions.append(advance(8,'На доработку'),advance(9,'Открыть спор'));
    pair.append(element('section','sheet',element('h2','',cols[i?3:1]),element('p','',text),actions));
  });
  const log=element('details','history',element('summary','','Журнал действий · последние сверху'),
    ...historyLog.map(t=>block('',t)),block('','Создан проект сделки из брифа ассистента'));
  log.open=true;
  screenNode.replaceChildren(money(reserve,step>=10),block('row tools',element('h2','',title),reset),pair);
  if(actor===2)screenNode.append(block('row tools','Событие банка · имитация',advance(step+1,action)));
  screenNode.append(block('row tools',element('h2','','Общие документы'),element('small','','Сделка № 024 · доступ у обеих сторон')),
    block('sheet',...docs.map(([name,status])=>block('row doc',element('b','line',icon(3),name),element('em','',status)))),log);
}
function render(){
  const showCabinets = location.hash === '#cabinets';
  for (const button of demoModes) {
    const active = (button.dataset.view === 'cabinets') === showCabinets;
    button.classList.toggle('on', active);
    button.setAttribute('aria-pressed', String(active));
  }
  if (showCabinets) cabinets();
  else scheme();
}
const demoModes = document.querySelectorAll('#deal-demo-nav button');
for (const button of demoModes) {
  button.addEventListener('click', () => {
    location.hash = button.dataset.view === 'cabinets' ? 'cabinets' : '';
  });
}
window.addEventListener('hashchange', render);
render();
