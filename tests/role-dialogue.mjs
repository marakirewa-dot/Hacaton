import {createHash} from 'node:crypto';
import {roles} from './role-personas.mjs';
import {situations} from './role-cases.mjs';

// A round is independent of which other roles were run and how many questions the server asked.
function random(key) {
  let index=0;
  return values=>{
    const n=createHash('sha256').update(JSON.stringify([key,index++])).digest().readUInt32LE();
    return values[n%values.length];
  };
}
function shuffle(values,pick) {
  const rest=[...values], result=[];
  while(rest.length) result.push(...rest.splice(rest.indexOf(pick(rest)),1));
  return result;
}

const cities={Краснодар:'Краснодаре',Ейск:'Ейске',Армавир:'Армавире',Анапа:'Анапе',Геленджик:'Геленджике',
  Туапсе:'Туапсе',Кропоткин:'Кропоткине',Тихорецк:'Тихорецке',Сочи:'Сочи'};
const deadlines=['через три недели','в течение месяца','к концу квартала','через два месяца','в следующем месяце','за шесть недель'];
const correction={
  voice:'Обзвон не нужен. Только входящие звонки.',
  booking:'Без звонков. Нужна онлайн-запись пациентов.',
  queue:'Без звонков. Нужна электронная очередь посетителей.',
};
const ask=['Подберите нам исполнителя.', 'Покажите подходящие компании.', 'К кому обратиться с такой задачей?', 'Кто возьмётся за такое?'];
const specifications={
  catalog:['Нужна интеграция каталогов поставщиков с проверкой артикулов.', 'Нужно синхронизировать каталоги поставщиков без дублей.'],
  knowledge:['Нужен поиск по базе знаний со ссылками на действующие инструкции.', 'Внедряем RAG по внутренней базе знаний с проверкой источника.'],
  documentData:['Нужно извлекать суммы и реквизиты из PDF-счетов с проверкой оператором.', 'Требуется распознавание накладных с переносом полей в учётную систему.'],
  documents:['Утверждено электронное согласование договоров с контролем версий.', 'Нужно настроить согласование договоров по маршруту от юриста до директора.'],
  procurement:['Нужно сравнивать предложения поставщиков по цене за единицу.', 'Нужна система для подготовки заказов поставщикам с проверкой дублей.'],
};
function workingAlone(text) {
  return text.replace('Открываем','Открываю').replace('набираем','набираю').replace('Ведём','Веду')
    .replace('успеваем','успеваю').replace('узнали','узнала').replace('к нам','ко мне').replace('нам в чат','мне в чат')
    .replace('смотрим','смотрю').replace('мы открываемся','я открываюсь').replace('Время отмечаем','Время отмечаю')
    .replace('в общем календаре','в календаре').replace('зачёркиваем','зачёркиваю').replace('Один общий мобильный','Мой мобильный');
}

export function createPerson(id,seed,round=0,retry=0) {
  const role=roles[id-1];
  const order=random([seed,id]);
  const pick=random(retry?[seed,id,round,retry]:[seed,id,round]);
  // Visit all nine behaviour × problem pairs in nine rounds. No repeats in any block of three.
  const [mood,plan,openers,follow]=shuffle(role.behaviours,order)[round%3];
  const intro=Array.isArray(openers)?shuffle(openers,random([seed,id,plan]))[Math.floor(round/3)%openers.length]:openers;
  const topic=shuffle(Object.keys(role.businesses),order)[(round+Math.floor(round/3))%3];
  const names=shuffle(role.names.split(' '),order);
  const name=names[round%names.length];
  const locations=shuffle(Object.keys(cities),order);
  const city=locations[(round+Math.floor(round/locations.length))%locations.length];
  const [min,max]=role.age;
  const ages=shuffle(Array.from({length:max-min+1},(_,i)=>min+i),order);
  const age=ages[round%ages.length];
  const business=pick(role.businesses[topic]);
  const job=situations[topic];
  const phrase=values=>id===3?workingAlone(pick(values)):pick(values);
  const problem=phrase(id>=9 && specifications[topic] ? specifications[topic] : job.problems);
  const goal=phrase(job.goals), tools=phrase(job.tools);
  const money=pick(id===3?[15,20,25,30,35]:id===1?[50,65,80,95,120]:[130,160,190,220,250,310,380,420,550]);
  const known=plan!=='unknown' && id!==4;
  const budget=known?money+' тысяч рублей':null;
  const loss=plan==='loss'?pick([35,47,65,76,85,96])+' тысяч рублей':null;
  const timing=pick(deadlines);
  const informal=id===3 || (id<9 && pick([false,false,true]));
  const hello=informal?pick(['','добрый день! ','здравствуйте, ']):pick(['','Здравствуйте! ','Добрый день. ','Добрый вечер! ']);
  const company=(id===1||id===3?'У меня ':'У нас ')+business+pick(['',' в '+cities[city]])+'.';
  const scale=id===2?' В штате '+pick([105,118,125,137,156,182,214,238])+' человек.':'';
  const result=(id>=9?'На приёмке проверим, чтобы ':pick(['Хочу, чтобы ','Важно, чтобы ','Хорошо бы, чтобы ']))+goal+'.';
  const limit=id===1||id===3?pick(['Могу потратить до ','Готова выделить до ','На это у меня до ']):
    pick(['На внедрение готовы выделить до ', 'Наш бюджет на запуск — до ', 'Можем потратить до ']);
  const amount=known?limit+budget+'.':
    id===4?pick(['Мне сумму не назвали, это решает директор.', 'Бюджет мне не сообщили.']):
      pick(['Пока не решили.', 'Обсудим позже.', 'Сумму ещё не определили.']);
  const when=pick(['Можно попробовать ','Первый результат нужен ','Хорошо бы запустить '])+timing+'.';
  const anecdote=id>=9 || id===3 || plan==='early' || plan==='step'?'':pick(['Вот что происходит. ','Дело вот в чём. ','','']);
  const issue=anecdote+problem;
  const businessFirst=pick([true,false]);
  const context=company+scale;
  const incident=businessFirst?context+' '+issue:issue+' '+context;
  const request=id===3?pick(['Кто возьмётся?', 'К кому обратиться?', 'Подберите мне компанию.']):pick(ask);
  const extras={
    step:'', guide:'', unknown:'', defer:'',
    loss:'Из-за этого теряем '+loss+' в месяц.',
    deadline:when, limit:amount, together:result, early:'',
    spec:result+' '+request,
    stack:tools+' '+request,
    pilot:when+' '+request,
    tender:amount+' '+when+' '+request,
    compare:result+' Покажите подходящих исполнителей.',
    demo:tools+' Подберите одного подрядчика.',
  };
  const inquiry=(plan==='step'?issue:incident)+' '+extras[plan];
  let first=intro+' '+inquiry, detail='';
  if (plan==='guide') {
    first=intro;
    detail=inquiry;
  } else if (id===4) {
    first=intro;
    detail=pick(['Спросил у коллег. ','Сейчас уточнил. ','Мне объяснили. '])+issue+' '+company+' '+extras[plan];
  } else if (id===7) {
    first=company+' '+intro;
    detail=pick(['Стоп, уточнила у девочек. ','Поправлю себя. ','Только что поговорила с регистратурой. '])+
      correction[topic]+' '+problem+' '+extras[plan];
  }
  // Vary the writing, but leave amounts, negation and technical terms intact.
  function write(text) {
    const line=text.trim().replace(/ +/g,' ');
    if(!informal) return line;
    return line.toLowerCase().replace(/\.$/,'').replace(/, /g,' ').replace('сейчас','щас')
      .replace('например','к примеру').replace('только что','ток что');
  }
  const answers={
    problem:[issue,problem+' '+result], business:[company,'Если точнее, это '+business+' в '+cities[city]+'.'],
    goal:[result,'Если коротко, нужно, чтобы '+goal+'.'], tools:[tools,'Уточню, как всё устроено. '+tools],
    budget:[amount,budget?'Лимит на проект до '+budget+'.':'Пока обсуждаем.'],
    timing:[when,'Срок — '+timing+'.'],
  };
  if(plan==='defer') answers.budget.unshift('Минуту, про деньги уточню. '+when);
  const fields=/накладн/iu.test(problem)?'Реквизиты из накладных. ':'Суммы и даты из счетов. ';
  return {id,round,role:role.title,story:role.story,name,age,city,mood,plan,topic,business,problem,goal,tools,budget,timing,loss,
    first:write(hello+first),detail:write(detail),early:write(request),follow:write(follow),
    fileDetails:topic==='documentData'?write(fields+result):'',
    answers:Object.fromEntries(Object.entries(answers).map(([field,lines])=>[field,lines.map(write)]))};
}

// Short visits may finish without revealing most of the profile. Check the actual
// opening for those visitors so a different hidden age alone cannot pass as a new case.
export function* visitors(ids,seed,rounds) {
  const used=new Set();
  for(let round=0;round<rounds;round++) for(const id of ids) {
    for(let retry=0; ;retry++) {
      if(retry===50) throw Error('Закончились неповторяющиеся варианты роли '+id);
      const person=createPerson(id,seed,round,retry);
      const details=person.plan==='early'?person.early:id>=9?'':[person.budget,person.timing,person.goal];
      const key=JSON.stringify([person.first,person.detail,details]);
      if(used.has(key)) continue;
      used.add(key);
      yield person;
      break;
    }
  }
}

// Only accept the current question and progress. Cards and server-generated suggestions
// are deliberately absent from the visitor's input, even during clarification.
export function nextLine(person,{stage,field,canMatch},turns) {
  if(!turns.length) return person.first;
  if(stage==='results') return turns.at(-1).action==='consult'?'':person.follow;
  if(turns.length===1 && person.detail) return person.detail;
  if(person.plan==='early' && canMatch && !turns.some(t=>t.text===person.early)) return person.early;
  const question=turns.at(-1).reply?.at(-1) || '';
  const said=text=>turns.some(t=>t.text===text);
  if(field==='goal' && person.fileDetails && /переносит|какие (?:поля|данные)/iu.test(question) && !said(person.fileDetails))
    return person.fileDetails;
  const line=person.answers[field]?.find(answer=>!said(answer));
  if(!line) throw Error('Повтор вопроса без продвижения по полю «'+field+'»');
  return line;
}

// The site uses a guided brief, unlike the older field-by-field API. The
// visitor can see the assistant's question and the draft controls, never the
// internal classification, results or provider suggestions.
export function nextGuidedLine(person,{stage,field,choices},turns) {
  if(!turns.length) return person.first;
  if(stage==='results') return turns.at(-1).action==='consult'?'':person.follow;
  if(turns.length===1 && person.detail) return person.detail;
  const question=turns.at(-1).reply?.at(-1)?.split('\n').at(-1) || '';
  const review=choices.some(c=>c.text==='Да, подберите исполнителя');
  const said=text=>text&&turns.some(t=>t.text.toLowerCase().includes(text.toLowerCase()));
  if(review) return 'Да, подберите исполнителя';
  if(field==='business'&&!said(person.business)) return person.answers.business[0];
  if(/условия|срок|ограничени|предел расходов/iu.test(question)) {
    const terms=[!said(person.budget)&&person.answers.budget.at(person.plan==='defer'?1:0),
      !said(person.timing)&&person.answers.timing[0]].filter(Boolean).join(' ');
    if(terms&&!said(terms))return terms;
  }
  if(person.fileDetails&&/какие (?:поля|данные)|нужно переносить|что именно переносите/iu.test(question)&&!said(person.fileDetails))return person.fileDetails;
  if(person.fileDetails&&/куда|какую систему|где должны|куда их/iu.test(question)&&!said('В учётную систему'))return 'В учётную систему';
  if(person.topic==='queue'&&/когда|заранее|по приходу/iu.test(question)&&!said('По приходу'))return 'По приходу, в регистратуре';
  if(/какие документы|виды документов/iu.test(question)&&!said('Счета и накладные'))return 'Счета и накладные';
  if(/решит вашу задачу|такой (?:вариант|порядок)|будет полезно|тот результат|взять это за основу/iu.test(question)&&!said('Да, так подойдёт'))return 'Да, так подойдёт';
  const tools=person.answers.tools[0],goal=person.answers.goal[0];
  if(/сейчас|сегодня|как .*с этим|как .*работа|где вед|откуда приходят/iu.test(question)&&!said(tools)&&person.plan!=='early')return tools;
  if(!said(goal)&&!said(person.goal))return goal;
  if(person.plan==='defer'&&!said(person.timing))return person.answers.budget[0];
  if(person.plan==='defer'&&!said(person.budget))return person.answers.budget[1];
  if(!said('Собрать ТЗ'))return 'Собрать ТЗ';
  if(choices.some(c=>c.text==='Собрать ТЗ')&&!said('Составьте ТЗ'))return 'Составьте ТЗ';
  if(!said(tools))return tools;
  if(!said(person.answers.goal[1]))return person.answers.goal[1];
  if(!said('Пока не знаю'))return 'Пока не знаю';
  throw Error('Нет продвижения после уточнений по вопросу «'+question+'»');
}
