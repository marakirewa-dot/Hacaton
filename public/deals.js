'use strict';
window.DealDesk=(()=>{
  const by=id=>document.getElementById(id);
  const sales=!!by('sales-page');
  const actor=sales?'manager':'client';
  const date=t=>new Date(t).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const el=(tag,cls='',text='')=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text)x.textContent=text;return x};
  const ic=n=>{
    const glyph={'file-earmark-text':'document','shield-check':'shield'}[n];
    const i=el('i',glyph?'deal-icon '+glyph:'bi bi-'+n);i.ariaHidden='true';return i};
  const div=(cls,...content)=>{const x=el('div',cls);x.append(...content);return x};
  const sm=text=>el('span','dk-meta',text);
  const btn=(label,fn,name='',cls='secondary')=>{
    const b=el('button',cls);b.type='button';
    if(name)b.append(ic(name));b.append(label);b.onclick=fn;return b;
  };
  const action=(label,fn,name)=>btn(label,fn,name,'primary');
  const link=(text,fn,i)=>btn(text,fn,i,'dk-link');
  const line=(...children)=>div('dk-line',...children);
  const titles={brief:'Техническое задание',offer:'Коммерческое предложение',contract:'Договор',amendment:'Доп. соглашение',act:'Акт',file:'Приложение'};
  const who=(r,d)=>r==='client'?d.client:r==='director'?'Подписант компании':d.manager||'Менеджер';
  let desk=null,role=actor,items=[],pending=false,modal,alertBox,noticeTimer,lastView,errors=0;
  let privateDraft='',previous='',roomsVersion='',lastList=0;
  const drafts=new Map();
  const pendingFiles=new Map();
  const accept='.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.tsv,.md,.json,.xml,.jpg,.jpeg,.png,.webp';
  const fileHelp='PDF, Word, Excel, PowerPoint, OpenDocument, RTF, текст и изображения · до 10 файлов и 6 МБ на сообщение';
  const personal=new Map();
  let inTrash=false,offset=0,listRequest=0;
  const deal=()=>sales?desk:state?.deal;
  const live=()=>!!deal()&&!deal().closed&&deal().stage!=='waiting';
  const target=()=>({actor,id:deal()?.id,...(sales?{doc:role==='director'?deal()?.files[0].id:''}:{chatId:state.chatId})});
  const base=()=>({...target(),version:deal().events.length});
  const binding=()=>[deal()?.id,role,role==='director'?deal()?.files[0].id:''].join('/');
  function toast(text,warn=false){
    if(modal?.open&&warn){alertBox.textContent=text;alertBox.hidden=false;return}
    let box=by('dk-toast');
    if(!box){box=el('div');box.id='dk-toast';box.setAttribute('role','status');document.body.append(box)}
    box.hidden=!text;box.textContent=text;box.className=warn?'dk-error':'';
    clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>box.hidden=true,5500);
  }
  async function api(data){
    const path='/api/deals'+(data.attachments||['sign','upload'].includes(data.action)?'/upload':'');
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(data)});
    if(data.action==='download'&&r.ok)return r.arrayBuffer();
    let result;
    try{result=await r.json()}catch{throw Error('Сервер не ответил. Проверьте подключение и размер файла.')}
    if(!r.ok)throw Object.assign(Error(result.error||'Обновите страницу.'),{status:r.status});
    return result;
  }
  function dialog(title){
    modal?.close();
    const m=el('dialog','dk-modal');modal=m;
    const h=el('h2','',title);h.id='dk-modal-title';m.setAttribute('aria-labelledby',h.id);
    const close=link('Закрыть',()=>m.close(),'x-lg');
    m.append(div('dk-between',h,close));document.body.append(m);
    alertBox=el('p','dk-warning');alertBox.hidden=true;alertBox.setAttribute('role','alert');m.append(alertBox);
    m.onclose=()=>{m.remove();if(m===modal)modal=null};
    m.showModal();return m;
  }
  function input(label,name,max,value='',type='text',required=true){
    const l=el('label','dk-field',label);
    const t=el(type==='area'?'textarea':'input');
    if(type==='area')t.rows=max>2000?7:3;else t.type=type;
    t.name=name;t.required=required;t.maxLength=max;t.value=value;l.append(t);return l;
  }
  function form(m,label,fields,process){
    const f=el('form','dk-fields'),submit=el('button','primary',label);
    submit.type='submit';f.append(...fields,submit);
    f.onsubmit=async ev=>{
      ev.preventDefault();if(submit.disabled||pending)return;
      submit.disabled=true;
      try{await process(Object.fromEntries(new FormData(f)),f);m.close()}
      catch(e){toast(e.message,true)}
      finally{submit.disabled=false}
    };m.append(f);
  }
  function update(data){
    if(sales){
      desk=data.deal;role=data.role;items=data.items||[];
      showSales();
    }else{
      const changed=state.deal?.stage!==data.deal.stage;
      state.deal=data.deal;
      if(changed)render();else client(true);
    }
  }
  async function send(action,params={},ctx=base()){
    if(pending||ctx.id!==deal()?.id)throw Error('Проверьте выбранную заявку.');
    const key=binding();pending=true;
    try{
      // Keep offer and document forms usable when the only changes are chat messages.
      const events=deal().events;
      const version=ctx.version<events.length&&events.slice(ctx.version).every(e=>e.type==='message')?events.length:ctx.version;
      const payload={...ctx,...params,version,action};
      const chatPost=action==='message'||action==='join';
      const files=chatPost&&pendingFiles.get(key);
      if(files?.length){
        payload.attachments=[];
        for(const f of files)payload.attachments.push({name:f.name,data:bytesTo64(await f.arrayBuffer())});
        if(key!==binding())throw Error('Диалог изменился. Вернитесь в нужную заявку.');
      }
      const r=await api(payload);
      if(chatPost){pendingFiles.delete(key);drafts.delete(key)}
      if(key===binding())update(r);
      return r;
    }finally{pending=false}
  }
  const task=fn=>async()=>{try{await fn()}catch(e){toast(e.message,true)}};
  function activePreview(match){
    const d=state.deal;
    const brief=state.dealBrief||state.brief;
    const current=Object.entries(state.labels).filter(([k])=>brief[k]&&brief[k]!==tr('unknown')&&brief[k]!=='Уточним с исполнителем')
      .map(([k,label])=>label+' — '+brief[k]).join('\n');
    const plan=state.analysis;
    const suggestion=plan?.gap?(state.trial?'':'Предлагаемая проверка. '+plan.check):
      match.solution?.title?'Обсудить с исполнителем — '+match.solution.step:'';
    const draft=[current,suggestion,decision?.trialText(state)].filter(Boolean).join('\n');
    return draft||(d?.closed&&d.brief)||state.messages.filter(m=>m.role==='user').at(-1)?.text||'';
  }
  function preview(match){
    const pilot=match.id==='m11'&&state.elementDraft;
    const direct=pilot||match.partnerVersion;
    const box=el('section','handoff dk-review');
    box.append(link('К подбору',()=>match.test?turn('leaveTest'):selectCompany(null),'arrow-left'),
      el('h3','','Заявка в «'+match.name+'»'));
    if(match.unavailable){
      box.append(sm('Настройки тестовой компании изменились. Вернитесь к подбору и введите код ещё раз.'));
      by('handoff').append(box);return;
    }
    const note=match.test
      ? 'Тестовая компания. После подтверждения на тестовую почту придёт настоящее письмо с вашим именем, ТЗ и ссылкой для входа менеджера. Компании из каталога ничего не получат.'
      : direct?'Менеджер «'+match.name+'» получит по почте ваше имя, ТЗ и персональную ссылку. Когда он подключится, вы продолжите общение здесь без ИИ.':'Демонстрация. Заявка поступит вашему менеджеру на sales@rtyujbvb.ru. Участники каталога её не получат.';
    box.append(div('dk-note',ic('info-circle'),el('span','',note)));
    if(match.test&&state.analysis?.gap)box.append(briefAnalysis(state.analysis));
    if(pilot?.expired){box.append(sm('Срок подготовки истёк. Создайте новый показ в панели.'));by('handoff').append(box);return}
    const f=el('form','dk-fields');
    f.append(input('Как к вам обращаться','name',90,pilot?'Представитель интернет-магазина':state.account.name||'Заказчик'),
      input('Проверьте ТЗ перед отправкой','brief',3000,pilot?.text||activePreview(match).slice(0,3000),'area'),
      sm('Менеджер увидит только это ТЗ и имя. История с помощником останется у вас. Не указывайте конфиденциальные данные.'));
    if(!state.deal?.closed&&state.dealBrief?.problem!==state.brief.problem)f.append(sm('В ТЗ учтено последнее уточнение. Проверьте, все ли важные детали остались.'));
    if(state.account.guest)f.append(sm('Гостевой чат доступен в этом браузере до 7 дней. Чтобы вернуться с другого устройства, сохраните его в аккаунте.'));
    const check=el('input');check.type='checkbox';check.required=true;
    const consent=el('label','dk-consent');consent.append(check,direct?'Разрешаю отправить это ТЗ и имя менеджеру «'+match.name+'».':'Разрешаю передать ТЗ и имя в демонстрационный кабинет.');
    const submit=el('button','primary',direct?'Отправить в «'+match.name+'»':'Отправить ТЗ');submit.type='submit';submit.append(ic('send'));
    f.append(consent,submit);box.append(f);by('handoff').append(box);
    f.onsubmit=ev=>{
      ev.preventDefault();if(busy)return;
      const fields=Object.fromEntries(new FormData(f));
      run(async()=>{
        const payload={...fields,companyId:match.id,consent:check.checked,revision:state.revision};
        if(pilot){
          await request('/api/admin/element/send',{...payload,elementTicket:pilot.ticket,partnerConsent:check.checked});
          state=await request('/api/session');
        }else state=await request('/api/leads',{...payload,partnerVersion:match.partnerVersion,partnerConsent:!!direct&&check.checked});
        selected=null;callRequested=false;render();
        by('chat-page').scrollIntoView({block:'start'});
      },'Регистрируем заявку…');
    };
  }
  function confirmAction(title,text,label,fn){
    const m=dialog(title);m.append(el('p','',text));form(m,label,[],fn);
  }
  function delivery(d){
    const sent={accepted:'Письмо отправлено',queued:'Заявка создана · готовим письмо',sending:'Заявка создана · отправляем письмо',verify:'Доставка не подтверждена',rejected:'Письмо не отправлено'};
    const label=sent[d.delivery]||'Заявка создана';
    const warning=['verify','rejected'].includes(d.delivery);
    const box=div('dk-wait',div('dk-status',ic(warning?'exclamation-circle':'envelope'),el('strong','',label+' · '+d.name)),
      el('p','',warning?'Проверьте ящик менеджера перед повторной отправкой.':'Ответ появится здесь. Пока вы пишете только ИИ. Срок ответа — '+date(d.due)+' мск.'),
      sm(d.partner?'Заявка '+d.id+' · '+d.name:'Демо · '+d.id+' · уведомления клиента приходят на info@rtyujbvb.ru'));
    const controls=line(link('Ваше ТЗ',()=>fileView(d.files[0]),'file-earmark-text'),
      link('Отозвать заявку',()=>confirmAction('Отозвать заявку?','Старая ссылка перестанет работать. Можно выбрать другую компанию с тем же ТЗ.','Отозвать',()=>send('cancel')),'arrow-counterclockwise'));
    if(!['queued','sending'].includes(d.delivery))controls.append(link('Повторить письмо',()=>confirmAction('Повторить письмо?','Новая ссылка поступит в ящик менеджера. Повтор доступен через минуту после отправки.','Отправить ещё раз',()=>send('resend')),'envelope'));
    box.append(controls);return box;
  }
  function startNew(){
    if(!busy)by('new').click();
  }
  // Both participants see the same server-calculated amounts. No example data here.
  function dealFlow(d){
    if(d.partner)return div('flow deal-flow partner-flow',el('strong','',d.name),sm('Согласование пилота'),el('strong','',d.label));
    const b=d.balance;
    const figure=!b?d.label:b.status==='ready'?rub(b.total)+' к резерву':
      b.status==='refunded'?rub(b.returned)+' возвращено':
      b.status==='paid'?rub(b.paid)+' исполнителю':rub(b.held)+' в резерве';
    const card=(glyph,label,value,cls='')=>{
      const mark=el('span','deal-icon '+glyph);
      mark.setAttribute('aria-hidden','true');
      return div('box'+cls,mark,el('small','',label),el('strong','',value));
    };
    return div('flow deal-flow',card('client','Заказчик',d.client),
      card('shield','Демо · без реальных платежей',figure,b?.status==='refunded'?' bank refund':' bank'),
      card('provider','Исполнитель',d.name));
  }
  function client(poll=false){
    if(!state?.demoSales)return;
    const d=deal(), human=live(), active=d&&!d.closed;
    const page=by('chat-page');
    const prev=lastView;
    lastView={human,chat:state.chatId};
    if(previous!==state.chatId){
      clearTimeout(noticeTimer);
      if(by('dk-toast'))by('dk-toast').hidden=true;
      privateDraft=personal.get(state.chatId)||'';previous=state.chatId;modal?.close();
      inTrash=false;offset=0;
      if(!human)by('message').value=privateDraft;
    }
    const log=by('log'),messages=by('messages');
    const header=by('chat-page').querySelector('.panel-head');
    if(chatLanguage()==='ru')by('contact-hint').replaceChildren(ic('lock'),' '+(active?'Менеджер не увидит переписку с ИИ':'Перед отправкой вы сможете проверить ТЗ'));
    header.querySelector('.locale-selector').hidden=human;
    let nav=by('dk-nav');
    if(!nav){
      nav=line(link('Мои заказы',openProjects,'layout-sidebar'),link('Новый заказ',newProject,'plus-lg'));
      nav.id='dk-nav';header.after(nav);
    }
    nav.hidden=false;
    const reset=by('new');reset.hidden=true;
    header.querySelector('.agent-mark')?.replaceChildren(ic(human?'person':'compass'));
    const side=by('chat-page').querySelector('.side');
    let rail=by('dk-rail');
    if(!rail){
      page.classList.add('has-projects');
      rail=el('aside','panel dk-rail');rail.id='dk-rail';rail.setAttribute('aria-label','Заказы');
      page.insertBefore(rail,page.querySelector('.conversation'));
    }
    loadChats(!poll);
    const third=by('steps').lastElementChild;
    third.querySelector('small').textContent=human?'Менеджер в чате':active?'Ждём ответа менеджера':'Ответ менеджера в этом чате';
    const aside=side.querySelector('.brief');
    aside.hidden=!!active;by('how').hidden=!!active;
    page.classList.toggle('dk-active',!!active);
    let order=by('dk-order');
    if(!order){order=el('section','panel dk-order');order.id='dk-order';side.prepend(order)}
    order.hidden=!active;
    order.replaceChildren();
    if(active){
      order.append(el('h3','',d.name),sm('Заявка '+d.id));
      if(human){
        order.append(summary(d));
        const event=d.events.findLast(e=>e.type==='offer');
        if(event&&['offer','agreed'].includes(d.stage))
          order.append(div('dk-slot',ic('calendar3'),div('dk-stack',el('b','',date(event.offer.when)+' мск'),sm(event.offer.place))));
      }else order.append(delivery(d));
      if(state.analysis){
        const note=div('dk-insight',el('h4','','Разбор задачи'),el('p','',state.analysis.action),sm('Видите только вы'));
        order.append(note);
      }
    }
    let status=by('dk-status');
    if(!status){status=el('div');status.id='dk-status';log.before(status)}
    status.replaceChildren();
    by('dk-bar')?.remove();
    by('dk-private')?.remove();
    const old=by('dk-pinned');if(old)old.remove();
    if(!active){
      if(!selected)by('composer').hidden=false;
      if(d?.closed)status.append(div('dk-note',ic('info-circle'),d.label+'. Выберите другую компанию или уточните задачу.'));
      return;
    }
    by('composer').hidden=human;by('choices-wrap').hidden=true;by('match-ready').hidden=true;
    if(!human){
      status.append(div('dk-note',ic('envelope'),el('span','',['verify','rejected'].includes(d.delivery)
        ?'Проверьте доставку приглашения в карточке заявки.'
        :'Ждём ответа от «'+d.name+'». Пока сообщения видите только вы и помощник.')));
      by('message').placeholder='Личный вопрос помощнику…';
      by('message').setAttribute('aria-label','Личный вопрос помощнику');
      return;
    }
    dictation.abort();
    if(prev?.chat===state.chatId&&!prev.human&&by('message').value.trim()){
      privateDraft=by('message').value;by('message').value='';
      personal.set(state.chatId,privateDraft);
    }
    const follow=!poll||log.scrollHeight-log.scrollTop-log.clientHeight<55;
    const offsetY=log.scrollTop;
    if(!messages.querySelector('.dk-history')){
      const history=div('dk-history',...messages.childNodes);
      history.setAttribute('aria-label','Переписка с ИИ видна только вам');
      messages.append(history);
    }
    if(privateDraft){
      const draft=el('details','dk-draft');draft.id='dk-private';
      draft.append(el('summary','','Личный черновик не отправлен'),el('p','dk-pre',privateDraft));status.append(draft);
    }
    by('chat-title').textContent=d.manager+' · '+d.name;
    by('mode').textContent='Прямой диалог · ИИ отключён';
    by('mode').classList.add('live');
    header.querySelector('.agent-mark')?.replaceChildren(ic('person'));
    if(!messages.querySelector('.dk-connected')){
      const joined=div('dk-connected',ic('person-check-fill'),div('dk-stack',
        el('strong','','К диалогу подключился менеджер · '+d.manager),
        sm('История выше видна только вам. Дальше вы общаетесь напрямую.')));
      joined.setAttribute('role','status');
      messages.append(joined);
    }
    messages.querySelector('.dk-chat')?.remove();
    const events=div('dk-chat');messages.append(events);
    drawEvents(events,d);
    const bar=el('div');bar.id='dk-bar';log.after(bar);
    composer(bar,d);
    requestAnimationFrame(()=>log.scrollTop=follow?log.scrollHeight:offsetY);
  }
  function remember(){
    if(!live()&&state?.chatId)personal.set(state.chatId,by('message').value);
  }
  function newProject(){
    if(busy||pending)return;
    modal?.close();
    inTrash=false;offset=0;
    if(state.revision){remember();startNew();return}
    loadChats(true);by('message').focus();
  }
  function openProjects(){
    const m=dialog('Мои заказы');
    const slot=el('div','projects-mobile');slot.id='projects-mobile';m.append(slot);
    loadChats(true);
  }
  function switchProject(id){
    if(busy||pending)return;
    modal?.close();
    if(id===state.chatId)return;
    remember();
    run(async()=>{
      state=await request('/api/account/open',{id});selected=null;callRequested=false;
      by('message').value='';render();by('chat-page').scrollIntoView({block:'start'});
    },'Открываем заказ…');
  }
  function moveProject(row,restore){
    if(busy||pending)return;
    const move=()=>run(async()=>{
      const current=state.chatId;
      remember();
      const updated=await request('/api/account/trash',{id:row.id,restore});
      if(current!==updated.chatId){
        state=updated;selected=null;by('message').value='';render();
      }
      offset=0;await loadChats(true);
      toast(restore?'Заказ восстановлен':'Заказ в корзине. Его можно восстановить.');
    },'Обновляем список…');
    if(restore)return move();
    confirmAction('Переместить заказ в корзину?',row.title+' · Переписка сохранится. Заказ можно вернуть из корзины.','В корзину',move);
  }
  function paintProjects(rail,items,more,chat){
    const scroll=rail.querySelector('.projects-list')?.scrollTop||0;
    const create=btn('Новый заказ',newProject,'plus-lg','project-create');
    const heading=el('h2','',inTrash?'Корзина':'Мои заказы');
    const list=div('projects-list');
    if(!state.revision&&!inTrash&&!offset){
      list.append(div('project-empty',ic('stars'),el('strong','','Новая задача'),sm('Опишите её ассистенту')));
    }
    for(const row of items){
      const active=row.id===chat;
      const b=btn('',()=>inTrash?moveProject(row,true):switchProject(row.id),null,'project-main');
      const status=row.deal||(row.stage==='results'?'Подбор готов':'Диалог с ИИ');
      b.title=row.title+' · '+status;
      b.append(el('strong','',row.title),div('project-status',ic(row.ongoing?(row.manager?'person-check-fill':'clock'):row.stage==='results'?'check2-circle':'stars'),sm(status)));
      if(active)b.setAttribute('aria-current','true');
      const item=div('project-item'+(active?' current':'')+(row.ongoing&&row.manager?' direct':''),b);
      if(!row.ongoing||inTrash){
        const restore=inTrash;
        const control=btn('',()=>moveProject(row,restore),restore?'arrow-counterclockwise':'trash3','project-move');
        control.title=restore?'Восстановить':'В корзину';
        control.setAttribute('aria-label',control.title+' · '+row.title);
        item.append(control);
      }
      list.append(item);
    }
    if(!list.children.length)list.append(el('p','project-placeholder',inTrash?'В корзине пусто':'Заказов пока нет'));
    const ft=div('project-foot',link(inTrash?'К заказам':'Корзина',()=>{inTrash=!inTrash;offset=0;loadChats(true)},inTrash?'arrow-left':'trash3'));
    if(offset)ft.append(link('Назад',()=>{offset=Math.max(0,offset-30);loadChats(true)},'chevron-left'));
    if(more)ft.append(link('Ещё',()=>{offset+=30;loadChats(true)},'chevron-right'));
    rail.replaceChildren(heading,create,list,ft);
    list.scrollTop=scroll;
    const current=list.querySelector('.current');
    if(current&&current.offsetTop+current.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=current.offsetTop;
  }
  async function loadChats(force){
    const rail=by('dk-rail');
    if(!rail||!force&&Date.now()-lastList<10000)return;lastList=Date.now();
    const chat=state.chatId,n=++listRequest;
    if(!rail.childElementCount)paintProjects(rail,[],false,chat);
    try{
      const {items,more}=await request('/api/account/history?offset='+offset+'&trash='+(inTrash?1:0));
      if(chat!==state.chatId||n!==listRequest)return;
      const stamp=[chat,inTrash,offset,more,JSON.stringify(items)].join('|');
      if(roomsVersion!==stamp||force)paintProjects(rail,items,more,chat);
      roomsVersion=stamp;
      if(by('projects-mobile'))paintProjects(by('projects-mobile'),items,more,chat);
    }catch{
      const retry=()=>link('Загрузить заказы',()=>loadChats(true),'arrow-clockwise');
      if(n===listRequest){
        rail.replaceChildren(retry());
        by('projects-mobile')?.replaceChildren(retry());
      }
    }
  }
const rub=n=>(n/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
  const wallet=d=>d.balance?btn('Расчёты · демо',settlement,'shield-check'):'';
  function settlement(){
    const d=deal(),b=d.balance,ctx=base(),m=dialog('Расчёты по сделке');
    m.append(div('dk-note',ic('info-circle'),'Демо · деньги не списываются и не переводятся.'),
      el('strong','',d.label+' · принято этапов '+b.accepted+' из '+b.count));
    const box=div('dk-quote');
    for(const [key,value] of [['Цена',b.total],['В резерве',b.held],['Выплачено исполнителю',b.paid],
      ['Комиссия платформы · '+b.rate/100+'%',b.commission],['Возвращено',b.returned]]){
      box.append(div('dk-between',el('span','',key),el('b','',rub(value))));
    }
    m.append(box);
    const ask=(type,label,prompt)=>link(label,()=>{
      const next=dialog(label);
      form(next,label,[input(prompt,'reason',800,'','area')],fields=>send(type,fields,ctx));
    });
    const commit=(type,label,info)=>action(label,()=>confirmAction(label+'?',info,label,()=>send(type,{},ctx)));
    const client=role==='client';
    if(b.status==='ready'){
      m.append(sm('За все этапы исполнитель получит '+rub(b.net)+', комиссия составит '+rub(b.fee)+'.'));
      if(d.stage==='signing')m.append(sm('Сначала завершите согласование договора.'));
      else if(client)m.append(commit('reserve','Зарезервировать '+rub(b.total),'Учебный резерв без списания денег. Оплата каждого этапа моделируется только после приёмки.'));
      else m.append(sm('Ждём резервирования заказчиком.'));
    }
    if(['working','review'].includes(b.status)){
      const gross=Math.round(b.total*(b.accepted+1)/b.count);
      const fee=Math.round(gross*b.rate/10000)-b.commission;
      const amount=gross-b.paid-b.commission;
      m.append(el('b','','Этап '+(b.accepted+1)+' · '+rub(amount)),sm('Исполнителю '+rub(amount-fee)+' · комиссия '+rub(fee)));
      const agreed=d.events.findLast(e=>e.type==='confirm');
      const kpi=b.accepted===b.count-1&&agreed&&d.events[agreed.offerIndex].offer.kpi;
      if(kpi)m.append(sm('Нужно пройти не менее '+kpi.minimum+' из '+kpi.sample+' проверок.'));
      if(b.status==='working'&&!client){
        if(kpi)m.append(link('Сдать этап',()=>{
          const permission=el('label','dk-consent'),check=el('input');
          check.type='checkbox';
          permission.append(check,'Разрешаю показать тип задачи, дату, номер сдачи и числа проверок как учебный результат в каталоге после согласия заказчика.');
          form(dialog('Сдать этап'),'Сдать этап',[
            input('Опишите результат и приложите протокол в чате','reason',800,'','area'),
            input('Сколько проверок пройдено из '+kpi.sample,'passed',5),permission
          ],fields=>send('submitWork',{...fields,share:check.checked},ctx));
        }));
        else m.append(ask('submitWork','Сдать этап','Опишите результат. Материалы можно приложить в чате.'));
      }
      if(b.status==='review'&&client){
        const work=d.events.findLast(e=>e.type==='submitWork');
        const info='Из учебного резерва уйдёт '+rub(amount)+', включая комиссию '+rub(fee)+'.';
        m.append(el('p','',work.note));
        if(!kpi)m.append(commit('acceptWork','Принять этап',info));
        else if(work.passed>=kpi.minimum){
          const box=el('input');box.type='checkbox';
          const consent=el('label','dk-consent');
          consent.append(box,'Показать в каталоге учебный результат под названием компании. Видны только тип задачи, дата, номер сдачи и числа проверок.');
          m.append(sm('Сверьте протокол и остальные ограничения ТЗ до приёмки.'),work.share?consent:sm('Менеджер оставил результат закрытым.'),
            action('Принять этап',()=>confirmAction('Принять этап?',info,'Принять этап',()=>send('acceptWork',{publish:box.checked},ctx))));
        }else m.append(el('p','dk-warning','Результат ниже согласованного порога. Выплата недоступна.'));
        m.append(ask('reviseWork','Вернуть на доработку','Что нужно исправить?'));
      }
      m.append(ask('dispute','Открыть спор','Опишите разногласия. Администратор увидит историю расчётов. Выплаты будут приостановлены.'));
    }
    if(b.status==='disputed')m.append(el('p','','Выплаты приостановлены до решения администратора. '+b.reason));
  }
  function summary(d){
    const left=div('dk-stack',el('b','',d.label));
    if(d.partner)return div('dk-between dk-summary',left,line(link('Ваше ТЗ',()=>fileView(d.files[0]),'file-earmark-text'),link('Документы · '+d.files.length,documents,'folder2-open'),link('Встреча',terms,'calendar2-check')));
    return div('dk-between dk-summary',left,line(wallet(d),btn('Документы · '+d.files.length,documents,'folder2-open'),
      link('Условия',terms,'calendar2-check')));
  }
  function offerSummary(o){
    const a=div('dk-quote',el('strong','',o.scope),el('p','',o.result));
    if(o.kpi)a.append(el('b','','Порог последнего этапа · '+o.kpi.minimum+' из '+o.kpi.sample+' проверок'));
    if(o.price!=='После обсуждения')a.append(div('dk-price',o.price));
    if(o.duration!=='После обсуждения')a.append(sm(o.duration));
    a.append(line(ic('calendar3'),date(o.when)+' мск'),sm(o.place));if(o.plan){
      const p=o.plan;
      a.append(sm('Демо · этапов '+p.count+' · комиссия '+p.rate/100+'% ('+rub(p.fee)+') · исполнителю '+rub(p.net)));
    }
    return a;
  }
  function agreementControls(n){
    const ctx=base();
    return line(action('Согласовать',()=>confirmAction('Согласовать условия?','Время встречи и условия появятся в обоих чатах. Договор подписывается отдельно.','Согласовать',()=>send('confirm',{offer:n},ctx)),'check2'),
      link('Запросить правки',task(async()=>{await send('revise',{offer:n},ctx);modal?.close()}),'pencil'));
  }
  function terms(){
    const d=deal(),m=dialog('Условия сделки');
    if(role==='client'&&d.partner)m.append(link('Повторить приглашение менеджеру',()=>confirmAction('Отправить новую ссылку?','ТЗ и новая ссылка поступят тому же представителю компании.','Отправить',()=>send('resend')),'envelope'));
    if(role==='client'&&!d.partner)m.append(link('Повторить приглашение менеджеру',()=>confirmAction('Отправить новую ссылку?', 'Она поступит на sales@rtyujbvb.ru. Старые неиспользованные ссылки перестанут работать.', 'Отправить',()=>send('resend')),'envelope'));
    const n=d.events.findLastIndex(e=>e.type==='offer');
    if(n>=0)m.append(offerSummary(d.events[n].offer));
    else m.append(el('p','','Менеджер сможет предложить стоимость, сроки и время встречи прямо в этом чате.'));
    if(role==='client'&&d.stage==='offer')m.append(agreementControls(n));
    if(role==='manager'&&['chat','offer'].includes(d.stage))m.append(action('Назначить сделку',prepareOffer,'calendar-plus'));
    if(['agreed','signing','signed','done','files'].includes(d.stage))m.append(div('dk-note',ic('check-circle'),'Условия согласованы'));
  }
  function drawEvents(node,d){
    const n=d.events.findLastIndex(e=>e.type==='offer');
    const records=[];
    for(const [i,e] of d.events.entries()){
      const own=e.role===role;
      if(e.note)records.push(div('dk-event',ic('shield-check'),'Демо · '+date(e.at)+' · '+e.note));
      if(e.type==='join'&&sales)records.push(div('dk-event',ic('person-check'),'Вы подключились к диалогу · '+date(e.at)));
      if(e.attachments?.length){
        const group=div('dk-stack dk-file-message '+(own?'dk-own':''),el('span','dk-by',(own?'Вы':who(e.role,d))+' · '+date(e.at)));
        for(const id of e.attachments){
          const file=d.files.find(f=>f.id===id);
          if(file)group.append(fileTile(file));
        }
        if(e.text)group.append(div('bubble '+(own?'user':'assistant'),el('span','',e.text)));
        records.push(group);
      }else if(e.text){
        records.push(div('bubble '+(own?'user':'assistant'),el('span','dk-by',(own?'Вы':who(e.role,d))+' · '+date(e.at)),el('span','',e.text)));
      }else if(e.type==='offer'){
        const block=div('dk-offer',sm((d.partner?'Предложение о встрече':'Условия сделки')+' · '+date(e.at)),offerSummary(e.offer));
        if(i===n&&d.stage==='offer'&&role==='client')block.append(agreementControls(i));
        records.push(block);
      }else if(e.file){
        const f=d.files.find(f=>f.id===e.file);
        if(!f)continue;
        if(e.type==='sign'||e.type==='delegate'){
          const message=e.type==='delegate'?'Документ направлен подписанту':who(e.role,d)+(e.method==='demo'?' · учебная подпись':' · подпись КриптоПро');
          records.push(div('dk-event',ic('pen'),message+' · '+f.name+' · версия '+f.version));
        }else records.push(fileTile(f));
      }else if(['revise','confirm'].includes(e.type)){
        records.push(div('dk-event',ic('calendar-check'),e.type==='confirm'?'Условия и встреча согласованы · '+date(d.events[e.offerIndex].offer.when)+' мск':'Клиент запросил правки условий'));
      }
    }
    node.replaceChildren(...records);
  }
  function fileCard(f,open){
    const ext=f.name.split('.').pop().toUpperCase();
    const size=f.size<1024?f.size+' Б':f.size<1048576?Math.ceil(f.size/1024)+' КБ':(f.size/1048576).toFixed(1)+' МБ';
    const badge=el('span','dk-format',ext);
    badge.dataset.ext=ext;
    const b=btn('',open,null,'dk-file-card');
    b.title=f.name;
    b.append(badge,div('dk-stack',el('b','',f.name),sm(size)),ic('chevron-right'));
    return b;
  }
  function textPreview(m,f,read){
    if(!/\.(txt|md|csv|tsv|json|xml)$/i.test(f.name))return;
    const pre=el('pre','dk-pre','Загружаем текст…');m.append(pre);
    read().then(bytes=>{
      const text=new TextDecoder().decode(bytes);
      pre.textContent=text.slice(0,120000);
      if(text.length>120000)m.append(sm('Показано начало текста. В файле сохранён весь текст.'));
    }).catch(e=>{pre.textContent=e.message});
  }
  function attachments(d,t,submit,bar){
    const key=binding(),node=div('dk-tray');
    node.setAttribute('aria-live','polite');
    const picker=el('input','dk-picker');
    picker.type='file';picker.multiple=true;picker.accept=accept;picker.hidden=true;
    const pick=btn('Прикрепить',()=>picker.click(),'paperclip');
    pick.title=fileHelp;
    bar.prepend(pick,picker);
    bar.append(sm('Можно перетащить в чат · до 6 МБ'));
    const list=()=>pendingFiles.get(key)||[];
    function refresh(){
      const files=list();
      submit.disabled=!files.length&&!t.value.trim();
      if(t.name==='text')t.required=!files.length;
    }
    function paint(){
      const files=list();
      node.replaceChildren();node.hidden=!files.length;
      for(const f of files){
        const card=fileCard(f,()=>{
          const m=dialog('Вложение');
          m.append(el('p','dk-name',f.name),sm('Файл будет доступен собеседнику после отправки.'));
          textPreview(m,f,()=>f.arrayBuffer());
          const a=el('a','dk-link','Скачать копию');a.download=f.name;a.href=URL.createObjectURL(f);
          m.addEventListener('close',()=>URL.revokeObjectURL(a.href),{once:true});m.append(a);
        });
        const remove=btn('',()=>{
          if(pending||key!==binding())return;
          const rest=list().filter(v=>v!==f);
          if(rest.length)pendingFiles.set(key,rest);else pendingFiles.delete(key);
          paint();t.focus({preventScroll:true});
        },'','dk-remove');
        remove.textContent='×';
        remove.title='Убрать '+f.name;remove.setAttribute('aria-label',remove.title);
        node.append(div('dk-staged',card,remove));
      }
      refresh();
    }
    function add(incoming){
      if(!picker.isConnected||key!==binding()||pending)return toast('Дождитесь обновления чата и добавьте файл ещё раз.',true);
      const files=[...list()],errors=[];
      let total=files.reduce((s,f)=>s+f.size,0);
      const saved=d.files.reduce((s,f)=>s+f.size,0);
      for(const f of incoming){
        if(files.length>=10){errors.push('До 10 файлов на сообщение.');break}
        if(!f.size){errors.push('Пустой файл или папка. Выберите документ.');continue}
        if(!accept.split(',').some(ext=>f.name.toLowerCase().endsWith(ext))){errors.push('Формат не поддерживается. '+fileHelp);continue}
        if(f.name.length>125||/[\\/\n\r:*?"<>|]/.test(f.name)){errors.push('Измените имя файла, максимум 125 символов.');continue}
        if(total+f.size>6291456){errors.push('Файл не добавлен. На сообщение доступно 6 МБ.');continue}
        if(files.length+d.files.length>=35||saved+total+f.size>33554432){errors.push('Лимит заявки — 35 документов и 32 МБ.');continue}
        files.push(f);total+=f.size;
      }
      if(files.length)pendingFiles.set(key,files);
      paint();t.focus();
      if(errors.length)toast(errors[0],true);
    }
    picker.onchange=()=>{add([...picker.files]);picker.value=''};
    picker.addEventListener('desk-files',e=>add(e.detail));
    t.addEventListener('paste',e=>{
      const clip=e.clipboardData;
      if(!clip)return;
      const text=clip.getData('text/plain');
      if(clip.files.length&&!text){e.preventDefault();add([...clip.files]);return}
      if(!text)return;
      if(text.length>=1500||text.split(/\r\n?|\n/,12).length>=12||text.length+t.value.length-(t.selectionEnd-t.selectionStart)>t.maxLength){
        e.preventDefault();
        const used=new Set([...d.files,...list()].map(f=>f.name));
        let i=1,name='Вставленный текст.txt';
        while(used.has(name))name='Вставленный текст ('+(++i)+').txt';
        add([new File([text],name,{type:'text/plain;charset=utf-8'})]);
      }
    });
    paint();
    return {node,refresh,hasFiles:()=>list().length>0};
  }
  // Resolve the current composer on every drop, including after a chat refresh.
  const dropZone=()=>document.querySelector(sales?'.dk-channel':'#chat-page:not([hidden]) .conversation');
  const endDrag=()=>document.querySelector('.dk-drop')?.classList.remove('dk-drop');
  document.addEventListener('dragover',e=>{
    if(!e.dataTransfer?.types.includes('Files'))return;
    const zone=dropZone();
    if(!zone?.querySelector('.dk-picker')||modal?.open)return;
    e.preventDefault();e.dataTransfer.dropEffect='copy';zone.classList.add('dk-drop');
  });
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)endDrag()});
  window.addEventListener('blur',endDrag);
  document.addEventListener('dragend',endDrag);
  document.addEventListener('drop',e=>{
    endDrag();
    const picker=dropZone()?.querySelector('.dk-picker');
    if(!picker||!e.dataTransfer?.types.includes('Files'))return;
    e.preventDefault();
    if(modal?.open)return toast('Закройте окно и перетащите документ в чат.',true);
    picker.dispatchEvent(new CustomEvent('desk-files',{detail:[...e.dataTransfer.files]}));
  });
  function composer(host,d){
    const key=binding(), manager=role==='manager';
    const bar=line();
    if(manager&&['chat','offer'].includes(d.stage))bar.append(action(d.stage==='chat'?(d.partner?'Предложить встречу':'Назначить сделку'):'Изменить условия',prepareOffer,'calendar-plus'));
    if(!d.partner&&manager&&['agreed','signing'].includes(d.stage))bar.append(action(d.stage==='agreed'?'Составить договор':'Новая версия договора',prepareContract,'file-earmark-text'));
    if(role==='client'&&d.stage==='offer')bar.append(action('Посмотреть условия',terms,'calendar-check'));
    if(['signed','files'].includes(d.stage))bar.append(link('Добавить акт',()=>pickFile('act'),'file-earmark-check'));
    const form=el('form','dk-composer'),t=el('textarea');
    t.rows=2;t.maxLength=1800;t.placeholder='Сообщение для '+(manager?'клиента':'менеджера')+'…';
    t.setAttribute('aria-label',t.placeholder);
    t.value=drafts.get(key)||'';
    const submit=el('button','primary');submit.type='submit';submit.append(ic('send-fill'));submit.setAttribute('aria-label','Отправить сообщение');
    const tray=attachments(d,t,submit,bar);
    t.oninput=()=>{drafts.set(key,t.value);tray.refresh()};t.oninput();
    t.onkeydown=e=>{
      if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!matchMedia('(pointer:coarse)').matches){e.preventDefault();form.requestSubmit()}
    };
    form.append(t,submit);
    form.onsubmit=async ev=>{
      ev.preventDefault();if((!t.value.trim()&&!tray.hasFiles())||pending||key!==binding())return;
      submit.disabled=true;t.readOnly=true;
      try{
        await send('message',{text:t.value});
        drafts.delete(key);
        if(key===binding()){
          const next=document.querySelector('.dk-composer textarea');if(next){next.value='';next.oninput();next.focus({preventScroll:true})}
        }
      }catch(e){toast(e.message,true);submit.disabled=false}
      finally{t.readOnly=false}
    };
    if(bar.childElementCount)host.append(bar);
    host.append(tray.node,form);
  }
  function prepareOffer(){
    const d=deal(),m=dialog(d.partner?'Предложить встречу':'Назначить сделку'),ctx=base();
    const o=d.events.findLast(e=>e.type==='offer')?.offer||{};
    const suggested=!o.scope&&d.brief.match(/(?:приёмка при|принять) (\d{1,5}) из (\d{1,5})(?!\d)/iu);
    const protocol=d.brief.split('Предлагаемая проверка. ')[1]?.slice(0,600);
    const date=new Date(Date.now()+86400000+10800000).toISOString().slice(0,10)+'T12:00';
    if(d.partner)return form(m,'Предложить клиенту',[
      input('Что проверим','scope',800,o.scope||d.brief.split('\n')[0].replace(/^Задача — /,'').slice(0,800),'area'),
      input('Критерий успеха','result',600,o.result||protocol||'','area'),
      input('Дата и время встречи по Москве','slot',16,o.slot||date,'datetime-local'),
      input('Где встретимся','place',300,o.place||'В чате заявки'),
      input('Стоимость, если известна','price',150,o.price==='После обсуждения'?'':o.price||'','text',false),
      input('Срок, если известен','duration',160,o.duration==='После обсуждения'?'':o.duration||'','text',false)
    ],fields=>send('offer',fields,ctx));
    form(m,'Предложить клиенту',[
      input('Что сделаем','scope',800,o.scope||d.brief.split('Предлагаемая проверка. ')[0].trim().slice(0,800)||d.brief.slice(0,800),'area'),
      input('Как клиент проверит результат','result',600,o.result||protocol||'Проверим на контрольном примере заказчика.','area'),
      input('Всего проверок на последнем этапе · необязательно','sample',5,o.kpi?.sample||suggested?.[2]||'','text',false),
      input('Минимум успешных проверок · если указан объём','minimum',5,o.kpi?.minimum||suggested?.[1]||'','text',false),
      input('Цена в рублях · комиссия '+d.rate/100+'% включена','price',25,o.plan?(o.plan.total/100).toFixed(2):o.price||''),
      input('Равные этапы · от 1 до 5','count',1,o.plan?.count||1),
      input('Срок выполнения','duration',160,o.duration||''),
      input('Дата и время встречи · Москва','slot',16,o.slot||date,'datetime-local'),
      input('Формат и место встречи','place',300,o.place||'В чате заявки')
    ],fields=>send('offer',{...fields,rate:d.rate},ctx));
  }
  function prepareContract(){
    const d=deal(),m=dialog('Составить договор'),ctx=base();
    const o=d.events[d.events.findLast(e=>e.type==='confirm').offerIndex].offer;
    m.append(offerSummary(o),sm('В проект войдут согласованные условия и ТЗ. Можно также прикрепить готовый договор.'));
    form(m,'Направить проект клиенту',[
      input('Заказчик','customer',180,d.client),input('Исполнитель','vendor',180,d.name),
      input('Порядок оплаты и дополнительные условия','terms',2800,'Оплата после приёмки результата в течение 5 рабочих дней.','area'),
      sm('Учебный проект. Каждая новая версия требует подписания заново.')
    ],fields=>send('contract',fields,ctx));
  }
  function fileTile(f){
    if(f.inline)return fileCard(f,()=>fileView(f));
    const b=btn('',()=>fileView(f),null,'dk-doc');
    const detail=(f.archived?'В архиве · ':'')+'Версия '+f.version+' · '+(f.signatures[0]?.method==='demo'?'Демо · ':'')+f.signatures.length+' из 2 подписей';
    b.append(div('dk-ficon',ic('file-earmark-text')),div('dk-stack',el('b','',titles[f.kind]+' · '+f.name),sm(detail)),ic('chevron-right'));
    return b;
  }
  function documents(){
    const m=dialog('Документы сделки'),d=deal();
    m.append(el('p','',d.id+' · '+d.name));
    const list=div('dk-list');
    for(const f of [...d.files].reverse())list.append(fileTile(f));
    m.append(list);
    if(live()&&role!=='director'){
      const actions=line(btn('Прикрепить в чат',()=>{m.close();document.querySelector('.dk-picker')?.click()},'paperclip'));
      if(!d.partner)actions.append(link('Документ на подпись',pickFile,'file-earmark-text'));
      m.append(actions);
    }
  }
  const bytesTo64=bytes=>{
    const a=new Uint8Array(bytes);let raw='';
    for(let i=0;i<a.length;i+=16000)raw+=String.fromCharCode(...a.subarray(i,i+16000));
    return btoa(raw);
  };
  async function fetchFile(f,ctx=target()){
    const buffer=await api({...ctx,action:'download',file:f.id});
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),c=>c.toString(16).padStart(2,'0')).join('');
    if(digest!==f.sha)throw Error('Контрольная сумма файла не совпала. Откройте его заново.');
    return buffer;
  }
  function download(f){
    return link('Скачать',task(async()=>{
      const a=el('a');a.href=URL.createObjectURL(new Blob([await fetchFile(f)],{type:'application/octet-stream'}));
      a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }),'download');
  }
  function pickFile(kind){
    if(typeof kind!=='string')kind='file';
    const m=dialog('Прикрепить документ'),ctx=base(),d=deal();
    const type=el('label','dk-field','Тип документа'),select=el('select');select.name='kind';
    for(const k of ['file','brief','offer','contract','amendment','act']){
      if(k==='contract'&&!(role==='manager'&&['agreed','signing'].includes(d.stage)))continue;
      if(k==='act'&&!['signed','files','done'].includes(d.stage))continue;
      select.add(new Option(titles[k],k));
    }
    select.value=kind;type.append(select);
    const file=el('input');file.type='file';file.name='attachment';file.accept=accept;file.required=true;
    const hint=sm('');
    select.onchange=()=>{
      const old=d.files.find(f=>f.kind===select.value&&!f.archived);
      hint.textContent=old&&select.value!=='file'?'Будет создана версия '+(old.version+1)+'. Подписи старой версии не переносятся.':'Файл станет доступен второй стороне.';
    };select.onchange();
    form(m,'Отправить в чат',[type,file,sm('PDF, Office, OpenDocument, текст или изображение · до 6 МБ'),hint],async fields=>{
      const f=fields.attachment;if(f.size>6291456)throw Error('Файл больше 6 МБ.');
      await send('upload',{data:bytesTo64(await f.arrayBuffer()),name:f.name,kind:fields.kind},ctx);
    });
  }
async function demoProof(f,ctx){
    await fetchFile(f,ctx);
    const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    const statement=JSON.stringify(['KV-DEMO-1',ctx.id,f.id,f.sha,role==='client'?'client':'manager']);
    const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,new TextEncoder().encode(statement));
    const pub=await crypto.subtle.exportKey('spki',key.publicKey);
    await send('sign',{file:f.id,method:'demo',signature:bytesTo64(signature),key:bytesTo64(pub)},ctx);
    toast('Учебная подпись проверена и сохранена');
  }
  function cades(f,ctx,sig){
    if(!('BroadcastChannel' in window)||!window.isSecureContext)return toast('Откройте сайт в браузере с поддержкой КриптоПро по HTTPS.',true);
    const id=crypto.randomUUID(),channel=new BroadcastChannel('deal-sign-'+id);
    const cleanup=()=>{clearTimeout(timer);channel.close()};
    const timer=setTimeout(cleanup,20*60000);
    channel.onmessage=async({data})=>{
      try{
        if(data==='ready'){
          const file=new File([await fetchFile(f,ctx)],f.name);
          channel.postMessage({file,signature:sig?new Uint8Array(await fetchFile(sig,ctx)):null});
          if(sig)cleanup();
        }else if(!sig&&data?.signature instanceof Uint8Array&&data.digest===f.sha){
          await send('sign',{file:f.id,method:'cades',signature:bytesTo64(data.signature)},ctx);
          channel.postMessage({ok:true});cleanup();modal?.close();toast('Подпись сохранена');
        }
      }catch(e){channel.postMessage({error:e.message});toast(e.message,true)}
    };
    window.open('/deal-sign#deal='+id,'_blank','noopener,noreferrer');
  }
  function fileView(f){
    const d=deal(),m=dialog(titles[f.kind]),ctx=base();
    const side=role==='client'?'client':'manager';
    m.append(el('p','dk-name',f.name),sm('Версия '+f.version+' · '+date(f.at)+' мск · '+Math.ceil(f.size/1024)+' КБ'),
      line(download(f)),sm('SHA-256 · '+f.sha));
    textPreview(m,f,()=>fetchFile(f,ctx));
    if(d.partner||f.inline)return;
    const checks=div('dk-list');
    for(const party of ['client','manager']){
      const sig=f.signatures.find(x=>x.by===party);
      const label=party==='client'?'Заказчик':sig?.director?'Подписант компании':'Исполнитель';
      const b=div('dk-stack',el('b','',label),sm(sig?(sig.method==='demo'?'Учебная подпись':'Электронная подпись')+' · '+date(sig.at):'Ожидается подпись'));
      if(sig){
        const actions=line(download(sig));
        if(sig.method==='cades')actions.append(link('Проверить в КриптоПро',()=>cades(f,ctx,sig),'shield-check'));
        b.append(actions);
      }
      checks.append(b);
    }
    m.append(checks);
    if(f.archived){m.append(el('p','','Документ в архиве. Подписывать можно только последнюю версию.'));return}
    if(!live()||f.signatures.some(s=>s.by===side))return;
    if(role==='manager'&&f.delegated){
      const sent={accepted:'Письмо отправлено',sending:'Идёт отправка',queued:'Письмо в очереди',verify:'Доставка не подтверждена',rejected:'Ошибка отправки'};
      m.append(el('p','', 'Передано подписанту · '+(sent[f.delivery]||'ожидаем отправку')),
      link('Отправить повторно',task(async()=>{await send('delegate',{file:f.id},ctx);m.close()}),'envelope'));return;
    }
    const method=f.signatures[0]?.method;
    m.append(el('p','dk-small','Перед подписанием проверьте файл и его версию. У обеих сторон должен совпадать способ подписания.'));
    const actions=line();
    if(method!=='cades')actions.append(action('Подписать в демо',()=>confirmAction('Подписать в демо?',f.name+' · версия '+f.version+'. Будет создана учебная подпись. Личность не удостоверяется, юридических обязательств нет.','Подписать в демо',()=>demoProof(f,ctx)),'pen'));
    if(method!=='demo')actions.append(btn('УКЭП · КриптоПро',()=>cades(f,ctx),'shield-lock'));
    m.append(actions);
    if(role==='manager')m.append(link('Передать директору на подпись',()=>confirmAction('Передать документ?', 'В демонстрации ссылка с доступом только к этой версии документа придёт на sales@rtyujbvb.ru. Подпись компании поставит получатель.','Отправить ссылку',()=>send('delegate',{file:f.id},ctx)),'forward'));
    m.append(sm('Сервер проверяет соответствие подписи документу. Полномочия и квалификацию сертификата проверяйте отдельно.'));
  }
  function makeAccess(){
    const id=desk.id,company=desk.name;
    confirmAction('Вход с другого устройства',company+' · '+id+'. Новый пароль заменит старый для этой заявки. Текущий чат останется открытым.','Создать логин и пароль',async()=>{
      const data=await api({actor:'manager',action:'credentials',id});
      if(id!==desk?.id)return;
      const m=dialog('Доступ к заявке '+id);
      m.append(el('p','','Для входа откройте rtyujbvb.ru/manager. Сохраните данные у себя. Пароль показывается один раз и действует 30 дней.'));
      for(const [title,value] of [['Логин',data.login],['Пароль',data.password]]){
        const field=el('label','access-field',title),control=el('input');
        control.readOnly=true;control.value=value;control.autocomplete='off';control.onclick=()=>control.select();
        field.append(control);m.append(field);
      }
    });
  }
  function showSales(){
    const d=desk;
    by('sales-exit').hidden=false;
    by('sales-info').hidden=true;by('sales-room').hidden=false;
    by('sales-role').textContent=role==='director'?'Кабинет подписанта':'Кабинет менеджера';
    by('sales-access').hidden=role!=='manager'||!!d.closed;
    by('sales-kind').textContent=d.partner?'Партнёр · '+d.name:'Демонстрация';
    const list=by('sales-list');list.replaceChildren();
    for(const r of items){
      const b=btn('',()=>openSales({action:'read',id:r.id,doc:r.doc}),null,'dk-list-item');
      const currentStage=r.id===d.id?d.stage:r.stage;
      b.append(el('strong','',r.name),sm((r.doc?'На подпись · ':currentStage==='waiting'?'Новая · ':'')+r.id));
      if(r.id===d.id&&r.doc===target().doc)b.setAttribute('aria-current','true');
      list.append(b);
    }
    const room=by('sales-room');
    room.querySelector('.deal-flow')?.remove();
    if(role==='manager'&&!d.closed&&d.stage!=='waiting')room.prepend(dealFlow(d));
    const b=by('sales-brief'),h=by('sales-title'),messages=by('sales-messages'),bar=by('sales-bar');
    b.hidden=role==='director';
    b.replaceChildren(el('h2','','ТЗ клиента'),el('p','dk-pre',d.brief||''),sm('Отправлено '+date(d.created)+' мск'));
    messages.replaceChildren();bar.replaceChildren();
    h.replaceChildren(div('dk-between',div('dk-stack',el('h2','',role==='director'?'Подпись документа':d.client||'Заказчик'),sm(d.name+' · '+d.id)),el('span','dk-pill',d.label)));
    if(role==='director'){
      messages.append(el('p','','Доступ только к назначенному документу.'),fileTile(d.files[0]));
      bar.append(action('Открыть документ',()=>fileView(d.files[0]),'file-earmark-text'));return;
    }
    if(d.closed){
      messages.append(el('p','','Заявка закрыта.'));return;
    }
    if(d.stage==='waiting'){
      messages.append(div('dk-note',ic('lock'),'Вам доступно только согласованное ТЗ. Отправьте первое сообщение, чтобы подключиться. Клиент увидит ваше имя, а ИИ отключится в этом заказе.'));
      const form=el('form','dk-fields'),ctx=base();
      const submit=el('button','primary','Принять и ответить');submit.type='submit';submit.append(ic('send'));
      const message=input('Первое сообщение','text',1800,d.partner?'':'Здравствуйте! Ознакомился с вашим ТЗ. Давайте уточним сроки и обсудим следующий шаг.','area');
      const buttons=line(),tray=attachments(d,message.lastChild,submit,buttons);
      message.lastChild.oninput=tray.refresh;
      form.append(input('Ваше имя для клиента','manager',70,d.partner?'':'Менеджер по продажам'),
        message,buttons,tray.node,
        line(submit,link('Отклонить заявку',()=>confirmAction('Отклонить заявку?','Клиент сможет выбрать другую компанию.','Отклонить',()=>send('decline',{},ctx)))));
      form.onsubmit=async ev=>{
        ev.preventDefault();if(pending)return;
        const fields=Object.fromEntries(new FormData(form));
        submit.disabled=true;message.lastChild.readOnly=true;
        try{await send('join',fields,ctx)}catch(e){toast(e.message,true)}
        finally{message.lastChild.readOnly=false;tray.refresh()}
      };
      bar.append(form);return;
    }
    h.append(line(...(d.partner?[]:[wallet(d)]),btn('Документы · '+d.files.length,documents,'folder2-open'),link(d.partner?'Встреча':'Условия',terms,'calendar2-check')));
    drawEvents(messages,d);composer(bar,d);
    requestAnimationFrame(()=>messages.scrollTop=messages.scrollHeight);
  }
  function restricted(text){
    desk=null;items=[];modal?.close();drafts.clear();pendingFiles.clear();
    by('sales-access').hidden=true;
    by('sales-room').hidden=true;
    for(const id of ['sales-messages','sales-title','sales-bar','sales-list','sales-brief'])by(id).replaceChildren();
    by('sales-info').hidden=false;by('sales-info').replaceChildren(el('h2','','Вход по приглашению'),el('p','',text));
    const f=el('form','dk-fields desk-login');
    const username=input('Логин менеджера','login',60),password=input('Пароль','password',100,'','password');
    username.lastChild.autocomplete='username';password.lastChild.autocomplete='current-password';
    const enter=el('button','primary','Войти в заявку');enter.type='submit';
    f.append(el('h3','','Уже создали доступ по ссылке?'),username,password,enter);
    f.onsubmit=async ev=>{
      ev.preventDefault();enter.disabled=true;
      try{await openSales({action:'login',...Object.fromEntries(new FormData(f))})}
      finally{f.reset();enter.disabled=false}
    };
    by('sales-info').append(f);
  }
  async function openSales(data){
    if(pending)return;
    pending=true;
    try{
      let answer=await api({actor,...data});
      if(answer.logout){by('sales-exit').hidden=true;restricted('Вы вышли из кабинета. Для нового входа нужна свежая ссылка.');return}
      if(sales&&answer.deal)history.replaceState(null,'','/manager?request='+encodeURIComponent(answer.deal.id)+(answer.role==='director'?'&doc='+answer.deal.files[0].id:''));
      if(answer.role==='manager'&&answer.deal.stage==='waiting'&&!answer.deal.partner){
        const first=answer.deal;
        try{answer=await api({actor,action:'join',version:first.events.length,id:first.id,manager:'Менеджер по продажам'})}
        catch(err){if(err.status===409)answer=await api({actor,action:'read',id:first.id});else toast('Не удалось подключиться автоматически. Нажмите «Принять и ответить».',true)}
      }
      update(answer);
    }catch(e){
      restricted(e.message);
      if(data.action!=='login'&&e.status!==403)by('sales-info').append(btn('Повторить',()=>openSales(data),'arrow-clockwise'));
      if(data.id||data.access)by('sales-info').append(link('Мои заявки',()=>openSales({action:'read'})));
    }finally{pending=false}
  }
  let polling=false;
  async function poll(){
    if(polling||pending||document.hidden||!sales&&(busy||!state?.demoSales))return;
    if(!sales&&(state.revision||state.account.hasHistory)&&Date.now()-lastList>12000)loadChats(false);
    const d=deal();if(!d||d.closed)return;
    const k=binding();polling=true;
    try{
      const r=await api({...target(),stamp:d.stamp,action:'read'});
      if(!r.same&&k===binding()&&d===deal()&&!pending&&(sales||!busy)){
        const box=document.querySelector('.dk-composer textarea');
        const caret=document.activeElement===box&&box?[box.selectionStart,box.selectionEnd]:null;
        if(sales&&d.stage==='waiting'&&r.deal.stage==='waiting')desk=r.deal;
        else{
          if(modal?.open&&r.deal.events.slice(d.events.length).some(e=>e.type!=='message')){modal.close();toast('Есть изменения в сделке. Проверьте последние сообщения.')}
          update(r);
          if(caret){
            const next=document.querySelector('.dk-composer textarea');
            if(next){next.focus({preventScroll:true});next.setSelectionRange(...caret)}
          }
        }
      }
      if(errors>=3)toast('Связь восстановлена');errors=0;
    }catch(e){
      if(sales&&e.status===403){restricted(e.message);by('sales-info').append(link('Другие заявки',()=>openSales({action:'read'})));return}
      if(!sales&&e.status===409&&k===binding()&&!busy){
        const updated=await request('/api/session').catch(()=>null);
        if(updated&&!busy&&k===binding()){state=updated;selected=null;by('message').value='';render()}
      }else if(++errors===3)toast('Нет связи с чатом. Пробуем подключиться…',true);
    }finally{polling=false}
  }
  if(sales){
    by('sales-access').onclick=makeAccess;
    by('sales-exit').onclick=()=>openSales({action:'logout'});
    const access=location.hash.match(/^#access=([\w-]{43})$/)?.[1];
    const query=new URLSearchParams(location.search);
    if(access)history.replaceState(null,'','/manager');
    const start=()=>openSales(access?{action:'enter',access}:{action:'read',id:query.get('request'),doc:query.get('doc')||''});
    if(!document.hidden)start();else document.addEventListener('visibilitychange',function visible(){if(!document.hidden){document.removeEventListener('visibilitychange',visible);start()}});
  }
  setInterval(poll,2300);
  document.addEventListener('visibilitychange',poll);
  return {client,live,preview};
})();
