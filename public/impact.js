// Empty inputs mean “unknown”. A stated budget is a ceiling, never a quote.
export const definitions = {
  calls: [
    ['volume','Пропущенные обращения за месяц',1e7],
    ['recover','Вернём дополнительно, %',100],
    ['conversion','Доля состоявшихся визитов, %',100],
    ['margin','Маржа за визит, ₽',1e9]
  ],
  work: [
    ['volume','Операций за месяц',1e8],
    ['before','Сейчас, мин на операцию',1e5],
    ['after','С проверкой, мин на операцию',1e5],
    ['hour','Стоимость часа, ₽',1e7],
    ['use','Полезная доля времени, %',100]
  ],
  cost:[['monthly','Расходы в месяц, ₽',1e9],['investment','Разовые затраты, ₽',1e10]]
};
export const inputsFor = kind => [...definitions[kind], ...definitions.cost];
export function validNumbers(kind,obj) {
  const values={};
  if(!['calls','work'].includes(kind))return values;
  for(const [key,,limit] of inputsFor(kind)){
    const n=obj?.[key];
    if(Number.isFinite(n)&&n>=0&&n<=limit&&(!['volume'].includes(key)||Number.isInteger(n)))values[key]=n;
  }
  return values;
}
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
export const num=n=>fmt.format(n);
export const rub=n=>num(n)+' ₽';
export function impact(kind,input) {
  const x=validNumbers(kind,input);
  const a={};
  const known=(...ids)=>ids.every(id=>id in x);
  if(kind==='calls'){
    if(known('volume','recover'))a.calls=x.volume*x.recover/100;
    if(a.calls!=null&&known('conversion'))a.visits=a.calls*x.conversion/100;
    if(a.visits!=null&&known('margin'))a.gross=a.visits*x.margin;
  }else if(known('volume','before','after')){
    a.hours=x.volume*(x.before-x.after)/60;
    if(known('hour'))a.capacity=a.hours*x.hour;
    if(a.capacity!=null&&known('use'))a.gross=a.capacity*(a.capacity<0?1:x.use/100);
  }
  if(a.gross!=null&&known('monthly')){
    a.net=a.gross-x.monthly;
    if(known('investment')){
      a.year=a.net*12-x.investment;
      if(a.net>0)a.months=x.investment/a.net;
    }
  }
  return a;
}
export function summary(kind,input) {
  const a=impact(kind,input),parts=[];
  if(a.visits!=null)parts.push('Дополнительные визиты за месяц: '+num(a.visits)+'.');
  if(a.hours!=null)parts.push((a.hours<0?'Потребуется ещё ':'Освободится ')+num(Math.abs(a.hours))+' ч в месяц'+
    (a.capacity==null?'.':'. Стоимость времени по ставке: '+rub(a.capacity)+'.'));
  if(a.gross!=null)parts.push((kind==='calls'?'Дополнительная маржа':'Ценность использованного времени')+' до расходов: '+rub(a.gross)+' в месяц.');
  if(a.net!=null)parts.push('После расходов: '+rub(a.net)+' в месяц.');
  if(a.net<=0)parts.push('При таких условиях вложения не окупаются. Сначала проверьте более простой вариант.');
  else if(a.months!=null)parts.push(a.months===0?'Разовых затрат нет.':'Простая окупаемость: '+(a.months<0.01?'менее 0,01':num(a.months))+' мес.');
  if(!parts.length)return '';
  if(a.net==null||a.net>0&&a.months==null)parts.push('Для оценки окупаемости заполните недостающие поля в расчёте.');
  return 'Предварительная оценка. '+parts.join(' ');
}
