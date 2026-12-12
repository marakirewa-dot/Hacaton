import {fail,field} from './deal-files.mjs';

// Simulation only. All amounts are integer kopecks, rates are basis points.
export const money=n=>(n/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
export function quote(price,count,rate){
  const match=/^(\d{1,8}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[,.](\d{1,2}))?\s*(?:₽|руб\.?|рублей|RUB)?$/iu.exec(price.trim());
  const total=match&&Number(match[1].replace(/\s/g,'')+(match[2]||'').padEnd(2,'0'));
  if(!total||total<100||total>9999999999)fail(422,'Введите стоимость от 1 до 99 999 999,99 ₽.');
  if(!/^[1-5]$/.test(String(count)))fail(422,'Выберите от одного до пяти этапов.');
  const fee=Math.round(total*rate/10000);
  return {total,count:Number(count),rate,fee,net:total-fee};
}

export const balance=row=>row.events.findLast(e=>e.balance)?.balance;
export function begin(q){
  return {...q,accepted:0,paid:0,commission:0,held:0,returned:0,status:'ready'};
}
export const commands=['reserve','submitWork','acceptWork','reviseWork','dispute','refund','resume'];
export const labels={ready:'Ожидает резерва',working:'В работе',review:'На приёмке',disputed:'Спор открыт',paid:'Выплачено',refunded:'Остаток возвращён'};
export function transition(previous,role,action,body){
  const b={...previous};
  const step=b.accepted+1;
  let note;
  const reason=()=>field(body.reason,800);
  if(action==='reserve'&&role==='client'&&b.status==='ready'){
    b.held=b.total;b.status='working';
    note='Заказчик зарезервировал '+money(b.held);
  }else if(action==='submitWork'&&role==='manager'&&b.status==='working'){
    b.status='review';note='Исполнитель сдал этап '+step+' — '+reason();
  }else if(action==='reviseWork'&&role==='client'&&b.status==='review'){
    b.status='working';note='Заказчик вернул этап '+step+' на доработку — '+reason();
  }else if(action==='acceptWork'&&role==='client'&&b.status==='review'){
    // Round cumulative amounts so the last stage always reconciles to the quote.
    const gross=Math.round(b.total*(++b.accepted)/b.count);
    const commission=Math.round(gross*b.rate/10000);
    const net=gross-commission;
    note='Принят этап '+step+'. Исполнителю '+money(net-b.paid)+', комиссия '+money(commission-b.commission);
    b.paid=net;b.commission=commission;b.held=b.total-gross;
    b.status=b.held?'working':'paid';
  }else if(action==='dispute'&&['client','manager'].includes(role)&&['working','review'].includes(b.status)){
    b.before=b.status;b.status='disputed';b.reason=reason();
    note='Открыт спор по этапу '+step+' — '+b.reason;
  }else if(role==='admin'&&b.status==='disputed'&&['refund','resume'].includes(action)){
    if(action==='refund'){
      b.returned=b.held;b.held=0;b.status='refunded';
      note='Администратор вернул заказчику '+money(b.returned);
    }else{
      b.status=b.before;note='Администратор возобновил сделку';
    }
    note+=' — '+reason();
    delete b.reason;delete b.before;
  }else fail(409,'Действие недоступно для этой роли или этапа.');
  return {balance:b,note};
}
