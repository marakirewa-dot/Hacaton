'use strict';
(()=>{
  const by=id=>document.getElementById(id);
  const thread=by('thread'),input=by('say').querySelector('textarea');
  let side='client',key='',deal,view,locked=false;
  const samples=[
    'А за сколько вы сможете внедрить голосового помощника?',
    'За 150 тысяч рублей, примерно за три недели.',
    'Если включите интеграцию с CRM, то меня устраивает.',
    'Договорились.'
  ];
  const phrases={
    change:['manager','Теперь общая стоимость с интеграцией — 180 тысяч рублей.'],
    terms:['manager','Потребуются SIP-транк, STT/TTS и webhook для обмена с CRM.'],
    ask:['client','@Связка, что мы решили и что ещё осталось обсудить?'],
    checks:['client','@Связка, как проверить результат?']
  };
  const names={client:'Заказчик',manager:'Исполнитель'};
  const drafts={client:'',manager:''};
  function showError(e){
    by('lab-error').hidden=false;by('lab-error').textContent=e.message;
    if(e.status===410)by('restart').hidden=false;
  }
  function message(e,i){
    const row=document.createElement('article');
    row.className='lab-bubble '+e.role;
    const author=document.createElement('b');
    author.textContent=names[e.role]+' · '+(i+1);
    const msg=document.createElement('p');msg.textContent=e.text;
    row.append(author,msg);
    return row;
  }
  function render(follow=false){
    const r=deal.mediation;
    for(const b of document.querySelectorAll('[data-side]'))b.setAttribute('aria-pressed',String(b.dataset.side===side));
    input.placeholder='Напишите от лица '+(side==='client'?'заказчика':'исполнителя')+'…';
    input.value=drafts[side];
    by('start').hidden=false;
    by('intro').hidden=true;by('work').hidden=false;by('restart').hidden=false;
    const at=key;
    view=window.SvyazkaMediator({deal,side,practice:true,run,alive:()=>at===key,insert:text=>{
      const next=[input.value,text].filter(Boolean).join('\n');
      if(next.length>900)return false;
      input.value=drafts[side]=next;input.focus();return true;
    }});
    const rows=[];
    for(const [i,e] of deal.events.entries()){
      const node=message(e,i);rows.push(node);view.decorate(rows,node,i,e);
    }
    const pos=thread.scrollTop,board=by('board').parentElement,top=board.scrollTop;
    thread.replaceChildren(...rows);
    by('board').replaceChildren(view.board());
    thread.scrollTop=follow?thread.scrollHeight:pos;
    board.scrollTop=follow?0:top;
    by('lab-status').textContent=r.source==='yandex'?'Yandex AI Studio':'Локальный разбор';
  }
  async function run(data){
    if(locked)throw Error('Дождитесь предыдущего ответа.');
    locked=true;by('lab-error').hidden=true;
    const label=by('lab-status').textContent;
    by('lab-status').textContent=data.op==='private'?'Готовлю подсказку…':'Обновляю протокол…';
    by('start').textContent='Разбираю диалог…';
    const blocked=document.querySelectorAll('.lab-grid button:enabled,.lab-header button:enabled,#restart:enabled');
    for(const b of blocked)b.disabled=true;
    input.readOnly=true;
    try{
      const response=await fetch('/api/mediator/practice',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({key,side,...data}),signal:AbortSignal.timeout(18000)});
      const result=await response.json();
      if(!response.ok)throw Object.assign(Error(result.error||'Повторите попытку.'),{status:response.status});
      if(data.op==='private')return result;
      key=result.key;deal=result.deal;
      if(data.op==='message')drafts[side]='';
      if(data.op==='start'){side='client';drafts.client=drafts.manager=''}
      if(data.op==='vote'&&deal.mediation.votes.length===1)side=side==='client'?'manager':'client';
      render(['start','message','vote','edit'].includes(data.op));
      if(data.op==='start'&&matchMedia('(max-width: 800px)').matches)by('board').scrollIntoView({block:'start'});
    }finally{
      if(by('lab-status').textContent.endsWith('…'))by('lab-status').textContent=label;
      by('start').textContent='Разобрать диалог';
      input.readOnly=false;
      for(const b of blocked)b.disabled=false;
      locked=false;
    }
  }
  function switchTo(value){
    if(locked||!deal)return;
    drafts[side]=input.value;side=value;render();
  }
  input.addEventListener('input',()=>{drafts[side]=input.value});
  by('open-protocol').onclick=()=>view.open();
  for(const b of document.querySelectorAll('[data-side]'))b.onclick=()=>switchTo(b.dataset.side);
  for(const b of document.querySelectorAll('[data-example]'))b.onclick=()=>{
    const [next,value]=phrases[b.dataset.example];
    switchTo(next);
    input.value=drafts[side]=value;
    input.focus();input.setSelectionRange(value.length,value.length);
  };
  by('say').onsubmit=async ev=>{
    ev.preventDefault();const text=input.value.trim();
    if(!text||locked)return;
    try{await run({op:'message',serial:deal.mediation.serial,text});input.focus({preventScroll:true})}catch(e){showError(e)}
  };
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!matchMedia('(pointer:coarse)').matches){e.preventDefault();by('say').requestSubmit()}
  };
  by('restart').onclick=()=>location.reload();
  by('start').onclick=()=>run({op:'start'}).catch(showError);
  thread.replaceChildren(...samples.map((text,i)=>message({role:i%2?'manager':'client',text},i)));
})();
