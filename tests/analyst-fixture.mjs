export const fall='Мне нужна система, которая будет тречить людей и если человек упал, вызовет скорую.';
export const where='На удалённых участках. Без камер. Есть браслеты с датчиком движения.';
export const cancel='Напрямую, если человек не отменит сигнал. Нужно передать место падения.';
export const fallQuestion='Как система сможет заметить падение человека, если рядом никого нет?';
export const evidence=(slot,quote)=>({slot,quote});
export const turn=(message,overrides={})=>({
  intent:'project',relation:'same',scope:'custom',evidence:[evidence('goal',message)],needs:[],
  next:'source',reply:'',question:fallQuestion,options:[],...overrides
});
export const first=turn(fall,{scope:'critical',options:['По камерам','По носимому датчику']});
export const second=turn(where,{scope:'critical',evidence:[evidence('detail','На удалённых участках.'),evidence('rules','Без камер.'),
  evidence('source','Есть браслеты с датчиком движения.')],next:'rules',
  question:'В каком случае после сигнала браслета должен начаться вызов скорой?',
  options:['Сразу после обнаружения','Если человек не отменил вызов']});
export const third=turn(cancel,{scope:'critical',next:'review',question:'',
  evidence:[evidence('rules','Напрямую, если человек не отменит сигнал.'),evidence('goal','Нужно передать место падения.')]});
export const proposal={
  title:'Автоматически обнаруживать падение человека и вызывать скорую помощь',
  action:'Распознавать падение по сигналу браслета. Если человек не отменил сигнал, автоматически инициировать вызов скорой и передать место падения.',
  exception:'При недоставке сигнала браслета задействовать запасной канал оповещения.',
  result:'Прототип обнаружения падений с передачей вызова скорой помощи.',
  check:'На стенде имитировать падение и проверить, что имитатор службы принял вызов с местом падения. При отмене сигнала или обычном движении вызов не уходит.',
  open:'Согласовать доступный канал вызова скорой и порядок действий при недоставке.'
};
export const wrong={
  title:'Ввести реестр событий падения с подтверждением и отметкой о вызове скорой',
  action:'Настроить запись события падения в момент обнаружения. Следующий участник получает подтверждение после сохранения.',
  exception:'Сотрудник видит падение без отметки о вызове скорой.',
  result:'Реестр падений с записью о каждом событии, статусом подтверждения и отметкой о вызове скорой.',
  check:'Внести событие падения и сохранить подтверждение. Появится запись с отметкой о вызове скорой.',
  open:''
};
export const finish=p=>({proposal:p,notes:[]});
export const approved={verdict:'pass',title:''};
export const ask={verdict:'ask',quote:''};
export function responses(...items){
  const calls=[];
  const fetcher=async (url,options)=>{
    const payload=JSON.parse(options.body),input=JSON.parse(payload.input);
    calls.push({input,store:payload.store,format:payload.text.format.name,instructions:payload.instructions});
    const answer=items.shift();
    if(!answer)throw new Error('test timeout');
    if(answer instanceof Response)return answer;
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',
      content:[{type:'output_text',text:JSON.stringify(answer)}]}]});
  };
  return Object.assign(fetcher,{calls});
}
