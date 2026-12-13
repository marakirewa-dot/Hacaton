'use strict';
// One view for both participants and for the isolated rehearsal. All quotes,
// suggestions and edits are rendered as text, never as markup.
window.SvyazkaMediator=(()=>{
  const labels={price:'Стоимость',duration:'Срок работ',scope:'Состав работ',payment:'Порядок оплаты',
    extra:'Доплата',running:'Расходы после запуска',acceptance:'Приёмка',support:'Поддержка',meeting:'Встреча'};
  const by={client:'Заказчик',manager:'Исполнитель',agent:'ИИ-менеджер'};
  const modes={quiet:'Наблюдатель',assistant:'Ассистент',guide:'Ведущий'};
  const el=(tag,cls,...contents)=>{
    const node=document.createElement(tag);node.className=cls;
    node.append(...contents.filter(x=>x!=null));return node;
  };
  const div=(cls,...content)=>el('div',cls,...content);
  const icon=n=>{const i=el('i','bi bi-'+n);i.ariaHidden='true';return i};
  const text=(...x)=>el('p','md-copy',...x);
  const small=(...x)=>el('span','md-small',...x);
  const strong=x=>el('strong','',x);
  const button=(label,fn,cls='md-link',glyph='')=>{
    const b=el('button',cls,glyph?icon(glyph):null,label);b.type='button';b.onclick=fn;return b;
  };
  const group=(...x)=>div('md-actions',...x);
  const details=(title,...nodes)=>{
    const d=el('details','md-fold',el('summary','',title),...nodes);
    return d;
  };
  const title=(label='ИИ-медиатор')=>div('md-title',icon('stars'),strong(label));
  function panel(name){
    document.querySelector('dialog.md-dialog')?.close();
    const d=el('dialog','md-dialog md-root');
    d.setAttribute('aria-label',name);
    const close=button('',()=>d.close(),'md-close','x-lg');
    close.ariaLabel='Закрыть';
    d.append(div('md-top',el('h2','',name),close));
    d.addEventListener('close',()=>d.remove(),{once:true});
    document.body.append(d);d.showModal();return d;
  }
  function exportFile(d,practice){
    const r=d.mediation;
    const saved=r.history.at(-1);
    const rows=['Связка · Протокол переговоров'+(practice||r.demo?' · Учебный пример':''),'Версия '+r.version,
      'Подтверждения этой версии — '+(r.votes.map(x=>by[x]).join(', ')||'нет'),
      'Сводка переговоров. Не является договором или электронной подписью.',''];
    const section=terms=>{
      for(const [k,v] of Object.entries(terms)){
        rows.push(labels[k]+' — '+v.text,
          by[v.side]+(v.ref===null?' · ручная правка':' · сообщение №'+(v.ref+1))+(v.kind==='request'?' · пожелание':''));
        if(v.response)rows.push(by[v.response.side]+' · №'+(v.response.ref+1)+' · «'+v.response.text+'»');
        rows.push('');
      }
    };
    section(r.terms);
    if(r.objections.length)rows.push('Возражения',...r.objections.map(x=>x.text),'');
    if(saved&&saved.version!==r.version){rows.push('Предыдущая сохранённая версия '+saved.version);section(saved.terms)}
    if(r.checks.length)rows.push('Идеи для проверки, требуют обсуждения',...r.checks.map(x=>'• '+x));
    const a=el('a','');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/plain;charset=utf-8'}));
    a.download='Связка-протокол-v'+r.version+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return function mediator({deal:d,side,run,alive,insert,practice=false}){
    const r=d.mediation;
    if(!r)return;
    const me=r.enabled.includes(side);
    const show=(label,screen)=>{
      const modal=panel(label);
      Object.assign(modal.dataset,{deal:d.id||'demo',serial:String(r.serial),screen,active:String(r.active)});
      return modal;
    };
    const saved=r.history.at(-1);
    const approved=saved&&saved.version===r.version;
    const caption=r.pending?'Разбираю диалог…':!r.active?(r.enabled.length?'Ждём согласия':'По желанию'):
      r.source==='error'?'Разбор прерван':r.objections.length?'Есть возражение':!r.version?'Наблюдаю за диалогом':
      approved?r.demo?'Сохранено для себя':'Подтвердили обе стороны':
      r.votes.length?'Один голос из двух':'Черновик · версия '+r.version;
    const fail=(node,error)=>{
      let warning=node.querySelector('.md-error');
      if(!warning){warning=div('md-error');warning.setAttribute('role','alert');node.append(warning)}
      warning.textContent=error.message;warning.scrollIntoView({block:'nearest'});
    };
    const perform=(data,modal)=>async ev=>{
      const b=ev.currentTarget;b.disabled=true;
      try{
        if(!alive())throw Error('Перейдите к актуальному протоколу.');
        await run({...data,serial:r.serial});
        modal?.close();
      }catch(e){fail(modal||b.closest('.md-root'),e)}
      finally{b.disabled=false}
    };
    const focus=ref=>{
      document.querySelector('dialog.md-dialog')?.close();
      const node=document.querySelector('[data-mediation-ref="'+ref+'"]');
      if(node&&alive()){
        node.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
        node.classList.add('md-highlight');setTimeout(()=>node.classList.remove('md-highlight'),2500);
      }
    };
    const source=p=>{
      const name=by[p.side]+(p.kind==='request'?' · пожелание':'');
      return p.ref==null?small(name+' · правка'):button(name+' · №'+(p.ref+1),()=>focus(p.ref),'md-source','arrow-up-left');
    };
    const pair=(k,p,old)=>{
      const item=div('md-term',small(labels[k]),text(p.text),source(p));
      if(p.response)item.append(group(small('В ответ «'+p.response.text+'»'),source(p.response)));
      if(old&&old.text!==p.text)item.append(div('md-was',small('Раньше'),text(old.text),source(old)));
      return item;
    };
    const entries=(terms,prior={})=>Object.keys(labels).filter(k=>terms[k]).map(k=>pair(k,terms[k],prior[k]));
    function edit(){
      const modal=show('Правки к протоколу','edit');
      modal.append(small('Изменения увидят обе стороны. После правок текущую версию надо подтвердить заново. Не указывайте контакты и реквизиты.'));
      const fields={};
      const form=el('form','md-stack');
      for(const [k,label] of Object.entries(labels)){
        const area=el('textarea','md-input');
        area.value=r.terms[k]?.text||'';area.rows=area.value.length>70?3:2;area.maxLength=1300;
        fields[k]=area;form.append(el('label','md-label',label,area));
        if(saved?.terms[k]&&saved.terms[k].text!==area.value)form.append(button('Вернуть из версии '+saved.version,()=>{
          area.value=saved.terms[k].text;area.focus();
        },'md-link','arrow-counterclockwise'));
        if(k==='acceptance'&&r.checks.length)form.append(button('Добавить предложенные проверки',()=>{
          const next=[area.value,...r.checks.filter(x=>!area.value.includes(x))].filter(Boolean).join(' ');
          if(next.length>area.maxLength)return fail(modal,Error('Сократите критерии до 1300 символов.'));
          area.value=next;area.focus();
        },'md-link','clipboard-plus'));
      }
      const save=button('Предложить правки',async ev=>{
        const updates={};
        for(const [k,f] of Object.entries(fields)){
          if(f.value.trim()!==(r.terms[k]?.text||''))updates[k]=f.value.trim();
        }
        if(!Object.keys(updates).length){fail(modal,Error('Измените хотя бы одну формулировку.'));return}
        await perform({op:'edit',updates},modal)(ev);
      },'md-primary');
      form.append(save);modal.append(form);
    }
    function settings(modal){
      const on=!me;
      const action=button(on?'Включить медиатора':'Отключить для этого диалога',perform({op:'consent',on},modal),on?'md-primary':'md-link');
      const info=div('md-stack',text('Медиатор получает общее ТЗ и текст общей переписки. Для разбора они отправляются в Yandex AI Studio. Личный брифинг, вложения и черновики не передаются. Не пишите секреты и персональные данные.'),
        small('Медиатор не заключает сделки. Отключение остановит новые разборы. Уже созданный протокол останется у участников.'));
      if(!r.demo)info.append(small(r.active?'Участие подтвердили обе стороны.':me?'Ждём согласия собеседника.':
        r.enabled.length?'Собеседник уже согласился.':'Для начала нужно согласие обоих участников.'));
      else info.append(small('Вы общаетесь с учебным менеджером. Компания не участвует и ничего не подтверждает.'));
      info.append(action);
      return info;
    }
    function board(modal){
      const wrap=div('md-root md-stack');
      if(!r.active){
        wrap.append(title(),text('Соберу цены, сроки и объём работ со ссылками на переписку. Если условия разойдутся, предложу уточнение.'),settings(modal));
        if(r.version)wrap.append(details('Последний протокол · версия '+r.version,...entries(r.terms),
          button('Скачать TXT',()=>exportFile(d,practice),'md-link','download')));
        return wrap;
      }
      const marked=div('md-top',title('Протокол'),el('span','md-pill'+(approved?' md-done':''),caption));
      wrap.append(marked);
      if(r.demo)wrap.append(small('Учебный пример. Менеджер не представляет компанию.'));
      if(r.version&&saved&&!approved)wrap.append(div('md-alert','Сохранённая версия '+saved.version+' остаётся в истории. Изменения ещё не подтверждены обеими сторонами.'));
      if(r.source==='error')wrap.append(text('Не удалось обновить черновик. Отправьте новое сообщение или внесите правки вручную.'));
      for(const obj of r.objections)wrap.append(div('md-alert',strong('Возражение · '+labels[obj.topic]),text(obj.text),source(obj)));
      const prior=approved?{}:saved?.terms||r.prev;
      wrap.append(...entries(r.terms,prior));
      for(const [k,p] of Object.entries(prior))if(!r.terms[k])wrap.append(div('md-was',small('Удалено · '+labels[k]),text(p.text),source(p)));
      if(!Object.keys(r.terms).length)wrap.append(text('Здесь появятся предложенные условия и ссылки на исходные реплики. Можно дополнить черновик вручную.'));
      const gaps=['price','duration','scope','payment','acceptance'].filter(k=>!r.terms[k]);
      if(gaps.length)wrap.append(div('md-gaps',small('Осталось уточнить'),text(gaps.map(k=>labels[k]).join(' · '))));
      if(r.version&&!r.demo)wrap.append(group(...['client','manager'].map(w=>el('span','md-voter'+(r.votes.includes(w)?' checked':''),icon(r.votes.includes(w)?'check-circle-fill':'circle'),by[w]))));
      const actions=group();
      if(Object.keys(r.terms).length&&!r.votes.includes(side)&&!r.objections.length){
        const vote=button(r.demo?'Сохранить для себя':practice?'Подтвердить за '+(side==='client'?'заказчика':'исполнителя'):'Подтвердить версию '+r.version,perform({op:'vote'},modal),'md-primary','check2');
        vote.disabled=r.pending;actions.append(vote);
      }
      const change=button('Внести правки',edit,'md-secondary','pencil');change.disabled=r.pending;
      actions.append(change);
      if(r.version)actions.append(button('Скачать TXT',()=>exportFile(d,practice),'md-link','download'));
      wrap.append(actions,small('Подтверждение относится к тексту протокола. Договор, встреча и оплата оформляются отдельно.'));
      if(r.issue||r.checks.length){
        const hints=details('Что проверить перед стартом',r.issue?text(r.issue):null,
          r.checks.length?el('ul','md-checks',...r.checks.map(x=>el('li','',x))):null,small('Идеи медиатора. В согласованные требования не входят.'));
        if(r.issue)hints.append(button('Вставить вопрос в черновик',()=>{
          if(!alive()||!insert(r.issue))return fail(wrap,Error('Проверьте размер черновика и текущую заявку.'));
          modal?.close();
        },'md-link','chat-left-text'));
        hints.open=!practice;wrap.append(hints);
      }
      if(r.history.length)wrap.append(details('История версий · '+r.history.length,...r.history.slice().reverse().map(v=>
        details('Версия '+v.version+' · '+new Date(v.at).toLocaleString('ru-RU'),...entries(v.terms)))));
      const select=el('select','md-input');
      for(const [k,name] of Object.entries(modes)){
        const opt=el('option','',name);opt.value=k;opt.selected=r.mode===k;select.append(opt);
      }
      select.onchange=async e=>{
        await perform({op:'mode',mode:select.value},modal)(e);
        if(select.isConnected)select.value=r.mode;
      };
      wrap.append(details('Настройки медиатора',el('label','md-label','Режим для обоих участников',select),
        small('Наблюдатель ведёт протокол молча. Ассистент отмечает важные изменения. Ведущий также предлагает вопросы. В любом режиме можно обратиться к @Связка в общем чате.'),
        practice?null:settings(modal)));
      wrap.append(small(r.pending?'Обновляю протокол…':r.source==='yandex'?'Разбор · Yandex AI Studio':r.source==='local'?'Локальный разбор · без облачной модели':'Переписку видят обе стороны'));
      return wrap;
    }
    const open=()=>{
      const modal=show('Сопровождение переговоров','board');
      modal.append(board(modal));
    };
    function shortcut(){
      const b=button(r.active?'Протокол'+(r.version?' · '+r.version:''):'ИИ-медиатор',open,'md-entry','stars');
      b.title=caption;return b;
    }
    function compact(){
      const n=div('md-root md-compact',div('md-top',title(),small(caption)));
      if(r.active){
        for(const key of ['price','duration','scope'])if(r.terms[key])n.append(div('md-peek',small(labels[key]),text(r.terms[key].text)));
        if(!r.version)n.append(small('Для общего резюме напишите «@Связка, что решили?»'));
      }else n.append(small(me?'Собеседник может включить медиатора у себя.':'Фиксирует условия, замечает расхождения и предлагает проверку результата.'));
      n.append(button(r.active?'Открыть протокол':me?'Управлять участием':'Как подключить',open,'md-link','arrow-right-circle'));
      return n;
    }
    function help(i){
      const modal=show('Только для вас','private');
      const original=d.events[i].text;
      const result=div('md-stack');result.setAttribute('aria-live','polite');
      const controls=group();
      modal.append(small('Собеседник не видит запрос и подсказку. Вложение не анализируется.'),el('blockquote','md-quote',original),controls,result);
      for(const [task,label] of [['explain','Объяснить проще'],['risk','Что уточнить?'],['draft','Помочь ответить']]){
        controls.append(button(label,async()=>{
          if(!alive())return fail(modal,Error('Диалог изменился.'));
          for(const b of controls.children)b.disabled=true;
          result.replaceChildren(small('Готовлю подсказку…'));
          try{
            const reply=await run({op:'private',task,ref:i,serial:r.serial});
            if(!modal.open||!alive())return;
            result.replaceChildren(text(reply.answer),small(reply.source==='yandex'?'Yandex AI Studio · проверьте ответ':'Локальная подсказка'));
            if(task==='draft')result.append(button('Вставить в черновик',()=>{
              if(!alive()||!insert(reply.answer))return fail(modal,Error('Не удалось вставить. Проверьте размер и выбранный диалог.'));
              modal.close();
            },'md-primary','pencil'));
          }catch(e){result.replaceChildren();fail(result,e)}
          finally{for(const b of controls.children)b.disabled=false}
        },'md-secondary'));
      }
    }
    function decorate(records,node,i,e){
      if(node)node.dataset.mediationRef=String(i);
      if(node&&r.active&&e.text&&!e.forMediator&&e.role!==side){
        const b=button('Разобрать для себя',()=>help(i),'md-help','lock');
        node.append(b);
      }
      if(!r.active)return;
      for(const tip of r.notes.filter(n=>n.ref===i)){
        const entry=div('md-root md-tip md-'+tip.kind,title(),text(tip.text));
        if(tip.version===r.version&&!practice)entry.append(button('К протоколу',open,'md-link','arrow-right'));
        if(tip.version!==r.version)entry.append(small('К версии '+tip.version));
        records.push(entry);
      }
    }
    return {board,shortcut,compact,decorate,open};
  };
})();
