import {inputsFor,impact,rub,num,summary} from './impact.js';
import {practice,scenarios} from './practice.js?v=brief3';
export {trialText} from './practice.js?v=brief3';

function headline(a){
  if(a.net!=null)return rub(a.net)+' в месяц после расходов';
  if(a.gross!=null)return rub(a.gross)+' в месяц до расходов';
  if(a.hours!=null)return (a.hours<0?'Дополнительно ':'Освободится ')+num(Math.abs(a.hours))+' ч в месяц'+(a.capacity!=null?' · '+rub(a.capacity):'');
  return 'Рассчитать выгоду и окупаемость';
}
export function panel(state,send,el,button){
  const {kind,inputs,plan}=state.assessment;
  const panel=el('section','decision'),details=el('details'),head=el('summary');
  head.append('Оценка эффекта',el('b','',headline(impact(kind,inputs))));
  const help=kind==='calls'
    ?'Пропущенные обращения × доля возврата × доля визитов × маржа. Исключите клиентов, которые и так перезвонят. Проверьте долю визитов в пилоте.'
    :'Объём × разница в минутах ÷ 60. Оцените, какую часть времени удастся использовать с пользой. Высвобождение часов само по себе не сокращает расходы.';
  const form=el('form','impact-form');
  const output=el('p','impact-text');
  output.setAttribute('aria-live','polite');
  const fields=inputsFor(kind);
  const read=()=>{
    const x={};
    for(const [key,,max] of fields){
      const field=form.elements[key],value=field.value.replace(/\s+/g,'').replace(',','.');
      const n=Number(value);
      const bad=value&&(!/^\d+(?:\.\d+)?$/.test(value)||n>max||(key==='volume'&&!Number.isInteger(n)));
      field.setCustomValidity(bad?'Укажите '+(key==='volume'?'целое ':'')+'число от 0 до '+num(max):'');
      if(!bad&&value)x[key]=n;
    }
    return x;
  };
  const display=()=>{
    const x=read(),a=impact(kind,x);
    output.classList.toggle('loss',a.net<=0);
    output.textContent=(summary(kind,x)||'Укажите исходные данные. Оставьте неизвестные поля пустыми.')+
      (a.year!=null?' Эффект за первый год с учётом разовых затрат — '+rub(a.year)+'.':'');
  };
  for(const [key,label] of fields){
    const wrapper=el('label','',label),input=el('input');
    input.type='text';
    input.inputMode=key==='volume'?'numeric':'decimal';
    input.maxLength=18;
    input.name=key;
    input.value=inputs[key]??'';
    input.placeholder='Не указано';
    wrapper.append(input);
    form.append(wrapper);
  }
  const submit=el('button','primary','Сохранить расчёт');
  submit.type='submit';
  form.append(output,submit);
  form.oninput=display;
  form.onsubmit=event=>{
    event.preventDefault();
    const x=read();
    if(form.reportValidity())send({kind,inputs:x});
  };
  display();
  details.append(head,el('p','',help),el('p','','Проверьте значения из чата. Укажите фактические затраты или введите ноль, если их нет. Расчёт остаётся в этом диалоге.'),form);
  const exercise=el('div','exercise-line');
  exercise.append(el('span','',state.trial?'Условия проверки добавлены в ТЗ':plan==='reconcile'?'Сверка с CRM · 3 учебные ситуации':'Тайный клиент · 3 учебные ситуации'),
    button(state.trial?'Посмотреть условия':'Проверить до заказа','secondary',()=>{
      if(!form.reportValidity()){details.open=true;form.reportValidity();return;}
      practice(state,trial=>send({kind,inputs:read(),plan:trial}),el,button);
    }));
  panel.append(details,exercise);
  if(plan==='docs')panel.append(el('p','caution','Попросите показать распознавание и загрузку в вашу конфигурацию 1С на одном счёте. Проверьте оба шага отдельно.'));
  if(plan==='hotel')panel.append(el('p','caution','Сравните ответ по правилам отеля с простым ночным автоответом и утренним звонком. Считайте подтверждённые брони.'));
  return panel;
}
export function evidence(card,match,el){
  if(match.proof?.project){
    card.append(el('p','evidence','Пример из каталога — '+match.proof.project+'. Сверьте отрасль и условия со своей задачей.'));
  }
  if(!match.proofs?.length){
    if(match.proofs)card.append(el('span','pilot-history','На площадке пока нет опубликованных результатов пилотов.'));
    return;
  }
  const details=el('details','pilot-history');
  details.append(el('summary','','Учебные результаты · '+match.proofs.length),el('p','','Последние принятые примеры из демо. Участники каталога в испытаниях не участвовали.'));
  for(const p of match.proofs)details.append(el('p','',new Date(p.date).toLocaleDateString('ru-RU',{timeZone:'UTC'})+' · '+
    (scenarios[p.scenario]?.name||'Проверка')+' · сдача № '+p.version+' · заказчик принял '+p.passed+' из '+p.sample+' при пороге '+p.minimum));
  card.append(details);
}
