'use strict';

const $ = id => document.getElementById(id);
const heroFields = [['page-title','brandSub','heroHeading'],['hero-text','brandMeta','heroDescription']];
const heroDefaults = Object.fromEntries(heroFields.map(([id,field])=>[field,$(id).textContent]));
const sourceDefault = $('catalog-source-label').textContent;
let state;
let selected = null;
let callRequested = false;
let busy = false;
let directory;
let localizeMatch;
let decision;
const via=new URLSearchParams(location.search).get('via');
const campaign=['qr','partner','catalog','test'].includes(via)?'?via='+via:location.hash==='#catalog'?'?via=catalog':'';
let translations={},dictated='',dictatedLang='';
const languages=['ru','en','de','fr','es'];
// The conversation determines the language after the first message. At the
// start of a new one, use the first supported language in browser order.
function chatLanguage(){
  if(state?.messages.length && languages.includes(state.language))return state.language;
  if(state?.localRehearsal)return 'ru';
  for(const tag of [...(navigator.languages || []),navigator.language]){
    const code=tag?.toLowerCase().split(/[-_]/,1)[0];
    if(languages.includes(code))return code;
  }
  return 'ru';
}
function tr(id) { return translations[id]?.[languages.indexOf(chatLanguage())]||translations[id]?.[0]||id; }
function renderHero() {
  const catalog=location.hash==='#catalog';
  const source=$('catalog-source-label');
  source.textContent=!catalog && translations.catalogSource ? tr('catalogSource') : sourceDefault;
  source.lang=!catalog && translations.catalogSource ? chatLanguage() : 'ru';
  if (catalog) {
    $('page-title').textContent='Каталог компаний';
    $('hero-text').textContent='Найдите исполнителя в Краснодарском крае по задаче, названию, городу или ИНН.';
    for (const [id] of heroFields) $(id).removeAttribute('lang');
    return;
  }
  for (const [id,field,key] of heroFields) {
    const node=$(id);
    const value=state?.site?.[field] ?? heroDefaults[field];
    if (value===heroDefaults[field] && translations[key]) {
      node.textContent=key==='heroDescription'&&state?.demoSales&&chatLanguage()==='ru'
        ? 'Опишите задачу, проверьте ТЗ и продолжите разговор с менеджером прямо в этом чате.'
        : tr(key);
      node.lang=chatLanguage();
    } else {
      node.textContent=value;
      node.removeAttribute('lang');
    }
  }
}
function updateLanguage() {
  const language=chatLanguage();
  renderHero();
  for (const id of ['chat-page','main-nav','editor','method-dialog','reset-dialog']) $(id).lang=language;
  document.querySelectorAll('[data-chat-copy]').forEach(node=>{node.textContent=tr(node.dataset.chatCopy);});
  $('main-nav').setAttribute('aria-label',tr('navLabel'));
  $('chat-page').querySelector('.side').setAttribute('aria-label',tr('routeHeading'));
  $('log').setAttribute('aria-label',tr('chatLog'));
  $('method-dialog').querySelector('.close-dialog').setAttribute('aria-label',tr('close'));
  $('chat-title').textContent=tr('chat');
  $('welcome').querySelector('h3').textContent=language==='ru'&&state.site?.welcomeTitle||tr('welcome');
  $('welcome').querySelector('p').textContent=tr('defaultHint');
  $('language').title=tr('lang');
  $('new').title=tr('reset');
  $('new').setAttribute('aria-label',tr('reset'));
  $('reset-title').textContent=tr('reset');
  $('reset-dialog').querySelector('p').textContent=tr('resetNote');
  $('reset-dialog').querySelector('.close-dialog').textContent=tr('close');
  $('confirm-new').textContent=tr('continue');
  $('language').setAttribute('aria-label',tr('lang'));
  $('language').options[0].textContent=(language==='ru'?'Авто':'Auto')+' · '+language.toUpperCase();
  document.querySelector('.brief-head h2').replaceChildren(el('i','deal-icon document'),' '+(language==='ru'?'Что уже знаем':tr('title')));
  $('brief-empty').textContent=tr('briefEmpty');
  $('send').title=tr('send');$('send').setAttribute('aria-label',tr('send'));
  $('message').setAttribute('aria-label',tr(state.stage==='results'?'follow':'type'));
  $('early').replaceChildren(tr('match')+' ',icon('arrow-right'));
  $('match-in-chat').replaceChildren(tr('showCompanies')+' ',icon('arrow-right'));
  $('match-ready-text').textContent=tr('matchReady');
  $('typing-label').textContent=tr('typing');
  $('copy-brief').replaceChildren(icon('copy'),' '+tr('copy'));
  $('edit-brief').replaceChildren(icon('pencil'),' '+tr('edit'));
  $('contact-hint').replaceChildren(icon('lock'),' '+tr('hint'));
  $('attach').title='PDF · DOCX · XLSX · TXT · WAV · MP3 · 6 MB · '+(language==='ru'?'аудио до 30 с':'audio ≤ 30 s');
  $('attach').setAttribute('aria-label',tr('attach'));
  const modeKey={script:state.revision?'fast':'cloudReady',yandex:'cloudModel',fallback:'fallback',local:'localMode'};
  $('mode').textContent=tr(modeKey[state.mode] || 'localMode');
  dictation.refresh();
}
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
function displayChoices() {
  const lang=chatLanguage();
  if(!state.messages.length) {
    const base=lang==='ru'?state.choices:['stock1','voice1','crm1'].map((key,i)=>({
      text:tr(key),label:tr(key),icon:['box-seam','telephone','chat-left-dots'][i],
    }));
    return [...base,...(state.starterExamples || []).map(option=>({...option,label:starterLabel(option.id,lang),text:tr(option.id+'Text')}))];
  }
  if(lang===state.language)return quickReplies(state);
  return state.choices.map(option=>{
    if(option.id) return {...option,label:tr(option.id),text:tr(option.id+'Text')};
    const col=languages.indexOf(state.language);
    const id=Object.keys(translations).find(k=>translations[k][col]===option.label);
    return id?{...option,label:tr(id),text:tr(id)}:option;
  });
}
function editBrief() {
  const form=$('edit-fields');
  $('edit-title').textContent=tr('edit');
  $('editor').querySelector('.close-dialog').setAttribute('aria-label',tr('close'));
  form.replaceChildren();
  const notes=state.specification?.progress?.editFields;
  for(const [field,title,value] of notes||Object.keys(state.labels).map(k=>[k,tr(k),state.brief[k]||''])) {
    const label=el('label','',title);
    const input=el(field==='problem'||field==='goal'||value.length>60?'textarea':'input');
    if (input.tagName==='TEXTAREA')input.rows=notes?Math.max(2,Math.min(6,Math.ceil(value.length/52))):4;
    input.name=field;input.value=value;input.maxLength=notes?900:1800;
    input.required=field==='problem';input.placeholder=notes?'':tr('unknown');
    label.append(input);form.append(label);
  }
  const submit=el('button','primary wide',tr('save'));
  submit.type='submit';form.append(submit);
  $('editor').showModal();
}
$('edit-fields').addEventListener('submit',async e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target));
  const notes=state.specification?.progress;
  const limit=notes?2300:1800;
  const size=notes?Object.values(data).join(' ').length:Object.entries(data).reduce((n,[k,v])=>n+tr(k).length+(v.trim()||tr('unknown')).length+4,tr('title').length+1);
  const input=e.target.elements.problem;
  input.setCustomValidity(!data.problem.trim()?tr('askproblem'):size>limit?size+' / '+limit:'');
  if(!input.reportValidity()){input.setCustomValidity('');return;}
  $('editor').close();
  await turn('edit','',data);
});
$('edit-brief').addEventListener('click',editBrief);
$('language').addEventListener('change',()=>{
  dictation.abort();
  if(state)render();
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(name, extra = '') {
  const node = el('i', 'bi bi-' + name + (extra ? ' ' + extra : ''));
  node.setAttribute('aria-hidden', 'true');
  return node;
}
function webUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    return host.includes('.') && /^[a-z\d.-]+$/i.test(host) && host.split('.').every(Boolean) &&
      !url.username && !url.password ? url : null;
  } catch { return null; }
}
function link(text, url, className = '') {
  if(state?.demoSales)return el('span',className,text);
  const parsed = webUrl(url);
  if (!parsed) return el('span', className, text);
  const node = el('a', className, text);
  node.href = parsed.href;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}
function companyMark(company) {
  const mark=el('span','company-mark mark-'+company.id);
  mark.setAttribute('aria-hidden','true');
  const initials = () => {
    mark.classList.add('monogram');
    const display=company.region?company.name.replace(/^(?:(?:ООО|[ПЗОН]?АО|Г[УК]П|МУП|СПК|СЗ|ЧОО|СК|СИК|УК)\s+)+/iu,'')
      .replace(/^[^\p{L}\d]+/u,''):company.name;
    const words=display.split(/[^\p{L}\d]+/u).filter(Boolean);
    const initials=company.region&&words.length>1?words[0][0]+words[1][0]:display.slice(0,2);
    mark.textContent=({m5:'ВА',m9:'ПКИ',m13:'ЭТ'})[company.id] || initials.toUpperCase();
  };
  if (!company.logoUrl) initials();
  else {
    const img=el('img');
    img.alt='';
    img.loading='lazy';
    img.addEventListener('error',initials,{once:true});
    img.src=company.logoUrl;
    mark.append(img);
  }
  return mark;
}
function companyLink(company, className, url = company.hasWebsite && webUrl(company.profileUrl)) {
  if (state?.demoSales) return el('div',className+' no-website');
  if (!url) return el('div',className+' no-website');
  const node=link('',url.href,className);
  node.title=translations.siteLink?tr('siteLink'):'Сайт компании · Откроется в новой вкладке';
  node.setAttribute('aria-label',company.name+' · '+node.title);
  return node;
}
function button(text, className, action) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function feedback(message = '', error = false) {
  const box = $('feedback');
  box.textContent = message;
  box.hidden = !message;
  box.classList.toggle('error', error);
}
async function request(path, data) {
  if(path==='/api/session'||path==='/api/new')path+=campaign;
  const response = await fetch(path, data === undefined ? {cache: 'no-store'} : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({chatId:state?.chatId,...data}),
  });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'Не удалось выполнить запрос.'), {status: response.status});
  return body;
}
function lock(value) {
  busy = value;
  const canChat = Boolean(state && !selected);
  $('send').disabled = value || !canChat || !$('message').value.trim();
  $('message').disabled = value || !canChat;
  $('attach').disabled = $('dictate').disabled = value || !canChat;
  $('language').disabled = $('edit-brief').disabled = value || !canChat;
  if (value || !canChat) dictation.abort();
  $('new').disabled = value || !state?.revision;
  $('account-trigger').disabled = $('history-shortcut').disabled = value || !state;
  $('early').disabled = $('match-in-chat').disabled = value;
  $('sign-brief').disabled = $('copy-brief').disabled = value;
  for (const control of document.querySelectorAll('#choices button,#results button,#results .impact-form input,#handoff button')) control.disabled = value;
}
async function run(work, waiting, typing = false) {
  if (busy) return;
  lock(true);
  feedback(typing ? '' : waiting);
  if (typing) {
    $('typing').hidden = false;
    $('log').scrollTop = $('log').scrollHeight;
  }
  try { await work(); feedback(); }
  catch (error) {
    if (error.status === 409 || error.status === 401) {
      try {
        const fresh=await request('/api/session');
        if(error.status===409&&state?.chatId!==fresh.chatId){
          const previous=state.chatId;
          feedback('В другой вкладке открыт другой чат. Текст остался здесь. ',true);
          $('feedback').append(button('Вернуться в этот чат','secondary',()=>run(async()=>{
            state=await request('/api/account/open',{chatId:fresh.chatId,id:previous});
            selected=null;render();
          },tr('working'))));
          $('feedback').scrollIntoView({block:'nearest'});
          return;
        }
        if(state?.chatId!==fresh.chatId)$('message').value='';
        state=fresh;selected=null;render();
      } catch {}
    }
    const text=error.message==='Failed to fetch' ? tr('connectionLost') : error.message;
    feedback(text, true);
  } finally {
    $('typing').hidden = true;
    lock(false);
  }
}
async function turn(action, text = '',brief) {
  const typing = ['say','consult','pilot'].includes(action);
  await run(async () => {
    const speech=Boolean(dictated && text===dictated);
    const language=$('language').value!=='auto' || action==='edit'?chatLanguage():speech?dictatedLang:'auto';
    const updated = await request('/api/turn', {action,text,...(['assessment','company','direction'].includes(action)?brief:{brief}),language,dialogue:'guided',channel:speech?'voice':'text',chatId:state.chatId,revision:state.revision,requestId:crypto.randomUUID()});
    const revised=action==='consult' && JSON.stringify(updated.brief)!==JSON.stringify(state.brief);
    dictated='';dictatedLang='';
    state = updated;
    selected = null;
    callRequested=false;
    if(!state.demoSales && action==='consult' && state.offerCall && state.matches.some(c=>c.id===state.offerCall)){
      selected=state.offerCall;
      callRequested=true;
    }
    if (action === 'say' || action === 'consult') $('message').value = '';
    render();
    if(selected)$('handoff').scrollIntoView({block:'start'});
    else if (state.stage==='results' && (state.preferredCompany||state.selectionPrompt)) $('choices-wrap').scrollIntoView({block:'nearest'});
    else if (state.stage==='results' && (!['consult','pilot'].includes(action) || revised) && (state.matches.length || state.market || state.assessment || state.directionSearch)) $('results').scrollIntoView({block: 'start'});
    else if (action==='consult' || action==='pilot' || state.stage==='results') $('log').scrollIntoView({block:'nearest'});
    else if (action === 'refine') requestAnimationFrame(() => $('message').focus({preventScroll: true}));
  }, tr('working'), typing);
}
function renderMessages() {
  window.DealDesk?.sizeInput?.($('message'));
  const initial = state.messages.length === 0;
  $('chat-interior').classList.toggle('first-turn',initial);
  if(initial)$('composer').after($('choices-wrap'));
  else $('match-ready').after($('choices-wrap'));
  $('welcome').hidden = !initial;
  const nodes = state.messages.map(m => {
    const p = el('p', 'bubble ' + m.role, m.text);
    p.setAttribute('aria-label', tr(m.role==='user'?'chatUser':'chatAssistant')+'. '+m.text);
    return p;
  });
  $('messages').replaceChildren(...nodes);
  const choices = $('choices');
  choices.classList.toggle('initial', initial);
  $('choices-label').textContent = initial ? tr('examples') : tr('answer');
  $('choices-wrap').hidden = !state.choices.length || state.stage !== 'intake';
  choices.replaceChildren(...displayChoices().map(option => {
    const node = button('', initial ? 'starter' : 'choice', () => turn('say', option.text));
    if (initial) node.append(icon(option.icon || 'chat', 'subject-icon'), icon('arrow-up-right', 'arrow'));
    node.append(el('span', '', option.label));
    return node;
  }));
  $('match-ready').hidden = !state.canMatch || state.stage!=='intake' || state.choices.some(c=>c.text==='Да, подберите исполнителя');
  if(state.stage==='intake'&&state.canMatch&&state.specification?.progress?.ready&&chatLanguage()==='ru'){
    const preview=button('Открыть бриф и ТЗ','choice',readDraft);
    preview.setAttribute('aria-haspopup','dialog');
    if(state.specification.progress.adaptive){
      choices.prepend(preview);
      if(state.specification.progress.provisional)choices.append(button(state.specification.progress.concise?'Детализировать с ИИ':'Пересобрать ТЗ','choice',()=>turn('say','Пересобрать ТЗ')));
      $('choices-wrap').hidden=false;
    }else choices.append(preview);
  }
  if (state.stage === 'results' && !selected && !(state.deal && !state.deal.closed)) {
    $('choices-label').textContent = tr('more');
    $('choices-wrap').hidden = false;
    const requested=state.matches.find(m=>m.id===state.preferredCompany);
    if(chatLanguage()==='ru' && (requested||state.selectionPrompt)){
      $('choices-label').textContent=requested?'Ваш выбор · '+requested.name:state.selectionPrompt==='code'?'Ожидаю код тестовой компании':'Уточните название компании';
      if(requested){
        const demo=state.demoSales&&!requested.partnerVersion&&!(state.elementDraft&&requested.id==='m11');
        choices.append(button(demo?'Проверить ТЗ · демо':'Проверить ТЗ','choice',()=>selectCompany(requested.id)));
      }
      choices.append(button('Вернуться к подбору','choice',()=>turn('consult','Вернуться к подбору')));
    }
    if (state.matches.length || state.market) {
      if(!state.demoSales && chatLanguage()==='ru' && state.offerCall==='choose'){
        for(const c of state.matches)choices.append(button(c.name,'choice',()=>selectCompany(c.id,true)));
      }else if(!state.demoSales && chatLanguage()==='ru' && state.matches.length===1 && !state.market?.priority){
        choices.append(button('Попросить перезвонить','choice',()=>selectCompany(state.matches[0].id,true)));
      }
      if(state.matches.length && !state.market?.priority)choices.append(button(tr('pilot'), 'choice', () => turn('pilot')));
      choices.append(button(tr('askVendor'), 'choice', () => turn('consult',tr('askVendor'))));
    }
    if(chatLanguage()==='ru'&&state.directionSearch&&!state.matches.length&&!state.market){
      choices.append(button('Уточнить услугу','choice',()=>{
        const box=document.querySelector('#results .service-search');
        if(!box)return;
        box.open=true;
        box.scrollIntoView({block:'start'});
        box.querySelector('input')?.focus({preventScroll:true});
      }));
    }
    if(chatLanguage()!=='ru') choices.append(button(tr('copy'), 'choice', copyBrief));
    $('choices-wrap').hidden=!choices.childElementCount;
  }
  requestAnimationFrame(() => { $('log').scrollTop = $('log').scrollHeight; });
}
// Reconcile the brief by heading. A server refresh with the same facts
// leaves the existing rows, reading position and text selection intact.
const paintDraft=(()=>{
  const list=$('brief-fields'),next=$('brief-next');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Map();
  let chat,scrollFrame;
  // Follow the growing content only within the independently scrolling pane.
  // Stop immediately if the reader takes over or the order changes.
  function followEnd(){
    let position=list.scrollTop;
    function tick(){
      if(reduced.matches||Math.abs(list.scrollTop-position)>2)return;
      list.scrollTop=list.scrollHeight;
      position=list.scrollTop;
      if(active.size)scrollFrame=requestAnimationFrame(tick);
    }
    scrollFrame=requestAnimationFrame(tick);
  }
  const stop=element=>active.get(element)?.cancel();
  reduced.addEventListener('change',()=>{
    if(reduced.matches)for(const animation of active.values())animation.cancel();
  });
  return (values,topic)=>{
    const same=chat===state.chatId;
    // The initial panel already has an entrance animation.
    const motion=same&&list.childElementCount&&!reduced.matches&&list.animate&&!document.hidden&&list.getClientRects().length;
    if(!same){
      cancelAnimationFrame(scrollFrame);
      for(const animation of active.values())animation.cancel();
      list.replaceChildren();
      list.scrollTop=0;
      chat=state.chatId;
    }
    const old=new Set(list.children);
    const rows=values.map(([label,value])=>{
      const row=[...old].find(node=>node.firstElementChild.textContent===label);
      old.delete(row);
      return {row:row||el('div'),label,value,fresh:!row,changed:!row||row.lastElementChild.textContent!==value};
    });
    const changes=rows.filter(item=>item.changed);
    const follow=motion&&changes.some(item=>item.fresh)&&list.scrollHeight-list.scrollTop-list.clientHeight<=3&&
      getComputedStyle(list).overflowY==='auto';
    if(next.textContent!==topic||next.hidden!==!topic)changes.push({row:next,fresh:next.hidden});
    for(const item of changes){
      item.height=motion&&!item.fresh?item.row.offsetHeight:0;
      stop(item.row);
    }
    if(next.textContent!==topic)next.textContent=topic;
    next.hidden=!topic;
    for(const row of old){stop(row);row.remove()}
    rows.forEach(({row,label,value,fresh,changed},index)=>{
      if(fresh)row.append(el('dt','',label),el('dd','',value));
      else if(changed)row.lastElementChild.textContent=value;
      if(row!==list.children[index])list.insertBefore(row,list.children[index]||null);
    });
    if(!motion)return;
    for(const item of changes)item.to=item.row.offsetHeight;
    if(follow&&list.scrollHeight>list.clientHeight){
      cancelAnimationFrame(scrollFrame);
      followEnd();
    }
    let order=0;
    for(const {row,height,to,fresh} of changes){
      if(!to)continue;
      const from={height:height+'px',opacity:fresh?0:.45,overflow:'hidden'};
      if(fresh)Object.assign(from,{marginTop:'0px',paddingTop:'0px',transform:'translateY(5px)'});
      const animation=row.animate([from,{height:to+'px',opacity:1,overflow:'hidden',transform:'none'}],
        {duration:fresh?340:265,delay:fresh?Math.min(order++*38,95):0,easing:'cubic-bezier(.2,.72,.24,1)',fill:'backwards'});
      active.set(row,animation);
      const cleanup=()=>{if(active.get(row)===animation)active.delete(row)};
      animation.onfinish=animation.oncancel=cleanup;
    }
  };
})();
function renderSidebar() {
  const inRequest = selected || (state.deal && !state.deal.closed);
  const step = inRequest ? 2 : state.stage === 'results' ? 1 : 0;
  const accepted = state.receipts.some(r => r.company === selected && r.status === 'accepted');
  [...$('steps').children].forEach((li, index) => {
    const done = index < step || (index === step && accepted);
    li.classList.toggle('done', done);
    const mark = li.querySelector('.step-no');
    if (done) mark.replaceChildren(icon('check-lg'));
    else mark.textContent = String(index + 1);
    if (index === step) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  const values = chatLanguage()==='ru'&&state.specification ? state.specification.rows :
    Object.keys(state.labels).filter(key => state.brief[key] && state.brief[key]!==tr('unknown') && state.brief[key]!=='Уточним с исполнителем')
      .map(key=>[tr(key),state.brief[key]]);
  const progress=chatLanguage()==='ru'&&state.specification?.progress;
  $('brief-count').hidden=chatLanguage()==='ru'&&!progress;
  $('brief-empty').hidden = values.length > 0;
  $('brief-count').textContent = progress?(progress.concise?'Краткое ТЗ':progress.provisional?'Предварительно':progress.ready?'Готово':'Черновик'):values.length + ' / ' + Object.keys(state.labels).length;
  paintDraft(values,progress&&!progress.ready&&progress.next?'Сейчас обсуждаем · '+progress.next.toLowerCase():'');
  $('brief-plan').hidden=!progress?.ready||!state.canMatch||!!state.deal&&!state.deal.closed;
  $('early').hidden = !state.canMatch || state.stage !== 'intake';
  $('sign-brief').hidden = !state.signing || !state.canMatch;
  $('nav-sign').hidden = document.querySelector('.sign-link').hidden = !state.signing;
  $('copy-brief').hidden = !state.canMatch;
  $('edit-brief').hidden = !state.canMatch&&!progress;
}
function readDraft(){
  const doc=state.specification;
  if(!doc?.progress?.ready||!state.canMatch||state.deal&&!state.deal.closed)return;
  const review=$('handoff').querySelector('textarea[name=brief]');
  const scope=$('brief-scope');
  scope.replaceChildren();
  if(doc.progress.provisional)scope.append(el('p','caution','Предварительный вариант по вашим словам. Проверьте условия и план приёмки. Можно вернуться в чат и дополнить задачу.'));
  // The text in the application takes precedence, including local edits that
  // the user has not submitted. Render all content as text, never as HTML.
  $('reader-edit').hidden=!!review;
  if(review||!doc.proposal?.length){
    scope.append(el('p','reader-plain',review?review.value:doc.text));
  }else{
    const facts=el('dl');
    for(const [label,value] of doc.rows){
      const row=el('div');
      row.append(el('dt','',label),el('dd','',value));
      facts.append(row);
    }
    scope.append(facts,el('h3','','Предлагаемый план работ и приёмки'));
    for(const block of doc.proposal){
      const match=block.match(/^(Что сделать|Что передать|Как проверить|Что согласовать до запуска)(?: — |\n)([\s\S]+)$/u);
      if(match)scope.append(el('h4','',match[1]));
      scope.append(el('p','',match?match[2]:block));
    }
  }
  $('brief-reader').showModal();
  scope.scrollTop=0;
}
$('brief-plan').addEventListener('click',readDraft);
$('reader-edit').addEventListener('click',()=>{
  $('brief-reader').close();
  editBrief();
});
function briefText() {
  if(state.deal&&!state.deal.closed)return state.deal.brief;
  const review=$('handoff').querySelector('textarea[name=brief]');
  if(review)return review.value;
  if(chatLanguage()==='ru'&&state.specification)return state.specification.copy;
  const task={...state.brief};
  if(state.trial)task.goal=[task.goal,decision.trialText(state)].filter(Boolean).join(' ');
  return [tr('title'), '',
    ...Object.entries(state.labels).map(([field]) => tr(field)+' — '+(task[field]||tr('unknown')).replace(/\s+/gu,' ')),
    ...(state.requested.length ? [tr('topics')+' — '+state.requested.join(', ')] : []),
  ].join('\n');
}
async function copyBrief() {
  const text=briefText();
  if(!text.trim())return feedback('Сначала опишите задачу и нужный результат.',true);
  try { await navigator.clipboard.writeText(text); feedback(tr('copied')); }
  catch { feedback('Браузер не разрешил копирование. Текст доступен в блоке «Ваш бриф».',true); }
}
function ratingText(rating) {
  const sample = rating.count === null ? '' : ' · ' + rating.count + ' ' + rating.unit;
  return rating.value.toLocaleString('ru-RU') + ' из 5 · ' + rating.publisher + sample;
}
function detailsFor(match) {
  const details = el('details');
  if (match.score===null) {
    details.append(el('summary','',tr('details')));
    for (const criterion of match.criteria) {
      const source=criterion.source;
      const row=el('p','',criterion.label);
      if (source?.url) row.append(' · ',link(tr('source'),source.url));
      if (source?.text) row.append(el('small','criterion-evidence',source.text));
      details.append(row);
    }
    details.append(el('p','',tr('cost')));
    return details;
  }
  if(chatLanguage()!=='ru'){
    details.append(el('summary','',tr('details')+' · '+match.earned+'/'+match.total));
    for (const c of match.criteria) {
      const row=el('p','',c.label+' — '+(c.met?'+'+c.weight:c.partial?'+2 / '+c.weight+' · '+tr('some'):tr('missing')));
      if(c.source?.url)row.append(' · ',link(tr('source'),c.source.url));
      details.append(row);
    }
    details.append(el('p','',tr('cost')));
    return details;
  }
  details.append(el('summary', '', 'Почему подходит · ' + match.earned + ' из ' + match.total + ' баллов'));
  const list = el('ul');
  for (const c of match.criteria) {
    const li = el('li', '', c.label + ' — ' + (c.met ? '+' + c.weight : c.partial ? '+2 из 5, '+c.partialLabel : 'нет подтверждения'));
    if (c.source?.offerUrl) li.append(' · ', link('продукт у поставщика',c.source.offerUrl));
    if (c.source?.url) {
      const label=c.source.companyHome ? 'сайт компании' : c.source.offerUrl ? 'функции почты' : 'основание';
      li.append(' · ',link(label,c.source.url));
    } else if (c.source) li.append(' · по данным каталога');
    if (c.source?.text) li.append(el('small','criterion-evidence',c.source.text));
    list.append(li);
  }
  details.append(list);
  if (match.proof) {
    const p = el('p', '', match.proof.type_label + '. ' + match.proof.project + '. ' + match.proof.summary + ' ');
    if (match.proof.source_url) p.append(link('Источник', match.proof.source_url));
    else p.append('По данным каталога АЦРКК.');
    details.append(p);
  }
  const r = el('p', 'rating');
  if (match.rating) {
    const text=ratingText(match.rating);
    r.append(match.rating.label + ' — ', match.rating.url ? link(text, match.rating.url) : text, '. ' + match.rating.scope);
  } else r.textContent = 'Средняя числовая оценка в каталоге отсутствует.';
  details.append(r, el('p', '', match.note), el('p', '', 'Стоимость и срок внедрения уточняются по брифу.'));
  return details;
}
function selectCompany(id,callback=false) {
  selected = id;
  callRequested=callback;
  feedback();
  renderSidebar();
  renderMessages();
  renderResults();
  lock(busy);
  const target = id ? $('handoff') : $('results');
  if(state.demoSales&&id)requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));
  target.scrollIntoView({block: 'nearest'});
  const heading = target.querySelector('h3');
  if (heading) { heading.tabIndex = -1; heading.focus({preventScroll: true}); }
}
function marketDirectoryLink() {
  // Pass only a known category. The brief and the contact details stay in the interview.
  const categories = {documentData:'docs', voice:'phone', crm:'crm', messages:'chat',
    knowledge:'knowledge', automation:'process', learning:'training', video:'vision'};
  const key = state.topicIds?.find(id => Object.hasOwn(categories, id));
  const category=state.market?.category || categories[key];
  const link = el('a', 'text-link', 'Сравнить ИИ-услуги компаний и ИП ↗');
  link.href = '/ai-market' + (category ? '#'+category : '');
  link.target = '_blank';
  link.rel = 'noopener';
  const row = el('p', 'directory-market');
  row.append(link, el('span', '', 'Отдельный каталог. Обращение напрямую, без передачи брифа.'));
  return row;
}
function marketResults(market) {
  const section=el('section','market-results');
  section.lang='ru';
  section.append(el('h4','','Исследование рынка · '+market.name),
    el('p','market-note','Связь напрямую с поставщиками. Бриф и контакты им не передаются.'),
    el('p','market-caveat',market.caveat));
  for(const item of market.cards){
    const card=el('div','result market-offer');
    const link=el('a','text-link',item.name+' ↗');
    link.href=item.source;
    link.target='_blank';
    link.rel='noopener noreferrer';
    link.setAttribute('aria-label',item.name+' — открыть источник в новой вкладке');
    const name=el('h4','');
    name.append(link);
    card.append(name,el('p','market-area',item.region),el('p','plain-summary',item.offer),
      el('p','verify-points',item.question));
    section.append(card);
  }
  return section;
}
function briefAnalysis(plan){
  const section=el('section','task-analysis');
  const title=el('h4','');title.append(icon('stars'),' Разбор задачи');
  section.append(title);
  for(const [label,text] of [['Задача',plan.situation],['Цель',plan.goal],['С чего начать',plan.action],['Роль ИИ',plan.automation],['Как проверить',plan.check]]){
    if(!text)continue;
    const row=el('p','');
    row.append(el('b','',label+' · '),text);
    section.append(row);
  }
  return section;
}
function serviceOffer(item,regional=false){
  const section=el('section','service-offer');
  if(item.title){
    const registry=item.serviceId?.startsWith('okved-');
    section.append(el('h5','',registry?item.kind:item.kind+' · '+item.title));
    section.append(el('p','',registry?item.title:item.fact));
  }
  if(item.step){
    const next=el('p','service-next');next.append(el('b','',regional||item.serviceId?.startsWith('okved-')?'Спросите у компании · ':'На вашем примере · '),item.step);
    section.append(next);
  }
  const cost=el('div','service-price');
  const rates=group=>{
    for(const entry of group.items){
      const row=el('div','rate-line');
      row.append(el('span','',entry.label),el('b','',entry.value));cost.append(row);
    }
  };
  if(item.rate){
    cost.append(el('h5','',(item.indexed?'По данным индекса · ':'Цены на сайте · ')+item.rate.checked.split('-').reverse().join('.')));
    rates(item.rate);
  }else cost.append(el('h5','','Цена по запросу'));
  cost.append(el('p','',item.scope));
  const reference=(href,label)=>{
    const url=webUrl(href);
    if(!url||url.protocol!=='https:')return;
    const source=el('a','service-source',label+url.hostname);
    source.href=url.href;source.target='_blank';source.rel='noopener noreferrer';
    source.append(' ',icon('arrow-up-right'));cost.append(source);
  };
  reference(item.source,item.indexed?'Страница компании · ':regional&&item.kind==='На сайте компании'?'Сайт компании · ':'Источник · ');
  if(item.rate?.work){
    rates(item.rate.work);
    cost.append(el('p','',item.rate.work.note));
    reference(item.rate.work.source,'Условия работы · ');
  }
  section.append(cost);
  return section;
}
let directionIndex;
const searchWords=s=>s.toLowerCase().replaceAll('ё','е').replace(/[^a-zа-я0-9]+/gu,' ').trim();
function serviceSearch(expanded){
  const {current,suggested}=state.directionSearch;
  const box=el('details','service-search');
  box.append(el('summary','',current?'Выбрано направление · '+current.title:'Уточнить услугу для подбора'));
  if(current)box.append(button('Вернуться к автоматическому подбору','text-link',()=>turn('direction','',{directionId:'auto'})));
  const body=el('div','service-filter');
  const sector=el('select'),input=el('input');
  sector.setAttribute('aria-label','Отрасль для подбора');
  sector.append(new Option('Все отрасли',''));
  input.type='search';
  input.placeholder='Услуга или код ОКВЭД';
  input.maxLength=120;
  input.setAttribute('aria-label',input.placeholder);
  const fields=el('div','service-fields'),list=el('div','service-options');
  fields.append(input,sector);
  const info=el('p','');
  info.setAttribute('aria-live','polite');
  body.append(el('p','','Выберите услугу, чтобы найти компанию. Текст ТЗ останется прежним.'),fields,info,list);
  box.append(body);
  const show=(limit=6)=>{
    if(!directionIndex)return;
    const words=searchWords(input.value).split(' ').filter(Boolean);
    const filtering=words.length||sector.value;
    const items=filtering?directionIndex.filter(d=>(!sector.value||sector.value===d.sector)&&
      words.every(w=>d.text.includes(w)||w.length>5&&d.text.includes(w.slice(0,-2)))):
      suggested.map(id=>directionIndex.find(x=>x.id===id)).filter(Boolean);
    list.replaceChildren();
    info.textContent=filtering?(items.length?'Найдено направлений · '+items.length:'Попробуйте другое слово или измените отрасль.'):
      items.length?'Похожие услуги в каталоге':'Начните вводить название или выберите отрасль.';
    for(const entry of items.slice(0,limit)){
      const option=button(entry.title,'service-option',()=>turn('direction','',{directionId:entry.id}));
      option.append(el('small','',entry.code?'По ОКВЭД '+entry.code:entry.sector));
      list.append(option);
    }
    if(items.length>limit)list.append(button('Ещё направления','secondary',()=>show(limit+6)));
  };
  let loaded=false;
  async function load(){
    if(!box.open||loaded)return;
    loaded=true;
    info.textContent='Загружаю направления…';
    try{
      if(!directionIndex){
        const {directions}=await request('/api/catalog?view=directions');
        directionIndex=directions.map(d=>({...d,text:searchWords(d.title+' '+(d.code||''))}));
      }
      for(const name of [...new Set(directionIndex.map(d=>d.sector))].sort((a,b)=>a.localeCompare(b,'ru')))
        sector.append(new Option(name,name));
      show();
    }catch{
      loaded=false;
      info.textContent='Не удалось загрузить список. ';
      info.append(button('Повторить','text-link',load));
    }
  }
  sector.onchange=input.oninput=()=>show();
  box.addEventListener('toggle',load);
  if(expanded){box.open=true;load();}
  return box;
}
function renderResults() {
  if(state.demoSales && state.deal && !state.deal.closed){$('results').replaceChildren();$('handoff').replaceChildren();return;}
  const results = $('results');
  results.replaceChildren();
  $('handoff').replaceChildren();
  $('composer').hidden = Boolean(selected);
  $('message').placeholder = tr(state.stage==='results'?'follow':'type');
  if (state.stage !== 'results') return;
  if(state.testPartner){renderHandoff(state.testPartner);return;}
  const language=chatLanguage();
  const matches=language===state.language ? state.matches : state.matches.map(match=>localizeMatch(match,language,tr));
  const chosen = matches.find(m => m.id === selected);
  if (chosen) { renderHandoff(chosen); return; }
  if(state.selectionPrompt)return;
  const market=language==='ru' && (state.market||state.alternatives&&{
    name:'для сравнения',cards:state.alternatives,
    caveat:'Внешние предложения из справочника. Проверьте доступность, интеграции и цену у каждого поставщика.'
  });
  const head = el('div', 'results-head');
  const custom=language==='ru'&&state.specification?.progress?.custom;
  const heading=language!=='ru'?tr('ready'):state.preferredCompany?'Выбранная компания':!matches.length&&!market?
    (state.directionSearch?'Выберите направление':custom?'ТЗ для самостоятельного поиска':'Уточним задачу'):tr('ready');
  head.append(el('h3', '', heading), button(tr('refine'), 'secondary', () => turn('refine')));
  results.append(head);
  if(state.analysis&&language==='ru'&&matches.length)results.append(briefAnalysis(state.analysis));
  if(custom&&state.analysis?.check&&!matches.length&&!state.directionSearch){
    const acceptance=el('section','decision');
    acceptance.append(el('h4','','Как проверить результат'),el('p','',state.analysis.check));
    if(state.canMatch)acceptance.append(button('Открыть бриф и ТЗ','secondary',readDraft));
    results.append(acceptance);
  }
  if(state.assessment&&language==='ru'&&!custom){
    results.append(decision.panel(state,values=>turn('assessment','',values),el,button));
    if(matches.length&&market)results.append(el('p','compare-count','В каталоге — '+matches.length+'. Внешних вариантов для сравнения — '+market.cards.length+'. Заявку здесь можно оформить только для участника каталога.'));
  }
  if (market?.priority)results.append(marketResults(market));
  if (market && matches.length) results.append(el('h4','member-heading',market.priority?'Компании · смежные услуги':'Компании из каталога'));
  if (!matches.length && !market) {
    const empty = el('div', 'empty-results');
    if(language==='ru'&&state.directionSearch)empty.append(serviceSearch(true));
    else empty.append(el('p', '', language!=='ru'?tr('nomatch'):state.excludedCount?'Других подтверждённых совпадений пока нет. Напишите название компании в чате или уточните задачу.':'Пока нет подтверждённого совпадения. Сохраните бриф для запроса подрядчикам или уточните задачу.'));
    if(state.canMatch&&language==='ru')empty.append(button('Скопировать ТЗ','secondary',copyBrief),' ');
    const browse = el('a', 'text-link', tr('browse')+' →'); browse.href = '#catalog';
    empty.append(browse); results.append(empty);
    if (language === 'ru'&&!matches.some(m=>m.matchService)) results.append(marketDirectoryLink());
    return;
  }
  for (const [i, match] of matches.entries()) {
    const card = el('article', i === 0 && !market?.priority ? 'result first' : 'result');
    const top = el('div', 'result-head');
    const fit = el('div','fit fit-'+match.fitLevel);
    fit.append(el('span','fit-label',Number.isFinite(match.score)?(language==='ru'?'Баллы по каталогу':tr('matchScore')):(match.fitLabel||tr('some'))));
    if (Number.isFinite(match.score)) {
      const score = el('strong', 'score', language==='ru'?match.earned+' из '+match.total:match.score+'%');
      score.setAttribute('aria-label', tr('matchScore') + ' ' + score.textContent);
      fit.append(score);
    }
    const site=companyLink(match,'match-link');
    const name=el('h4','',match.name);
    if (site.tagName==='A') name.append(' ',icon('arrow-up-right'));
    else if(!state.demoSales)name.append(el('small','',tr('missing')));
    site.append(companyMark(match),name);
    top.append(site,fit);
    const offer=language==='ru'&&match.solution;
    card.append(top);
    if(match.region)card.append(profileNote(match.region));
    if(match.matchService&&offer?.title&&match.matchMethod==='competence'){
      card.append(el('p','plain-summary',match.plainSummary.replace(offer.fact,'').trim()));
    }else if(!offer?.title||match.fitLevel==='partial'&&!match.matchService)card.append(el('p','plain-summary',match.plainSummary || match.summary || match.task));
    const regional=match.region&&match.region.origin!=='association';
    if(offer)card.append(serviceOffer(offer,regional));
    const directions = match.whyList || match.criteria.filter(c=>c.id && (c.met || c.partial)).map(c=>c.label);
    if (directions.length&&!offer?.title) {
      const list=el('ul','match-directions');
      list.append(...directions.map(text=>el('li','',text)));
      card.append(list);
    }
    const points=match.verifyPoints?.filter(point=>point!==offer?.step);
    if (points?.length) {
      const call=el(offer?'details':'div','verify-points');
      const list=el('ul');
      list.append(...points.map(text=>el('li','',text)));
      call.append(el(offer?'summary':'h5','',tr('callTitle')),list);
      card.append(call);
    }
    if(language==='ru'&&(!regional||match.proofs?.length))decision.evidence(card,match,el);
    if(match.partnerVersion||state.elementDraft&&match.id==='m11')card.append(el('p','partner-ready','Менеджер компании отвечает в этом чате'));
    if(match.matchMethod!=='requested'&&!match.matchService)card.append(detailsFor(match));
    if((state.preferredCompany||regional)&&state.demoSales&&!match.partnerVersion&&!(state.elementDraft&&match.id==='m11'))
      card.append(el('p','dk-meta','Деморежим. Заявка поступит менеджеру «Связки». Компания не получит ваше ТЗ.'));
    const actions = el('div', 'actions');
    const receipt = state.receipts.find(r => r.company === match.id);
    const demoOnly=state.preferredCompany&&state.demoSales&&!match.partnerVersion&&!(state.elementDraft&&match.id==='m11');
    const choose = button(regional&&state.demoSales&&!match.partnerVersion?'Проверить ТЗ в деморежиме':demoOnly&&!state.aiManager?'Проверить ТЗ в деморежиме':state.demoSales?'Проверить и отправить ТЗ':receipt ? tr('status') : tr('choose'), i === 0 ? 'primary' : 'secondary', () => selectCompany(match.id));
    choose.append(icon('arrow-right'));
    actions.append(choose);
    if(!state.demoSales && language==='ru' && !receipt)actions.append(button('Попросить перезвонить','secondary',()=>selectCompany(match.id,true)));
    card.append(actions); results.append(card);
  }
  if (market && !market.priority)results.append(marketResults(market));
  if(language==='ru'&&state.directionSearch)results.append(serviceSearch(false));
  if (language === 'ru'&&!matches.some(m=>m.matchService)) results.append(marketDirectoryLink());
}
function contactField(label, name, type, placeholder, full = false) {
  const wrapper = el('label', full ? 'span-all' : '', label);
  const input = el('input');
  Object.assign(input, {name, type, required: true, placeholder, autocomplete: name === 'phone' ? 'tel' : name});
  input.maxLength = name === 'name' ? 150 : name === 'email' ? 254 : 24;
  wrapper.append(input);
  return wrapper;
}
function renderHandoff(match) {
  if(state.demoSales)return DealDesk.preview(match);
  const box = el('section', 'handoff');
  box.append(button('← '+tr('back'), 'back', () => selectCompany(null)));
  const receipt = state.receipts.find(r => r.company === match.id);
  if (receipt) {
    box.append(el('h3', '', tr('lead')+' '+receipt.id), el('p', '',match.name),
      el('p', '', tr(Object.hasOwn(translations,receipt.status)?receipt.status:'verify')));
    if (state.inbox && !state.mailReady) box.append(el('p', '',tr('forward')));
    if (receipt.status !== 'accepted') box.append(button(tr('refresh'), 'secondary', () => run(async () => {
      state = await request('/api/session'); render();
    }, 'Проверяю статус…')));
    $('handoff').append(box); return;
  }
  box.append(el('h3', '', (callRequested?'Обратный звонок':tr('lead'))+' · '+match.name));
  if(callRequested)box.append(el('p','call-question','Как к вам обращаться и по какому номеру удобно перезвонить? Имя и телефон останутся вне переписки с ИИ.'));
  const to = match.email ? 'Получатель письма — ' + match.email + '.' : 'В каталоге пока нет рабочей почты этой компании.';
  if (state.inbox && (!state.mailReady || !match.email)) {
    box.append(el('p', '', tr('forward')));
  } else if (chatLanguage()!=='ru') {
    box.append(el('p','',match.email||tr('missing')));
    if(!state.mailReady||!match.email)box.append(el('p','',tr('queueLead')));
  } else {
    box.append(el('p', '', to + ' К письму приложим детали из вашего брифа.'));
    if (!state.mailReady || !match.email) box.append(el('p', '', 'Заявку можно поставить в очередь. Передадим её, когда будут доступны почта сервиса и адрес исполнителя.'));
  }
  const form = el('form', 'contact-form');
  if(callRequested)form.append(contactField('Ваше имя','name','text','Как к вам обращаться'),
    contactField('Телефон для связи','phone','tel','+7 (999) 000-00-00'));
  else form.append(contactField(tr('person'), 'name', 'text', tr('person'), true),
    contactField(tr('email'), 'email', 'email', 'name@company.ru'),
    contactField(tr('telephone'), 'phone', 'tel', '+7 (999) 000-00-00'));
  for (const key of ['name','email','phone']) if(form.elements[key])form.elements[key].value=state.account[key] || '';
  if (state.account.guest && !callRequested) {
    const create=button(tr('register'), 'history-shortcut span-all', () => cabinet.open('register', form));
    create.prepend(icon('person-plus'));
    form.append(create);
  }
  const consent = el('label', 'consent span-all');
  const check = el('input'); Object.assign(check, {type: 'checkbox', name: 'consent', required: true});
  if(state.specification){
    const review=el('label','dk-field span-all','Проверьте ТЗ перед отправкой');
    const area=el('textarea');
    Object.assign(area,{name:'brief',required:true,rows:12,maxLength:3000,value:state.specification.text});
    area.oninput=()=>{check.checked=false};
    review.append(area);form.classList.add('dk-review','dk-fields');form.append(review);
  }
  const agreement=callRequested?'Разрешаю передать описание задачи, имя и телефон для обратного звонка':tr('share');
  consent.append(check,el('span','',agreement+' — '+[state.inbox?tr('coordinator'):'',match.name].filter(Boolean).join(', ')+'.'));
  const submit = el('button','primary',callRequested?'Попросить перезвонить':tr(state.mailReady&&match.email?'direct':state.inbox?'leave':'queueLead'));
  submit.type = 'submit'; submit.append(icon('arrow-up-right'));
  const action = el('div', 'actions span-all'); action.append(submit); form.append(consent, action);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    run(async () => {
      state = await request('/api/leads', {companyId: match.id, revision: state.revision,specification:data.get('brief')??undefined,
        contactMethod:callRequested?'phone':'email',name: data.get('name'), email: data.get('email'), phone: data.get('phone'), consent: check.checked});
      render();
    }, 'Сохраняю заявку…');
  });
  box.append(form); $('handoff').append(box);
}

// Refresh delivery statuses on demand. Store only opaque event IDs in this tab.
function renderNotifications(current) {
  const demoLabel={demo_queued:'Готовим письмо менеджеру',demo_sending:'Отправляем письмо менеджеру',demo_accepted:'Письмо отправлено. Ждём ответа менеджера.',demo_verify:'Проверьте доставку письма',demo_rejected:'Не удалось отправить письмо',demo_skipped:'Отправка отменена'};
  const events=(current.notifications||[]).map(row=>({
    id:row.id+'-'+row.status+'-'+(row.stage||''),
    title:row.name+' · '+row.id,
    text:row.detail||demoLabel[row.status]||(row.status==='queued' && current.inbox && !current.mailReady
      ? 'Заявка сохранена для передачи координатором.' : tr(row.status))
  }));
  if (current.stage==='results' && (current.matches.length || current.market)) {
    events.unshift({id:'result-'+current.chatId+'-'+current.resultRevision,
      title:'Подбор завершён',text:'Результаты доступны в текущем чате.'});
  }
  const panel=$('notifications'), badge=$('notice-count');
  let unseen=0;
  const rows=events.map(item=>{
    const row=el('div','notice-item');
    row.append(el('strong','',item.title),el('p','',item.text));
    try {
      const key='svyazka-seen-'+item.id;
      if (panel.open) sessionStorage.setItem(key,'1');
      else if (!sessionStorage.getItem(key)) unseen++;
    } catch {}
    return row;
  });
  $('notices').replaceChildren(...(rows.length?rows:[el('p','','Уведомлений пока нет.')]));
  badge.hidden=!unseen;
  badge.textContent=unseen||'';
  $('notice-open').disabled=false;
}
$('notice-open').addEventListener('click',async()=>{
  if (!state) return;
  const panel=$('notifications');
  panel.showModal();
  renderNotifications(state);
  try {
    const current=await request('/api/session');
    if (!panel.open || current.chatId!==state.chatId || current.revision!==state.revision) return;
    state.notifications=current.notifications;
    renderNotifications(state);
  } catch {
    if(panel.open) $('notices').append(el('p','','Не удалось обновить статусы. Попробуйте позже.'));
  }
});

function render() {
  if(state.demoSales && state.deal && !state.deal.closed)selected=null;
  else if(state.testPartner)selected=state.testPartner.id;
  if (state.site) {
    const site = state.site;
    $('brand-title').textContent = site.brandTitle;
    $('footer-title').textContent = [site.brandTitle, site.associationContact].filter(Boolean).join(' · ');
    $('welcome').querySelector('h3').textContent = site.welcomeTitle;
    document.title = site.brandSub + ' · ' + site.brandTitle;
  }
  $('mode').classList.toggle('live', state.mode === 'yandex' || state.mode === 'script');
  updateLanguage(); renderMessages(); renderSidebar(); renderResults(); cabinet.refresh(); renderNotifications(state); lock(busy); DealDesk.client();
}
let searchVersion=0,searchTimer;
function companyLocation(row){
  const words=[row.approximate?row.city+' (по ОКТМО)':row.city||'Краснодарский край'];
  if(row.inn)words.push('ИНН '+row.inn);
  return words.join(' · ');
}
function profileNote(row){
  const details=el('details','company-origin');
  details.append(el('summary','',companyLocation(row)));
  if(row.approximate)details.append(el('p','','Населённый пункт указан ориентировочно по муниципальному коду. Уточните адрес и зону обслуживания.'));
  if(row.code)details.append(el('p','','ОКВЭД '+row.code+' · '+row.activity));
  details.append(el('p','',row.scale));
  const links=el('div','evidence-links');
  for(const [url,label] of [[row.registryUrl,'Проверить в ФНС'],[row.localSource,'Работа в регионе'],[row.scaleSource,'Масштаб компании']]){
    if(url&&webUrl(url)?.protocol==='https:')links.append(link(label,url,'text-link'));
  }
  details.append(links);
  return details;
}
async function loadDirectory(append=false){
  clearTimeout(searchTimer);
  const version=++searchVersion;
  const offset=append?directory?.companies.length||0:0;
  const params=new URLSearchParams({q:$('catalog-search').value,sector:$('catalog-sector').value,
    scope:$('catalog-scope').value,limit:'30',offset:String(offset)});
  $('catalog-next').disabled=true;
  $('catalog-list').setAttribute('aria-busy','true');
  try{
    const page=await request('/api/catalog?'+params);
    if(version!==searchVersion)return;
    const select=$('catalog-sector');
    if(select.options.length===1)for(const sector of page.sectors)select.add(new Option(sector,sector));
    directory={...page,companies:append?[...directory.companies,...page.companies]:page.companies};
    renderDirectory(page.companies,append);
  }catch{
    if(version!==searchVersion)return;
    $('catalog-count').textContent='Не удалось загрузить каталог. Повторите поиск.';
    if(!append){$('catalog-list').replaceChildren();$('catalog-next').hidden=true;}
  }finally{
    if(version===searchVersion){
      $('catalog-list').removeAttribute('aria-busy');
      $('catalog-next').disabled=false;
    }
  }
}
function renderDirectory(companies,append){
  const {info,total}=directory;
  const loaded=directory.companies.length;
  $('catalog-count').textContent='Показано '+loaded+' из '+total+' · Всего в каталоге '+info.companyCount;
  $('catalog-stamp').textContent='Региональные данные на '+info.regionalAsOf.split('-').reverse().join('.')+
    '. В каталоге '+info.memberCount+' участников ассоциации. Остальные компании добавлены по открытым источникам.';
  const list=$('catalog-list');
  if(!append)list.replaceChildren();
  $('catalog-next').hidden=loaded>=total;
  $('catalog-next').textContent='Показать ещё '+Math.min(30,total-loaded);
  list.append(...companies.map(c=>{
    const url=!state?.demoSales && c.hasWebsite && webUrl(c.profileUrl);
    const card=c.region?el('article','catalog-card'):companyLink(c,'catalog-card',url);
    const header=el('div','logo-row');
    header.append(companyMark(c));
    if (url) header.append(icon('arrow-up-right','external-arrow'));
    const address=c.region?.origin==='office'?(c.region.presence||'Работает в крае'):c.region?.origin==='registry'?'Региональная компания':'Участник АЦРКК';
    const domain=el('span','company-domain',address);
    domain.prepend(icon('info-circle'));
    card.append(header,el('span','group-label',c.group),el('h3','',c.name),el('p','',c.task),domain);
    if(c.region){
      card.append(profileNote(c.region));
      if(url)card.append(link('Сайт компании',url.href,'text-link'));
    }
    if(c.services?.length){
      const details=el('details','catalog-services');
      const label=c.services.some(item=>item.rate)?'Услуги и цены':c.services[0]?.serviceId?.startsWith('okved-')?'Что уточнить':'Услуги и источники';
      details.append(el('summary','',label+' · '+c.services.length));
      details.ontoggle=()=>{
        if(details.open&&details.childElementCount===1)details.append(...c.services.map(item=>serviceOffer(item,!!c.region&&c.region.origin!=='association')));
      };
      card.append(details);
    }else if(c.services)card.append(el('p','dk-meta','Есть только профиль участника. Услуги и цены нужно подтвердить.'));
    if(c.proofs?.length)decision.evidence(card,c,el);
    if(state?.aiManager){
      const ask=button('Обсудить задачу','secondary',async()=>{
        if(busy)return;
        if(state.deal&&!state.deal.closed||state.elementDraft||state.privateTest){
          if(!confirm('Создать новый заказ для «'+c.name+'»? Текущий останется в истории.'))return;
          const previous=state.chatId;
          await run(async()=>{state=await request('/api/new',{});selected=null;$('message').value='';render()},'Открываем новый заказ…');
          if(state.chatId===previous)return;
        }
        location.hash='chat';
        if(selected)selectCompany(null);
        await turn('company','',{companyId:c.id});
        if(state.stage==='intake'){
          $('message').focus({preventScroll:true});
          $('message').scrollIntoView({block:'center'});
        }
      });
      card.append(ask);
    }
    return card;
  }));
  if (!companies.length) $('catalog-list').append(el('p', '', 'Попробуйте другое название или вид услуги.'));
}
async function navigate() {
  const catalog = location.hash === '#catalog';
  if (catalog) dictation.abort();
  $('chat-page').hidden = catalog; $('catalog-page').hidden = !catalog;
  $('nav-chat').removeAttribute('aria-current'); $('nav-catalog').removeAttribute('aria-current');
  $(catalog ? 'nav-catalog' : 'nav-chat').setAttribute('aria-current', 'page');
  renderHero();
  if (catalog) {
    await loadDirectory();
  }
}
function insertDraft(text,voiceLang) {
  const field = $('message');
  const full = [field.value.trim(), text.trim()].filter(Boolean).join('\n');
  field.value = full.slice(0, field.maxLength);
  field.dispatchEvent(new Event('input'));
  if(voiceLang){dictated=field.value.trim();dictatedLang=voiceLang;}
  field.focus();
  feedback((full.length > field.maxLength ? 'Вставлены первые 1800 символов. ' : '') +
    tr('review'));
}
$('attach').addEventListener('click', () => $('source-file').click());
// The manager's chat has its own attachment tray. The assistant only reads
// one file locally and puts the result in the editable draft.
function setupAssistantFiles(readFile){
  const input=$('source-file'),page=$('chat-page'),composer=$('composer');
  const shell=composer.querySelector('.input-shell');
  const labels={
    ru:['Отпустите файл, чтобы добавить в черновик','Добавляйте по одному файлу.','Выберите непустой файл до 6 МБ.'],
    en:['Drop a file to add it to your draft','Add one file at a time.','Choose a non-empty file up to 6 MB.'],
    de:['Datei zum Entwurf hinzufügen','Bitte nur eine Datei ablegen.','Wählen Sie eine nicht leere Datei bis 6 MB.'],
    fr:['Déposez un fichier pour l’ajouter au brouillon','Ajoutez un fichier à la fois.','Choisissez un fichier non vide de 6 Mo maximum.'],
    es:['Suelte el archivo para añadirlo al borrador','Añada un archivo a la vez.','Elija un archivo no vacío de hasta 6 MB.']
  };
  const copy=()=>labels[chatLanguage()]||labels.ru;
  const ready=()=>!page.hidden&&!composer.hidden&&!$('attach').disabled&&!document.querySelector('dialog[open]');
  function add(files){
    if(!ready()||!files.length)return;
    if(files.length!==1)return feedback(copy()[1],true);
    const file=files[0];
    if(!file.size||file.size>6*1024*1024)return feedback(copy()[2],true);
    readFile(file);
  }
  input.addEventListener('change',()=>{
    const files=[...input.files];
    input.value='';
    add(files);
  });
  let idle;
  function clear(){
    clearTimeout(idle);
    shell.removeAttribute('data-file-drop');
  }
  function drag(event){
    const transfer=event.dataTransfer;
    if(!transfer?.types.includes('Files')||event.defaultPrevented)return;
    // Prevent the browser from replacing the chat tab with a local document,
    // including while a request is pending or a dialog is open.
    event.preventDefault();
    const allowed=ready()&&!page.querySelector('.conversation .dk-picker');
    if(event.type==='drop'){
      clear();
      if(allowed)add(transfer.files);
      return;
    }
    transfer.dropEffect=allowed?'copy':'none';
    if(!allowed)return clear();
    if(!shell.hasAttribute('data-file-drop'))shell.dataset.fileDrop=copy()[0];
    // An OS drag cancelled outside the tab may stop without dragleave/dragend.
    clearTimeout(idle);
    idle=setTimeout(clear,1200);
  }
  for(const name of ['dragenter','dragover','drop'])document.addEventListener(name,drag);
  document.addEventListener('dragleave',event=>{if(!event.relatedTarget)clear()});
  document.addEventListener('dragend',clear);
  window.addEventListener('blur',clear);
  window.addEventListener('pagehide',clear);
}
setupAssistantFiles(async file => {
  if(/\.(?:mp3|wav|webm|m4a|ogg)$/i.test(file.name)){dictation.file(file);return;}
  lock(true);
  feedback('Извлекаю текст на вашем устройстве…');
  try {
    const {readDocument} = await import('/documents.js');
    const draft = await readDocument(file);
    if (!draft) throw Error();
    lock(false);
    insertDraft(draft);
  } catch {
    feedback('Не удалось прочитать файл. Используйте PDF с текстом, DOCX, XLSX, CSV или TXT до 6 МБ.', true);
  } finally { lock(false); }
});
const dictation=setupDictation({field:$('message'),mic:$('dictate'),options:$('speech-options'),offline:$('offline-mic'),
  lang:chatLanguage,t:tr,feedback,insert:insertDraft,available:()=>Boolean(state?.speechReady)});
for(const id of ['account-trigger','history-shortcut','new','edit-brief','how']) {
  $(id).addEventListener('click',dictation.abort);
}
$('composer').addEventListener('submit', event => {
  if(DealDesk.live()){event.preventDefault();return;}
  event.preventDefault();
  if ($('message').value.trim()) turn(state.stage === 'results' ? 'consult' : 'say', $('message').value.trim());
});
$('message').addEventListener('input', () => { $('send').disabled = busy || !$('message').value.trim(); });
$('message').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !matchMedia('(pointer: coarse)').matches) {
    event.preventDefault(); $('composer').requestSubmit();
  }
});
$('early').addEventListener('click', () => turn('match'));
$('match-in-chat').addEventListener('click', () => turn('match'));
$('copy-brief').addEventListener('click',copyBrief);
$('sign-brief').addEventListener('click',()=>{
  if (!('BroadcastChannel' in window) || !window.isSecureContext)
    return feedback('Для передачи брифа откройте сайт в современном браузере по HTTPS.',true);
  // One snapshot, same origin only. No chat identifiers or contents in the URL or storage.
  const id=crypto.randomUUID(), text=briefText();
  const channel=new BroadcastChannel('sign-brief-'+id);
  const timeout=setTimeout(()=>{
    channel.close();
    feedback('Вкладка подписи не ответила. Разрешите открытие новой вкладки и повторите попытку.',true);
  },30000);
  channel.onmessage=event=>{
    if (event.data!=='ready') return;
    channel.postMessage(text);
    clearTimeout(timeout);
    channel.close();
  };
  window.open('/sign#brief='+id,'_blank','noopener,noreferrer');
});
$('how').addEventListener('click', () => $('method-dialog').showModal());
$('new').addEventListener('click', () => $('reset-dialog').showModal());
document.querySelectorAll('.close-dialog').forEach(node => node.addEventListener('click', () => node.closest('dialog').close()));
for (const id of ['method-dialog','editor','reset-dialog']) {
  const dialog=$(id);
  dialog.addEventListener('click',event=>{
    const {clientX:x,clientY:y}=event;
    if (event.target!==dialog || (x===0 && y===0)) return;
    const {left,right,top,bottom}=dialog.getBoundingClientRect();
    if (x<left || x>right || y<top || y>bottom) dialog.close();
  });
}
$('confirm-new').addEventListener('click', () => {
  $('reset-dialog').close();
  run(async () => { state = await request('/api/new', {}); selected = null; $('message').value = ''; render();
    $('chat-page').querySelector('.conversation').scrollIntoView({block:'nearest'});
    requestAnimationFrame(()=>$('message').focus({preventScroll:true}));
  });
});
$('catalog-search').addEventListener('input',()=>{
  clearTimeout(searchTimer);
  searchVersion++;
  $('catalog-next').disabled=true;
  searchTimer=setTimeout(()=>loadDirectory(),170);
});
for(const id of ['catalog-sector','catalog-scope'])$(id).addEventListener('change',()=>loadDirectory());
$('catalog-next').addEventListener('click',()=>loadDirectory(true));
$('catalog-clear').addEventListener('click',()=>{
  for(const id of ['catalog-search','catalog-sector','catalog-scope'])$(id).value='';
  loadDirectory();
  $('catalog-search').focus();
});
window.addEventListener('hashchange', navigate);
const cabinet = setupAccount();
async function start() {
  try {
    const [session,strings,matchCopy,tools]=await Promise.all([
      request('/api/session'),request('/messages.json?v=44'),import('/match-copy.js?v=14'),import('/decision.js?v=brief3'),
    ]);
    decision=tools;
    state=session;
    translations=strings;
    localizeMatch=matchCopy.localizeMatch;
    selected = (state.demoSales?null:state.receipts.at(-1)?.company) || null; render();
    await navigate();
    if(location.hash==='#element'&&!state.testPartner&&state.elementDraft&&state.matches.some(m=>m.id==='m11')){
      selectCompany('m11');
    }
    if(new URLSearchParams(location.search).get('example')==='artwork'){
      const sample='Мы рекламное агентство. Нужно проверить рекламные макеты перед печатью на опечатки, неверные цены и нарушения брендбука. В 10 макетах PDF найти минимум 18 ошибок из 20 и допустить не более 2 ложных замечаний. Бюджет на пилот 50 000 ₽, срок 10 рабочих дней. Покажите варианты.';
      const fill=()=>{
        history.replaceState(history.state,'','/'+campaign+'#chat');
        insertDraft(sample);
        $('message').focus();
      };
      if(!state.revision)fill();
      else {
        const start=button('Открыть пример с макетами в новом чате','secondary',()=>run(async()=>{
          state=await request('/api/new',{});selected=null;$('message').value='';start.remove();render();fill();
        },tr('working')));
        $('chat-page').querySelector('.route').append(start);
      }
    }
  }
  catch { feedback('Не удалось открыть диалог. Проверьте соединение и обновите страницу.', true); }
}
start();

/* Связка · Поток */
;(()=>{
// A pair of tapered ribbons in a shared plane. Each station changes the
// length, camber and overlap of the two loops. Geometry is only rebuilt
// while moving between stations. Pointer light moves across a cached plate.
function drawLink(canvas){
  const front=canvas.getContext('2d',{alpha:true});
  if(!front)return;
  const plate=document.createElement('canvas'),ink=plate.getContext('2d',{alpha:true,willReadFrequently:true});
  if(!ink)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const {min,max,abs,round,exp,sin,cos,PI}=Math;
  const clamp=(n,lo=0,hi=1)=>max(lo,min(hi,n));
  const mix=(a,b,t)=>a+(b-a)*t;
  const ease=t=>t*t*t*(10+t*(6*t-15));
  const blue=['#091e43','#153f81','#2369cc','#59c4ff','#a2e8ff','#ecfcff','68,175,255'];
  const gold=['#381b11','#773b1c','#ba6b29','#efad56','#ffdb95','#fffcdf','255,174,75'];
  const stations=[[0,0,0,0],[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,1,1]];
  let w=0,h=0,ratio=1,visible=false,raf=0,stamp=0,begin=-1,duration=1280;
  let station=0,pose=stations[0],source=pose,dirty=true,rest=false;
  let pointer=null,light=null,fading=null;
  let flight=null,finalW=0,finalH=0;
  let pts;
  function halo(ctx,x,y,r,color,strength,v=1){
    if(strength<=.001||r<=0)return;
    ctx.save();ctx.translate(x,y);ctx.scale(1,v);
    const g=ctx.createRadialGradient(0,0,0,0,0,r);
    for(const [t,f] of [[0,1],[.14,.8],[.45,.31],[.73,.09],[1,0]])g.addColorStop(t,'rgba('+color+','+strength*f+')');
    ctx.fillStyle=g;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
  }
  function line(ctx,x,y,r,col,a,width=0){
    ctx.globalAlpha=a;ctx.beginPath();ctx.arc(x,y,r,0,2*PI);
    if(width){ctx.lineWidth=width;ctx.strokeStyle=col;ctx.stroke()}
    else {ctx.fillStyle=col;ctx.fill()}
    ctx.globalAlpha=1;
  }
  function pin(x,y,colors,on,finished){
    const c=ink,r=clamp(h*.043,2.4,5)+on*1.7;
    halo(c,x,y,r*6.2,colors[6],.2+.22*on);
    if(on>.02){
      line(c,x,y,r*2.52,colors[3],.38*on,.95);
      line(c,x,y,r*1.94,colors[3],.13*on,.8);
    }
    line(c,x,y,r*1.44,'#07101a',.91);
    line(c,x,y,r*1.39,colors[3],.81,.87);
    const g=c.createRadialGradient(x-.26*r,y-.38*r,.05*r,x,y,1.14*r);
    g.addColorStop(0,'#fff');g.addColorStop(.24,colors[5]);g.addColorStop(.72,colors[3]);g.addColorStop(1,colors[2]);
    line(c,x,y,r,g,1);
    if(finished>.005){
      line(c,x,y,r*1.68,colors[4],finished);
      c.save();c.lineWidth=1.8;c.lineJoin=c.lineCap='round';c.strokeStyle='#321c0b';c.globalAlpha=finished;
      c.beginPath();c.moveTo(x-.83*r,y);c.lineTo(x-.24*r,y+.55*r);c.lineTo(x+.9*r,y-.64*r);c.stroke();c.restore();
    }
  }
  function rail(L,K,H,cold){
    const [intake,match,send]=pose;
    const k=K,wing=L-k*1.17;
    // The entrance is loose, free-flowing silk. A shorter arc holds the
    // current station. The long tail is pulled taut on the far side.
    const tip=.184-.33*intake+.03*send+.039*match;
    const far=cold?send:intake,lead=cold?intake:send;
    const amp=1-.23*match-.42*lead-.36*far;
    const z=1+.1*match-.52*far;
    const loop=1-.63*far;
    const D=clamp((wing/k-.13)*.96,.21,1);
    const p=[
      [-L,0,.001],
      [-L+.32*wing,-.046*amp,.022],[-L+.45*wing,-.485*amp,.167*amp],[-L+.78*wing,-.158*amp,.103*amp],
      [-L+.78*wing+.17*wing,-.038*amp,.083*amp],[-.857*k,.301*loop,.024*z],[-.49*k,.282*loop,.062*z],
      [-.176*k,.266*loop,.083*z],[tip*k,.126*loop,.041*z],[tip*k,-.079*loop,.054*z],
      [tip*k,-.282*loop,.08*z],[(tip-.257)*k,-.385*loop,.119*z],[-(.393+.158*intake)*k,-.284*loop,.112*z],
      [-.78*k,-.192*loop,.059*z],[-.835*k,.152*amp,.012],[-1.170*k,.169*amp,.025],
      [-1.17*k-.50*wing,.404*amp,.112*amp],[-L+wing*.41,-.16*amp,.055*amp],[-L,0,.001]
    ];
    // Keep the opposite side calm. The free ends meet and then close.
    const farY=[0,-.045,.256,.052,-.026,-.175,-.192,-.2,-.13,-.033,.056,.215,.164,.119,.021,-.088,-.312,.082,0];
    const shortY=[0,-.012,-.15,-.081,-.02,.246,.243,.24,.14,-.041,-.219,-.29,-.242,-.139,.125,.11,.095,.025,0];
    for(let i=1;i<18;i++){
      p[i][1]=mix(mix(p[i][1],shortY[i],lead),farY[i],far);
      if(far)p[i][2]=mix(p[i][2],.027+.033*sin(i*.88)**2,far);
    }
    if(D<1)for(const i of [1,2,3,4,14,15,16,17]){
      p[i][1]*=D;
      p[i][2]*=D;
    }
    for(const i of [3,6,9,12,15]){
      const a=p[i-1],c=p[i+1],b=p[i];
      const l0=Math.hypot((a[0]-b[0])/k,a[1]-b[1]),l1=Math.hypot((c[0]-b[0])/k,c[1]-b[1]);
      const dir=Math.atan2(c[1]-a[1],(c[0]-a[0])/k);
      a[0]=b[0]-cos(dir)*l0*k;a[1]=b[1]-sin(dir)*l0;
      c[0]=b[0]+cos(dir)*l1*k;c[1]=b[1]+sin(dir)*l1;
      const dw=(c[2]-a[2])/(l0+l1);
      a[2]=b[2]-dw*l0;c[2]=b[2]+dw*l1;
    }
    const a=46,steps=[a,31,34,32,28,a],v=[];
    for(let seg=0;seg<6;seg++){
      const count=steps[seg],base=seg*3;
      for(let j=seg?1:0;j<=count;j++){
        const t=j/count,b=1-t;
        const coord=i=>b*b*b*p[base][i]+3*b*b*t*p[base+1][i]+3*b*t*t*p[base+2][i]+t*t*t*p[base+3][i];
        let x=coord(0),y=coord(1)*H,rad=coord(2)*H;
        const f=seg+t;
        const turn=.24+.76*abs(cos(f*1.59-1.10+.26*send));
        rad=max(.38,rad*turn*(1-.18*clamp(k/H-.7)));
        v.push([x,y,rad,0,0,f]);
      }
    }
    for(let j=0;j<v.length;j++){
      const b=v[max(0,j-1)],f=v[min(j+1,v.length-1)],point=v[j];
      const dx=f[0]-b[0],dy=f[1]-b[1],inv=point[2]/max(.001,Math.hypot(dx,dy));
      point[3]=-dy*inv;point[4]=dx*inv;
    }
    return {v,split:a+31+34,L,K,H};
  }
  // Precompute a glass strip, including its refracted edge, reflection bands
  // and a hairline diffraction pattern. No textures are downloaded.
  const texH=88,texW=452;
  function material(){
    const cool=new Uint32Array(texH*texW),warm=new Uint32Array(texH*texW);
    const bump=v=>1/(1+v*v);
    for(let u=0;u<texW;u++){
      const s=u/(texW-1)*6;
      const twist=sin(s*2.35-.38);
      const sp=.64*sin(s*2.82-1.25);
      const key=.55+.45*cos(s*5.7+.23);
      const reflect=.51+.49*sin(s*6.45+.91);
      const longitudinal=.56+.38*sin(s*3.85+.22)+.32*reflect;
      const intensity=.45+key*.50+.36*reflect;
      const shift=sin(s*1.43)*6.32;
      for(let k=0;k<texH;k++){
        const q=k/(texH-1)*2-1;
        const edge=abs(q);
        const fresnel=edge*edge*edge*edge*edge;
        const band=bump((q-sp)*3.2);
        const secondary=bump((q+.35+twist*.5)*7.5);
        const line=bump((q-sp)*14)*(.31+.99*reflect);
        const silk=.040*cos(q*35+shift)+.021*cos(q*87+s*4);
        const diffuse=clamp((.12+.32*band+.35*fresnel+.40*secondary+.16*q*twist+silk)*intensity);
        const sky=clamp(band*longitudinal*.78+line*.57+.11*secondary+.13*q*twist);
        const specular=clamp(.65*line*key+.56*bump((edge-.935)*28)*(.42+.77*key)+.18*bump((q-sp+.29)*19)*reflect);
        const a=(1-specular)*(1-sky);
        const b=diffuse*a,d=sky*(1-specular),e=255*specular;
        const alpha=round(255*(.63+.37*clamp(sky+specular+fresnel)))<<24;
        // The reflection is shared by the two metals. Only their tints differ.
        const index=u*texH+k;
        cool[index]=round(8*a+38*b+157*d+e)|round(20*a+116*b+236*d+e)<<8|round(43*a+203*b+255*d+e)<<16|alpha;
        warm[index]=round(40*a+199*b+255*d+e)|round(21*a+118*b+226*d+e)<<8|round(16*a+31*b+162*d+e)<<16|alpha;
      }
    }
    return [cool,warm];
  }
  let glass;
  let surface,pixels;
  function ribbon(arm,palette,start,end){
    const tex=glass[palette===blue?0:1];
    const wide=surface.width,tall=surface.height;
    const sign=palette===blue?1:-1;
    const v=arm.v,dx=pts.cx*ratio-.5,dy=pts.cy*ratio-.5,scale=sign*ratio;
    function project(point,side){
      const span=point[2]*ratio+.55,sideEdge=side*span/(point[2]*ratio);
      return [dx+scale*(point[0]+point[3]*sideEdge),dy+scale*(point[1]+point[4]*sideEdge),point[5]*(texW-1)/6,side>0?texH-1:0,span];
    }
    function tri(a,b,c){
      if(a[1]>b[1]){const e=b;b=a;a=e}
      if(b[1]>c[1]){const e=c;c=b;b=e}
      if(a[1]>b[1]){const e=b;b=a;a=e}
      const edge=(a[4]+b[4]+c[4])/(1.5*(texH-1));
      const ab=b[1]-a[1],ac=c[1]-a[1],bc=c[1]-b[1];
      if(ac<.001)return;
      const y0=max(0,Math.ceil(a[1])),y2=min(tall,Math.ceil(c[1]));
      const gx=(c[0]-a[0])/ac,gu=(c[2]-a[2])/ac,gv=(c[3]-a[3])/ac;
      for(let y=y0;y<y2;y++){
        const h=y-a[1],left=y<b[1];
        const from=left?a:b,to=left?b:c;
        const fac=(y-from[1])/(left?ab:bc);
        const p=a[0]+h*gx,ut=a[2]+h*gu,vt=a[3]+h*gv;
        const q=from[0]+(to[0]-from[0])*fac;
        if(abs(q-p)<.00001)continue;
        const du=(from[2]+(to[2]-from[2])*fac-ut)/(q-p);
        const dv=(from[3]+(to[3]-from[3])*fac-vt)/(q-p);
        const x1=max(0,Math.ceil(min(p,q))),x2=min(wide,Math.ceil(max(p,q)));
        let u=ut+(x1-p)*du+.5,vv=vt+(x1-p)*dv+.5;
        for(let x=x1,offset=y*wide+x1;x<x2;x++,offset++,u+=du,vv+=dv){
          const color=tex[(u|0)*texH+(vv|0)];
          const a=(vv>texH*.5?texH-.5-vv:vv-.5)*edge;
          if(a>=1)pixels[offset]=color;
          else if(a>0){
            const alpha=(color>>>24)*a;
            if((pixels[offset]>>>24)<alpha)pixels[offset]=(color&0xffffff)|(alpha<<24);
          }
        }
      }
    }
    let a=project(v[start],-1),b=project(v[start],1);
    for(let i=start+1;i<=end;i++){
      const c=project(v[i],-1),d=project(v[i],1);
      tri(a,b,c);tri(c,b,d);
      a=c;b=d;
    }
  }
  // Light through a ribbon makes a faint secondary caustic. The hairs and
  // the grains of light are deterministic so a stationary page cannot shimmer.
  function veil(ctx,arm,palette,cold){
    const {v,H,L,K}=arm;
    const c=ctx;
    const [intake,match,send]=pose;
    const small=H<62;
    c.save();c.translate(pts.cx,pts.cy);
    if(!cold)c.rotate(PI);
    const alpha=clamp(H*.0085,.43,1);
    const t=-L+(.36+.2*match)*(L-K*.73);
    const g=c.createLinearGradient(-L,0,-.19*K,0);
    for(const [x,col] of [[0,3],[.22,5],[.5,2],[.76,3],[.8,4]])g.addColorStop(x,palette[col]);
    g.addColorStop(.63,'rgba('+palette[6]+',.58)');
    g.addColorStop(.93,'rgba('+palette[6]+',0)');
    g.addColorStop(1,'rgba('+palette[6]+',0)');
    const n=small?5:13;
    for(let j=0;j<=n;j++){
      const d=j/n;
      const path=new Path2D();
      path.moveTo(-L,0);
      const balloon=clamp((L/K-.6)/1.8,.12,1)*(1-.26*match);
      const yc=H*balloon;
      path.bezierCurveTo(-L+(L-K)*.48,(.06-.22*d)*yc,
        -L+(L-K)*.36,(-.58+.61*d)*yc,-L+(L-K)*.78,(-.165+.28*d)*yc);
      path.bezierCurveTo(-K+.095*(L-K),(.072+.235*d)*yc,-.79*K,(.248-.55*d)*H,-.24*K,(.04-.28*d)*H);
      c.strokeStyle=g;c.lineWidth=(j===0||j===n?.67:.47);c.globalAlpha=(j===0||j===n?.5:.056)*alpha;c.stroke(path);
    }
    const arc=new Path2D();arc.moveTo(-L,0);
    arc.bezierCurveTo(-L*.63,H*.32,-K*.83,-H*.37,-K*.1,.07*H);
    c.lineWidth=.63;c.globalAlpha=.17*alpha;c.strokeStyle=g;c.stroke(arc);
    c.globalAlpha=1;
    const grains=small?19:73;
    const pseudo=j=>{const x=sin((j+(cold?3:67))*748.345)*4082.196;return x-Math.floor(x)};
    for(let j=0;j<grains;j++){
      const p=v[round(pseudo(j+73)*(v.length-1))],f=pseudo(j);
      const x=p[0],y=p[1]+(f-.5)*H*(.07+pseudo(j+8)*.36);
      line(c,x,y,.21+pseudo(j+11)*.61,palette[4],(.13+.68*pseudo(j+73*3))*alpha);
    }
    halo(c,t,-.03*H,min(H*1.52,L*.55),palette[6],.11,.22);
    c.restore();
  }
  function paint(){
    dirty=false;
    glass??=material();
    const [intake,match,send,done]=pose;
    const c=ink;
    c.setTransform(ratio,0,0,ratio,0,0);
    c.lineJoin='round';c.lineCap='round';
    const edge=canvas.classList.contains('flow-wave')?min(48,w*.08):clamp(w*.112,min(60,w*.17),128);
    const H=min(h,(w-2*edge)*.37),half=w*.5-edge;
    const cx=w*.5+half*clamp(.27+half/19/H,.33,.58)*(send-intake);
    const cy=h*.5,L=cx-edge,R=w-edge-cx;
    const K=min(H*(1.13+.39*match+.13*(send+intake)),min(L,R)*.57);
    pts={cx,cy,edge,K};
    if(!surface||surface.width!==plate.width||surface.height!==plate.height){surface=ink.createImageData(plate.width,plate.height);pixels=new Uint32Array(surface.data.buffer)}else pixels.fill(0);
    const left=rail(L,K,H,true),right=rail(R,K,H,false);
    pts.arms=[left,right];
    function layer(b,back){
      const a=b?left:right;
      ribbon(a,b?blue:gold,back?0:a.split,back?a.split:a.v.length-1);
    }
    layer(true,true);layer(false,true);layer(false,false);layer(true,false);
    c.putImageData(surface,0,0);
    c.globalCompositeOperation="destination-over";
    veil(c,left,blue,true);veil(c,right,gold,false);
    halo(c,cx-K*.7,cy,H*1.38,blue[6],.15+.03*intake,.32);
    halo(c,cx+K*.7,cy,H*1.38,gold[6],.13+.05*send,.33);
    c.globalCompositeOperation="source-over";
    c.save();c.globalCompositeOperation='lighter';
    const gleam=1-intake;
    for(const dir of [-1,1]){
      const x=cx+dir*.049*K,y=cy-dir*.225*H;
      halo(c,x,y,K*.146,'190,227,255',.24*gleam,.81);
      halo(c,x,y,K*.31,'198,232,255',.29*gleam,.018);
      halo(c,x,y,K*.047,'247,254,255',.66*gleam,.6);
    }
    c.restore();
    pin(edge,cy,blue,intake,0);pin(w-edge,cy,gold,send,done);
    if(intake>.01){
      halo(c,cx,cy,clamp(.49*H,9,47),blue[6],intake*.54);
      line(c,cx,cy,clamp(H*.05,1.9,4),blue[5],intake);
    }
    // The ambient wash is much wider than the silk. Feather just its outer
    // margins on the cached plate, well beyond the pins.
    const fade=c.createLinearGradient(0,0,w,0),margin=edge*.5/w;
    fade.addColorStop(0,'transparent');fade.addColorStop(margin,'black');
    fade.addColorStop(1-margin,'black');fade.addColorStop(1,'transparent');
    c.save();c.globalCompositeOperation='destination-in';c.fillStyle=fade;
    c.fillRect(0,0,w,h);c.restore();
  }
  // Use the same sampled centrelines as the glass, including the mirrored
  // gold loop and intermediate poses. Arc lengths are needed only on hover.
  function tracks(){
    return pts.tracks??=pts.arms.map(({v},index)=>{
      const sign=index?-1:1;
      let length=0;
      const path=v.map(([x,y,r],i)=>{
        if(i)length+=Math.hypot(x-v[i-1][0],y-v[i-1][1]);
        return {x:pts.cx+sign*x,y:pts.cy+sign*y,r,s:length};
      });
      return {path,length,color:(index?gold:blue)[6]};
    });
  }
  // Both ends of a loop meet at the same pin.
  const distance=(a,b)=>a-b-round(a-b);
  function along(track,u){
    const {path,length}=track,s=u*length;
    let i=1;
    while(i<path.length-1&&path[i].s<s)i++;
    const a=path[i-1],b=path[i],t=clamp((s-a.s)/max(.001,b.s-a.s));
    return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),r:mix(a.r,b.r,t)};
  }
  function nearest(){
    const x=pointer.x*w,y=pointer.y*h;
    let best=Infinity,hit;
    for(const [index,{path,length}] of tracks().entries()){
      for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y;
        const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/max(.0001,dx*dx+dy*dy));
        const d2=(x-a.x-dx*t)**2+(y-a.y-dy*t)**2;
        if(d2>=best)continue;
        const u=mix(a.s,b.s,t)/length;
        // A little hysteresis keeps a reflection on its strand at crossings.
        const nearby=light?.index===index&&abs(distance(light.target,u))*length<62;
        const score=d2+(light&&!nearby?clamp(h*.055,3,9)**2:0);
        if(score>=best)continue;
        best=score;
        hit={index,u,d:Math.sqrt(d2)};
      }
    }
    return hit;
  }
  function advanceLight(dt){
    if(!pointer&&!light&&!fading)return false;
    if(dirty)paint();
    const hit=pointer&&nearest();
    const strength=hit?1-ease(clamp((hit.d-clamp(h*.13,9,24))/clamp(h*.31,24,70))):0;
    if(strength>.001){
      const track=tracks()[hit.index];
      // Crossing to a different strand is a short dissolve. Never cut across
      // empty space or race all the way around a loop to reach its other side.
      let change=light?.index!==hit.index;
      if(!change&&abs(distance(hit.u,light.target))*track.length>95){
        const a=along(track,hit.u),b=along(track,light.target);
        change=abs(distance(hit.u,light.target))*track.length>2*Math.hypot(a.x-b.x,a.y-b.y);
      }
      if(change){
        fading=light;
        light={index:hit.index,u:hit.u,power:0,tail:0};
      }
      light.target=hit.u;
    }
    if(fading){
      fading.power*=exp(-dt/74);
      if(fading.power<.003)fading=null;
    }
    if(!light)return Boolean(fading);
    const track=tracks()[light.index];
    const delta=distance(light.target,light.u);
    // Ease in arc length, not screen coordinates. A shorter, softer reflection
    // trails the moving one, then settles without an idle animation loop.
    light.u+=delta*(1-exp(-dt/91));
    light.u-=Math.floor(light.u);
    light.tail=mix(light.tail,clamp(delta*track.length*.65,-48,48),1-exp(-dt/82));
    light.power=mix(light.power,strength,1-exp(-dt/(strength?65:110)));
    if(abs(light.power-strength)<.002)light.power=strength;
    if(abs(delta)*track.length<.12)light.u=light.target;
    if(abs(light.tail)<.12)light.tail=0;
    if(light.power<=.001&&!strength)light=null;
    return Boolean(fading||light&&(light.power!==strength||light.u!==light.target||light.tail));
  }
  function reflection(spot){
    if(!spot||spot.power<.001)return;
    const track=tracks()[spot.index];
    const {path,length,color}=track;
    const {x,y,r}=along(track,spot.u);
    const reach=clamp(w*.056,22,72);
    const s=spot.u*length;
    // Keep every bloom inside the canvas, including on short screens and
    // around both pins. Only a highlight following the selected ribbon remains.
    const glow=(p,alpha)=>{
      const radius=min(reach,p.x-1,w-p.x-1,p.y-1,h-p.y-1);
      halo(front,p.x,p.y,radius,color,alpha*.29);
      halo(front,p.x,p.y,min(radius,4+p.r*1.25),'234,249,255',alpha*.44);
    };
    front.save();
    front.globalCompositeOperation='lighter';
    if(spot.tail){
      const u=spot.u-spot.tail/length;
      glow(along(track,u-Math.floor(u)),spot.power*abs(spot.tail)/100);
    }
    glow({x,y,r},spot.power);
    const streak=new Path2D();
    for(const p of path){
      if(p.s<s-reach*1.45)continue;
      if(p.s>s+reach*1.45)break;
      streak.lineTo(p.x,p.y);
    }
    const shine=front.createRadialGradient(x,y,0,x,y,reach);
    shine.addColorStop(0,'rgba(239,252,255,.94)');
    shine.addColorStop(.24,'rgba('+color+',.72)');
    shine.addColorStop(.66,'rgba('+color+',.2)');
    shine.addColorStop(1,'rgba('+color+',0)');
    front.strokeStyle=shine;front.lineCap=front.lineJoin='round';
    front.globalAlpha=spot.power*.34;front.lineWidth=clamp(r*1.45,2,14);front.stroke(streak);
    front.globalAlpha=spot.power*.76;front.lineWidth=clamp(r*.24,1,2.4);front.stroke(streak);
    front.restore();
  }
  function composite(t){
    if(dirty)paint();
    front.setTransform(1,0,0,1,0,0);
    front.clearRect(0,0,canvas.width,canvas.height);
    if(flight)front.drawImage(plate,0,0,w*ratio,h*ratio,0,0,canvas.width,canvas.height);
    else front.drawImage(plate,0,0);
    const {edge,cx,cy}=pts;
    front.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    function sheen(x,bloom,lightColor){
      const size=clamp(w*.124,45,185);
      front.save();
      front.globalCompositeOperation='source-atop';
      halo(front,x,cy,size,lightColor,bloom*.8,1.35);
      halo(front,x,cy,size*.33,'248,253,255',bloom*.69,3.8);
      front.restore();
      halo(front,x,cy,min(size*.58,x-1,w-x-1,(cy-1)/.54),lightColor,bloom*.125,.54);
    }
    const progress=ease(t),glow=sin(PI*t);
    if(t<1){
      sheen(mix(edge,cx,progress),glow,blue[6]);
      sheen(mix(w-edge,cx,progress),glow,gold[6]);
    }
    if(!reduced.matches){reflection(fading);reflection(light)}
  }
  function queue(){
    if(!raf&&visible&&w&&h&&!document.hidden)raf=requestAnimationFrame(tick);
  }
  function tick(now){
    raf=0;if(!visible||!w||!h||document.hidden)return;
    const dt=stamp===0?16:clamp(now-stamp,1,48);stamp=now;
    if(begin<0)begin=now;
    // A media-query change can occur between a pointer event and this
    // animation frame. A pending light pass must stop on the very next frame.
    if(reduced.matches)clearLight();
    const t=reduced.matches||rest?1:clamp((now-begin)/duration);
    if(pose!==stations[station]){
      const z=ease(clamp(t*1.12));
      pose=z===1?stations[station]:source.map((a,i)=>mix(a,stations[station][i],z));
      dirty=true;
    }
    // The shell moves with the compositor. Re-project the metal at the
    // interpolated aspect ratio so neither the knot nor the pins get stretched.
    if(flight){
      const z=flight.animation.effect.getComputedTiming().progress;
      if(reduced.matches||z===null||z>=1||flight.animation.playState==='idle'){
        flight=null;size(finalW,finalH);
      }else projectSize(z);
    }
    const moving=advanceLight(dt);
    composite(t);
    rest=t===1;
    if(flight||!rest||moving)queue();
    else stamp=0;
  }
  function projectSize(z){
    w=mix(flight.from.width,finalW,z);h=mix(flight.from.height,finalH,z);
    dirty=true;
  }
  function size(a,b){
    finalW=a;finalH=b;
    const largest=flight?max(a,flight.from.width):a;
    const highest=flight?max(b,flight.from.height):b;
    ratio=min(max(1.75,window.devicePixelRatio||1),2,2800/largest);
    // Allocate once per transition. The final smaller surface is restored
    // when the header has finished moving.
    const rw=round(largest*ratio),rh=round(highest*ratio);
    if(plate.width!==rw)canvas.width=plate.width=rw;
    if(plate.height!==rh)canvas.height=plate.height=rh;
    if(flight)projectSize(flight.animation.effect.getComputedTiming().progress??0);
    else {w=a;h=b}
    dirty=true;
  }
  function resize(){
    const a=canvas.clientWidth,b=canvas.clientHeight;
    if(!a||!b){w=h=finalW=finalH=0;flight=null;clearLight();return}
    if(finalW===a&&finalH===b&&!flight&&ratio===min(max(1.75,window.devicePixelRatio||1),2,2800/a))return;
    if(flight&&finalW===a&&finalH===b)return;
    size(a,b);composite(rest?1:0);queue();
  }
  new ResizeObserver(resize).observe(canvas);
  function clearLight(){pointer=light=fading=null}
  function leave(){pointer=null;queue()}
  new IntersectionObserver(([record])=>{visible=record.isIntersecting;if(!visible)clearLight();queue()}).observe(canvas);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearLight();queue()});
  // Browsers can dispatch the first move before updating a cached media
  // query. Track its position but never start an animation in reduced mode.
  reduced.addEventListener('change',()=>{if(reduced.matches)clearLight();queue()});
  canvas.addEventListener('pointermove',ev=>{
    if(!w||!h||ev.pointerType==='touch')return;
    const rect=canvas.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    pointer={x:(ev.clientX-rect.left)/rect.width,y:(ev.clientY-rect.top)/rect.height};
    if(!reduced.matches)queue();
  },{passive:true});
  canvas.addEventListener('pointerleave',leave);
  canvas.addEventListener('pointercancel',leave);
  window.addEventListener('blur',leave);
  // ResizeObserver supplies the first layout before paint. Avoid forcing
  // a synchronous canvas allocation while the original client boots.
  return (next,animate=true,moving=null)=>{
    if(!stations[next]||next===station)return;
    source=pose;station=next;begin=-1;rest=false;duration=next===4?720:1150;
    if(!animate||reduced.matches||!visible||document.hidden){
      pose=stations[next];dirty=true;rest=true;
      if(flight){flight=null;size(finalW,finalH)}
      if(w&&h)composite(1);
    }else if(moving&&canvas.clientWidth&&canvas.clientHeight){
      flight=moving;
      size(canvas.clientWidth,canvas.clientHeight);
      composite(0);
    }
    queue();
  };
}

const root=document.documentElement;
const by=id=>document.getElementById(id);
const storageKey='svyazka.flow.layout';
const options=[
  ['1','Поток','Задача в центре экрана'],
  ['2','Рабочий стол','Заказы, чат и задание рядом'],
  ['3','Сначала примеры','Начните с готовой ситуации'],
  ['4','Разговор','Текст или голос на первом плане'],
  ['5','Крупный текст','Больше шрифт и кнопки'],
  ['classic','Прежний дизайн','Светлое оформление сайта']
];
const valid=id=>options.some(([key])=>key===id);
const currentQuery=()=>new URL(location.href).searchParams.get('flow');
function initial(){
  const url=currentQuery();
  if(valid(url)) return url;
  try {const saved=localStorage.getItem(storageKey);if(valid(saved)) return saved;} catch {}
  return '1';
}
function node(tag,cls,text=''){
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
function button(cls,text){
  const n=node('button',cls,text);n.type='button';return n;
}
function symbol(name){
  const i=node('i','bi bi-'+name);i.setAttribute('aria-hidden','true');return i;
}
const open=button('flow-open');
open.id='flow-open';
open.title='Сменить дизайн';
const openLabel=node('span','','Дизайн');
open.append(symbol('sliders2'),openLabel);
open.setAttribute('aria-haspopup','dialog');
open.setAttribute('aria-controls','flow-menu');
const controls=document.querySelector('.profile-tools,header .bar,main>header');
if(!controls)return;
controls.append(open);
const menu=node('dialog','flow-menu');
menu.id='flow-menu';
menu.lang='ru';
const menuTitle=node('h2','','Дизайн сайта');
menuTitle.id='flow-menu-title';
menu.setAttribute('aria-labelledby',menuTitle.id);
const close=button('flow-close');
close.setAttribute('aria-label','Закрыть выбор дизайна');
close.append(symbol('x-lg'));
const top=node('div','flow-menu-top');top.append(menuTitle,close);menu.append(top);
const picks=options.map(([id,title,sub],i)=>{
  const item=button('flow-pick');
  item.dataset.choice=id;
  const thumb=node('span','flow-thumb');
  thumb.setAttribute('aria-hidden','true');
  thumb.append(symbol(['water','layout-three-columns','grid','mic','type','sun'][i]));
  const name=node('span','flow-name');name.append(node('b','',title),node('small','',sub));
  item.append(thumb,name,symbol('check2'));
  item.addEventListener('click',()=>{menu.close();choose(id,true)});
  menu.append(item);return item;
});
document.body.append(menu);
open.addEventListener('click',()=>{
  if(menu.open)return;
  menu.showModal();
  picks.find(item=>item.getAttribute('aria-pressed')==='true')?.focus({preventScroll:true});
});
close.addEventListener('click',()=>menu.close());
menu.addEventListener('click',event=>{
  const r=menu.getBoundingClientRect();
  if(event.target===menu && (event.clientX<r.left || event.clientY<r.top || event.clientX>r.right || event.clientY>r.bottom)) menu.close();
});

const theme=document.querySelector('meta[name=theme-color]');
const oldTheme=theme?.content;
let mode,started=false,signal;
function choose(next,remember=false){
  if(!valid(next))return;
  mode=next;
  if(mode==='classic')delete root.dataset.flow;
  else root.dataset.flow=mode;
  const brand=document.querySelector('img.logo-art[data-classic-src]');
  const tabIcon=document.querySelector('link[rel=icon]');
  if(brand&&tabIcon){
    const src=mode==='classic'?brand.dataset.classicSrc:tabIcon.href;
    if(brand.getAttribute('src')!==src)brand.src=src;
  }
  if(theme)theme.content=mode==='classic'?oldTheme:'#080b10';
  for(const item of picks)item.setAttribute('aria-pressed',String(item.dataset.choice===mode));
  open.setAttribute('aria-label','Дизайн сайта · '+options.find(([id])=>id===mode)[1]);
  refresh();
  if(remember){
    try{localStorage.setItem(storageKey,mode)}catch{}
    if(currentQuery()!==null){
      const url=new URL(location.href);url.searchParams.set('flow',mode);
      history.replaceState(history.state,'',url);
    }
  }
  if(wave&&mode!=='classic'&&!started){
    started=true;
    if(window.ResizeObserver&&window.IntersectionObserver){
      signal=drawLink(wave);
      signal?.(Number(root.dataset.flowStep||0),false);
    }
  }
}

// Observe the application's existing controls. The original submit handlers,
// selection, network timing, focus and explicit consent stay with the client.
function flowMotion(){
  const calm=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Set(),ghosts=new Set();
  const view=page.querySelector('.conversation');
  const log=by('log'),typing=by('typing'),messages=by('messages');
  const preview=node('p','bubble user flow-intent');
  preview.setAttribute('aria-hidden','true');
  preview.hidden=true;
  typing.before(preview);
  const easing='cubic-bezier(.19,.83,.21,1)';
  const enter='cubic-bezier(.22,.74,.18,1)';
  const play=()=>mode!=='classic'&&!calm.matches&&!document.hidden&&typeof Element.prototype.animate==='function';
  const box=el=>el?.getBoundingClientRect();
  const px=n=>n+'px';
  let previous=null,origin=null,ghost=null,intent='',previousReply=null,deskArt=null;
  function animate(el,frames,duration,delay=0,curve=easing,done){
    if(!el||!play()){done?.();return null}
    const animation=el.animate(frames,{duration,easing:curve,delay,fill:'backwards'});
    active.add(animation);
    const clear=()=>{active.delete(animation);done?.()};
    animation.finished.then(clear,clear);
    return animation;
  }
  function stop(){
    for(const animation of active)animation.cancel();
    active.clear();
    for(const el of ghosts)el.remove();
    ghosts.clear();ghost=null;
  }
  function lift(el,y=18,delay=0,time=500,x=0){
    return animate(el,[{opacity:0,transform:'translate3d('+px(x)+','+px(y)+',0)'},{opacity:1,transform:'none'}],time,delay);
  }
  function fixed(layer,bounds){
    layer.setAttribute('aria-hidden','true');layer.inert=true;
    Object.assign(layer.style,{position:'fixed',left:px(bounds.left),top:px(bounds.top),
      width:px(bounds.width),height:px(bounds.height),margin:'0',pointerEvents:'none'});
    return layer;
  }
  function leave(layer,frames,duration){
    if(!layer||!play())return;
    ghosts.add(layer);document.body.append(layer);
    animate(layer,frames,duration,0,'cubic-bezier(.31,0,.33,1)',()=>{
      ghosts.delete(layer);layer.remove();
    });
  }
  // Record only what's actually visible. Clip to the desktop scroll port or
  // the phone screen. Do not copy IDs, editable data or live controls.
  function snapshot(el){
    if(!el||!play())return null;
    const screen=box(interior);
    const top=Math.max(!framed.matches&&box(figure).top<=1?box(figure).height:0,screen.top),bottom=Math.min(innerHeight,screen.bottom);
    if(bottom-top<50||!screen.width)return null;
    const wrapper=fixed(node('div','flow-exit'),{left:screen.left,top,width:screen.width,height:bottom-top});
    const slices=el===thread?[...log.querySelectorAll('.bubble:not([hidden])'),by('match-ready'),by('choices-wrap')]:
                   el===handoff?[...el.querySelectorAll('.handoff>h3,.dk-note,.handoff>.back,.handoff>.dk-link')]:
                   Array.from(el.children);
    for(const piece of slices){
      if(!piece||piece.hidden)continue;
      const rect=box(piece);
      if(!rect.height||rect.bottom<top||rect.top>bottom||rect.height>innerHeight*3)continue;
      const clone=piece.cloneNode(true);
      clone.removeAttribute('id');
      for(const field of clone.querySelectorAll('[id],[name],[for],[aria-live],input,textarea,select,button,img')){
        field.removeAttribute('id');field.removeAttribute('name');
        field.removeAttribute('for');field.removeAttribute('aria-live');
        if(field.matches('textarea,input,select,img'))field.remove();
      }
      Object.assign(clone.style,{position:'absolute',margin:'0',overflow:'hidden',left:px(rect.left-screen.left),
        top:px(rect.top-top),width:px(rect.width),maxWidth:'none',height:px(rect.height),maxHeight:'none'});
      wrapper.append(clone);
    }
    return wrapper;
  }
  function exitTitle(){
    const el=hero.querySelector('.flow-question'),r=box(el);
    if(!r?.width)return null;
    const style=getComputedStyle(el);
    const title=fixed(node('div','flow-exit-title',el.textContent),r);
    for(const key of ['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','textAlign','color','textWrap'])
      title.style[key]=style[key];
    return title;
  }
  function captureStart(value){
    intent=value;
    if(!play()||!root.classList.contains('flow-start'))return;
    origin={time:performance.now(),art:box(figure),input:box(page.querySelector('.input-shell')),heading:exitTitle(),
      value:message.value.trim()===value?value:'',field:box(message),scroll:message.scrollTop};
  }
  by('composer').addEventListener('submit',()=>{
    if(!welcome.hidden)captureStart(message.value.trim());
  },true);
  document.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled||mode==='classic')return;
    if(!welcome.hidden&&button.matches('.starter,.project-main'))captureStart(button.textContent.trim());
    if(button.id==='confirm-new'||button.matches('.project-create,#dk-nav button:last-child')){
      origin={time:performance.now(),art:box(figure)};
    }
    if(!play()||!root.classList.contains('flow-work'))return;
    if(button.closest('#results .result .actions,#handoff>.handoff>.back,#handoff>.handoff>.dk-link')||
       button.matches('#handoff .back,#handoff .handoff>.dk-link')||
       (button.closest('#choices')&&results.childElementCount)){
      const frozen=snapshot(handoff.childElementCount?handoff:showing?results:thread);
      const captured={element:frozen};
      ghost=captured;
      // Selection is synchronous. Other button actions must leave no stale picture.
      requestAnimationFrame(()=>{if(ghost===captured)ghost=null});
    }
  },true);
  function pending(){
    const awaiting=mode!=='classic'&&!page.hidden&&!typing.hidden&&!welcome.hidden&&!by('composer').hidden;
    root.classList.toggle('flow-awaiting',awaiting);
    if(awaiting&&!preview.textContent)preview.textContent=intent||message.value.trim();
    if(!awaiting&&preview.textContent)preview.textContent='';
    if(!awaiting)intent='';
    preview.hidden=!awaiting||!preview.textContent;
    return awaiting;
  }
  function moveArt(before,duration){
    if(!before||!before.width||!before.height)return;
    const r=box(figure);
    if(!r.width||!r.height)return;
    const x=before.left-r.left,y=before.top-r.top;
    const sx=before.width/r.width,sy=before.height/r.height;
    if(Math.abs(x)+Math.abs(y)+Math.abs(r.height-before.height)<3)return;
    return animate(figure,[
      {transformOrigin:'0 0',transform:'translate3d('+px(x)+','+px(y)+',0) scale('+sx+','+sy+')'},
      {transformOrigin:'0 0',transform:'none'}
    ],duration,0,'cubic-bezier(.32,.08,.15,1)');
  }
  function openDesk(before){
    const bounds=box(view),mobile=!framed.matches;
    let clip='inset(22% 3% 12% round 14px)';
    if(before?.heading)leave(before.heading,[
      {opacity:1,transform:'none'},{opacity:0,transform:'translateY(-37px) scale(.965)'}
    ],230);
    if(before?.input?.width){
      const start=before.input;
      const shape=fixed(node('div','flow-flight'),start);
      if(before.value&&before.field.height){
        const copy=node('div','',before.value);
        Object.assign(copy.style,{position:'absolute',top:px(before.field.top-start.top+2),left:px(before.field.left-start.left+1),
          height:px(before.field.height),width:px(before.field.width),fontSize:getComputedStyle(message).fontSize,overflow:'hidden'});
        shape.append(copy);
      }
      const inset=(n,limit)=>px(Math.max(0,Math.min(n,limit)));
      const top=inset(start.top-bounds.top,bounds.height*.65);
      const bottom=inset(bounds.bottom-start.bottom,bounds.height*.28);
      const side=inset((bounds.width-start.width)*.5,bounds.width*.21);
      clip='inset('+top+' '+side+' '+bottom+' '+side+' round 13px)';
      const destination=box(preview.hidden?log:preview);
      const x=destination.left-start.left+(destination.width-start.width)/2;
      const y=Math.min(-15,destination.top-start.top);
      leave(shape,[{opacity:1,transform:'none'},
        {opacity:.67,offset:.49},{opacity:0,transform:'translate('+px(x)+','+px(y)+') scale(.94)'}
      ],365);
      if(shape.firstChild){
        shape.firstChild.scrollTop=before.scroll;
        animate(shape.firstChild,[{opacity:1},{opacity:0}],182,0,'ease-in-out',()=>{shape.firstChild?.remove()});
      }
    }
    animate(view,[{opacity:.13,clipPath:clip},
      {opacity:1,clipPath:'inset(0px 0px 0px 0px round 12px)'}],587,57,'cubic-bezier(.27,.76,.17,1)');
    lift(page.querySelector('.panel-head'),9,195,410);
    lift(by('dk-rail'),12,155,520,mobile?0:-22);
    lift(page.querySelector('.side'),12,205,520,mobile?0:22);
    lift(log,21,212,498);
    lift(by('composer'),14,214,476);
    [...by('steps').children].forEach((el,i)=>lift(el,8,244+i*47,452));
  }
  function startAgain(){
    lift(hero,16,75,535);
    lift(by('composer'),24,121,526);
    lift(by('choices-wrap'),17,174,496);
    lift(by('dk-rail'),14,205,505);
    lift(page.querySelector('.route'),15,224,502);
  }
  function exchange(old,forward,form=false){
    if(!play())return;
    const d=forward?1:-1;
    const mobile=!framed.matches;
    const x=mobile?0:d*(form?52:32);
    const y=mobile?(form?31:0):form?10:4;
    leave(old,[
      {opacity:1,transform:'none'},
      {opacity:0,transform:'translate3d('+px(-.7*x)+','+px(-.73*y)+',0) scale(.981)'}
    ],form?275:218);
    // The client scrolls the target block into view in the next frame.
    // Keep that anchor stable, including while browsing on a phone.
    const panel=mobile?(form?handoff.firstElementChild:target()):interior;
    const delay=old?91:0;
    animate(panel,[
      {opacity:0,transform:'translate3d('+px(x)+','+px(y)+',0) scale(.986)',transformOrigin:'50% 0'},
      {opacity:1,transform:'none',transformOrigin:'50% 0'}
    ],form?570:455,delay,enter);
    if(form){
      const box=handoff.querySelector('.handoff');
      lift(box?.querySelector('h3'),9,delay+62,410);
      lift(box?.querySelector('.dk-note'),11,delay+88,455);
      lift(box?.querySelector('form'),16,delay+122,505);
    }
  }
  function navigate(next){
    if(!play()||!framed.matches||showing===(next!==thread)){visit(next);return}
    const old=snapshot(showing?target():thread);
    stop();visit(next);exchange(old,next!==thread,false);
  }
  function sync(){
    const theme=mode,ready=typeof state!=='undefined'&&!!state;
    const work=root.classList.contains('flow-work');
    const on=by('steps').querySelector('[aria-current=step]');
    const step=work?Math.max(1,[...by('steps').children].indexOf(on)+1):0;
    const sent=work&&step===3&&(page.classList.contains('dk-active')||on?.classList.contains('done'));
    const stage=sent?4:step;
    const desk=!page.hidden&&mode!=='classic';
    const current={stage,desk,theme,ready,waiting:root.classList.contains('flow-awaiting')};
    const before=previous;previous=current;
    if(desk)root.dataset.flowStep=String(stage);
    else delete root.dataset.flowStep;
    const motion=play()&&before?.desk&&desk&&theme===before.theme&&ready&&before.ready;
    const nextReply=messages.lastElementChild;
    const reply=previousReply;previousReply=nextReply?.textContent;
    if(!motion){
      if(active.size)stop();
      origin=null;
      signal?.(stage,false);
      return;
    }
    if(stage===before.stage){
      if(before.waiting&&!current.waiting){
        if(!active.size)lift(messages,9,0,290);
        lift(by('choices-wrap'),10,45,346);
      }else if(!active.size&&nextReply?.classList.contains('assistant')&&reply!==previousReply){
        lift(nextReply,9,0,314);
      }
      return;
    }
    const old=ghost?.element;
    stop();
    const entry=origin&&performance.now()-origin.time<5000?origin:!stage&&deskArt?{art:deskArt}:null;
    const flight=(!before.stage||!stage)?moveArt(entry?.art,755):null;
    signal?.(stage,true,flight&&{animation:flight,from:entry.art});
    if(!before.stage&&stage){
      openDesk(entry);
    }else if(!stage)startAgain();
    else if(stage===4){
      lift(view,18,40,530);lift(by('dk-order'),14,122,465);
    }else if(stage===3)exchange(old,true,true);
    else if(stage===2)exchange(old,before.stage<2);
    else lift(thread,15,20,407);
    if(before.stage&&stage){
      animate(on?.querySelector('.step-no'),[
        {transform:'scale(.75)',boxShadow:'0 0 0 0 #92ddff00'},
        {transform:'scale(1.09)',boxShadow:'0 0 0 6px #92ddff22',offset:.6},
        {transform:'none',boxShadow:'0 0 0 10px #92ddff00'}
      ],470,365);
    }
    if(!before.stage&&stage)deskArt=box(figure);
    if(flight)flight.finished.then(()=>{if(stage)deskArt=box(figure)},()=>{});
    origin=null;
  }
  calm.addEventListener('change',()=>{if(calm.matches)stop()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  return {pending,sync,navigate};
}

// Only user dismissals are delayed. Signatures, login, and transitions to a
// different form keep using the native, synchronous close() path.
function setupDismissals(){
  const selector='dialog:is(#account-dialog,#notifications,.dk-agreement)';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const closing=new WeakMap();
  function dismiss(dialog){
    if(!dialog.open||closing.has(dialog))return;
    if(reduced.matches||!dialog.animate){dialog.close();return}
    const style=getComputedStyle(dialog);
    const transform=dialog.id==='account-dialog'?'translateX(26px)':'translateY(12px) scale(.983)';
    const exit=dialog.animate([
      {opacity:style.opacity,transform:style.transform},
      {opacity:0,transform}
    ],{duration:175,easing:'cubic-bezier(.4,0,.8,.5)',fill:'forwards'});
    closing.set(dialog,exit);
    dialog.setAttribute('data-closing','');
    const finish=()=>{
      if(closing.get(dialog)!==exit)return;
      closing.delete(dialog);
      dialog.removeAttribute('data-closing');
      exit.cancel();
      if(dialog.open)dialog.close();
    };
    exit.finished.then(finish,finish);
  }
  // The account form has its own cancel guard while a request is pending.
  // Register after it, so Escape and backdrop clicks respect that guard.
  function cancel(event){
    if(event.defaultPrevented)return;
    event.preventDefault();
    dismiss(event.target);
  }
  for(const id of ['account-dialog','notifications'])by(id).addEventListener('cancel',cancel);
  document.addEventListener('cancel',event=>{
    if(event.target.matches?.('dialog.dk-agreement'))cancel(event);
  },true);
  const outside=(dialog,event)=>{
    const r=dialog.getBoundingClientRect();
    return event.clientX<r.left||event.clientX>=r.right||event.clientY<r.top||event.clientY>=r.bottom;
  };
  let pressedInside=null;
  document.addEventListener('pointerdown',event=>{
    const dialog=event.target.closest(selector);
    pressedInside=dialog&&!outside(dialog,event)?dialog:null;
  },true);
  document.addEventListener('click',event=>{
    const dialog=event.target.closest(selector);
    if(!dialog?.open)return;
    const backdrop=event.target===dialog&&outside(dialog,event);
    const closeButton=event.target.closest('.close-dialog,.dk-agreement>.dk-between>.dk-link');
    if(!backdrop&&!closeButton&&!closing.has(dialog))return;
    event.preventDefault();
    event.stopPropagation();
    // Releasing a selection outside the document is not a backdrop click.
    if(backdrop&&pressedInside===dialog)return;
    dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
  },true);
}
setupDismissals();

// This block has no network calls. The original form, the order list, the
// manager channel and their listeners stay mounted even while switching layouts.
const page=by('chat-page');
const interior=by('chat-interior');
if(!page||!interior||!by('welcome')||!by('send')) return;
const copy={
  ru:['Найти исполнителя','Отправить','Сказать голосом','Остановить','Дизайн'],
  en:['Find a provider','Send','Dictate','Stop','Design'],
  de:['Anbieter finden','Senden','Diktieren','Stopp','Design'],
  es:['Buscar proveedor','Enviar','Dictar','Detener','Diseño'],
  fr:['Trouver un prestataire','Envoyer','Dicter','Arrêter','Design']
};
const introductions={
  ru:'Опишите задачу. Помощник подберёт исполнителя для вашего бизнеса.',
  en:'Describe your task. The assistant will help you find a provider for your business.',
  de:'Beschreiben Sie Ihre Aufgabe. Der Assistent findet einen passenden Anbieter für Ihr Unternehmen.',
  fr:'Décrivez votre besoin. L’assistant trouvera un prestataire pour votre entreprise.',
  es:'Describa su tarea. El asistente le ayudará a encontrar un proveedor para su empresa.'
};
const toolbar={
  ru:['Перейти к содержанию','Уведомления','Личный кабинет','Сменить дизайн','Дизайн сайта','Закрыть выбор дизайна'],
  en:['Skip to content','Notifications','My account','Change design','Site design','Close design menu'],
  de:['Zum Inhalt','Benachrichtigungen','Mein Konto','Design ändern','Website-Design','Designmenü schließen'],
  fr:['Aller au contenu','Notifications','Mon compte','Changer de thème','Thème du site','Fermer le menu des thèmes'],
  es:['Ir al contenido','Notificaciones','Mi cuenta','Cambiar diseño','Diseño del sitio','Cerrar el menú de diseño']
};
const themes={
  ru:options.map(([,title,description])=>[title,description]),
  en:[['Flow','Start with your task'],['Desktop','Orders, chat and brief side by side'],['Examples first','Choose a similar situation'],
    ['Conversation','Focus on typing or dictation'],['Large text','Larger text and buttons'],['Classic','Light theme']],
  de:[['Fokus','Ihre Aufgabe im Mittelpunkt'],['Schreibtisch','Aufträge, Chat und Aufgabenbeschreibung nebeneinander'],['Beispiele zuerst','Mit einer ähnlichen Situation beginnen'],
    ['Gespräch','Schreiben oder diktieren'],['Großschrift','Größere Schrift und Schaltflächen'],['Klassisch','Helles Design']],
  fr:[['Essentiel','Votre tâche au centre'],['Bureau','Commandes, chat et cahier des charges côte à côte'],['Exemples d’abord','Choisissez une situation similaire'],
    ['Conversation','Écrivez ou dictez votre demande'],['Grand texte','Texte et boutons agrandis'],['Classique','Thème clair']],
  es:[['Enfoque','Su tarea en el centro'],['Escritorio','Pedidos, chat y requisitos en paralelo'],['Ejemplos primero','Elija una situación similar'],
    ['Conversación','Escriba o dicte su solicitud'],['Texto grande','Texto y botones más grandes'],['Clásico','Tema claro']]
};
// The directory and the account dialogs use their own Russian copy. Keep the
// document language in sync with the current page for assistive technology.
for(const id of ['notifications','account-dialog','brief-reader'])by(id)?.setAttribute('lang','ru');
let toolbarLanguage;
function localizeToolbar(lang){
  root.lang=page.hidden?'ru':lang;
  if(state?.site)document.title=by('page-title').textContent+' · '+state.site.brandTitle;
  const [skip,notice,account,change,title,dismiss]=toolbar[lang];
  const i=options.findIndex(([id])=>id===mode);
  open.setAttribute('aria-label',title+' · '+themes[lang][i][0]);
  if(toolbarLanguage===lang)return;
  toolbarLanguage=lang;
  controls.lang=menu.lang=lang;
  document.querySelector('.skip').textContent=skip;
  for(const [el,label] of [[by('notice-open'),notice],[by('account-trigger'),account]]){
    el.title=label;el.setAttribute('aria-label',label);
  }
  open.title=change;
  openLabel.textContent=copy[lang][4];
  menuTitle.textContent=title;
  close.setAttribute('aria-label',dismiss);
  picks.forEach((item,index)=>{
    const [name,description]=themes[lang][index];
    item.querySelector('b').textContent=name;
    item.querySelector('small').textContent=description;
  });
}
const figure=node('div','flow-wave');
figure.setAttribute('aria-hidden','true');
const wave=node('canvas','flow-weave');
const from=node('span','link-from');
const to=node('span','link-to');
figure.append(wave,from,to);
const hero=document.querySelector('.hero');
hero.before(figure);
const welcome=by('welcome');
const question=node('h1','flow-question');
question.id='flow-question';
welcome.append(question);
const lead=node('p','flow-lead');
by('hero-text').after(lead);
const sendText=node('span','flow-label'), micText=node('span','flow-label'), stopText=node('span','flow-label flow-stop');
by('send').prepend(sendText);
by('dictate').append(micText,stopText);
by('choices-wrap').setAttribute('role','group');
by('choices-wrap').setAttribute('aria-labelledby','choices-label');
// The same chat, review and results elements now share one scroll port. The
// underlying client can keep using scrollIntoView for a result or an error.
const results=by('results'),handoff=by('handoff');
const thread=node('div','flow-thread');
thread.id='flow-thread';
while(interior.firstElementChild&&interior.firstElementChild!==results)
  thread.append(interior.firstElementChild);
interior.prepend(thread);
const range=node('div','flow-range');
range.setAttribute('role','group');
const toChat=button('flow-segment'),toResult=button('flow-segment');
const chatName=node('span',''),resultName=node('span','');
toChat.append(symbol('chat-left-text'),chatName);
toResult.append(symbol('collection'),resultName);
toChat.setAttribute('aria-controls',thread.id);
range.append(toChat,toResult);
page.querySelector('.locale-selector').before(range);
const phrases={
  ru:['Заказчик','Исполнитель','Чат','Подбор','Заявка','Перейти к разделу'],
  en:['Client','Provider','Chat','Matches','Request','Go to section'],
  de:['Auftraggeber','Anbieter','Chat','Auswahl','Anfrage','Zum Abschnitt'],
  es:['Cliente','Proveedor','Chat','Resultados','Solicitud','Ir a la sección'],
  fr:['Client','Prestataire','Chat','Sélection','Demande','Voir la section']
};
const target=()=>handoff.childElementCount?handoff:results;
const framed=matchMedia('(min-width:861px) and (min-height:500px)');
let showing=false,lastPanel;
function syncRange(){
  if(!root.classList.contains('flow-work')||!framed.matches||range.hidden)return;
  const away=interior.scrollTop>Math.max(1,thread.offsetHeight*.47);
  if(showing===away&&toChat.hasAttribute('aria-pressed'))return;
  showing=away;
  toChat.setAttribute('aria-pressed',String(!away));
  toResult.setAttribute('aria-pressed',String(away));
}
function visit(panel){
  if(panel!==thread&&!panel.childElementCount)return;
  const top=panel.getBoundingClientRect().top-interior.getBoundingClientRect().top+interior.scrollTop;
  interior.scrollTop=Math.max(0,top);
  syncRange();
}
toChat.addEventListener('click',()=>movement.navigate(thread));
toResult.addEventListener('click',()=>movement.navigate(target()));
interior.addEventListener('scroll',syncRange,{passive:true});
// Keep the full explanation beside the estimates. The classic design uses
// the original expanded markup, including the original heading and paragraphs.
function showAnalysis(){
  const section=results.querySelector('.task-analysis');
  if(!section)return;
  const details=section.querySelector('.flow-analysis');
  if(mode==='classic'){
    if(details){
      const summary=details.querySelector('summary');
      summary.replaceWith(summary.querySelector('h4'));
      section.replaceChildren(...details.childNodes);
    }
    return;
  }
  if(details)return;
  const title=section.querySelector('h4');
  if(!title)return;
  const fold=node('details','flow-analysis'),summary=node('summary','');
  summary.append(title,symbol('chevron-down'));
  fold.append(summary,...section.childNodes);
  section.append(fold);
}
function showSections(){
  showAnalysis();
  const labels=phrases[page.lang]||phrases.ru;
  const panel=target();
  range.hidden=!panel.childElementCount;
  if(range.hidden){lastPanel=null;return}
  toResult.setAttribute('aria-controls',panel.id);
  range.setAttribute('aria-label',labels[5]);
  chatName.textContent=labels[2];resultName.textContent=labels[panel===results?3:4];
  // A review opened from a result must be readable from its first line, even
  // if the previous company card was near the end of a long recommendation list.
  if(lastPanel!==panel&&framed.matches&&root.classList.contains('flow-work')&&
      (panel===handoff||lastPanel===handoff))visit(panel);
  lastPanel=panel;
  syncRange();
}
const lists=new MutationObserver(showSections);
lists.observe(results,{childList:true});
lists.observe(handoff,{childList:true});
framed.addEventListener('change',()=>{if(framed.matches&&showing)visit(target());else syncRange()});
// Size the chat from its actual location on phones. A long result or a
// document stays in the normal scroll flow, directly after the composer.
const message=by('message');
let priorHint;
function narrowHint(){
  const short=mode!=='classic'&&root.classList.contains('flow-work')&&innerWidth<=650&&innerHeight<=745&&page.lang==='ru';
  if(message.placeholder!=='Ваш ответ…')priorHint=message.placeholder;
  if(short&&typeof tr==='function'&&[tr('type'),tr('follow')].includes(message.placeholder))message.placeholder='Ваш ответ…';
  else if(!short&&priorHint&&message.placeholder==='Ваш ответ…')message.placeholder=priorHint;
}
new MutationObserver(narrowHint).observe(message,{attributes:true,attributeFilter:['placeholder']});
function sizeMobileThread(){
  narrowHint();
  if(framed.matches||!root.classList.contains('flow-work')||innerWidth>860||innerHeight<560){
    thread.style.removeProperty('--chat-offset');return;
  }
  const top=Math.max(0,Math.ceil(thread.getBoundingClientRect().top+scrollY));
  const value=top+'px';
  if(thread.style.getPropertyValue('--chat-offset')!==value)thread.style.setProperty('--chat-offset',value);
}
if(window.ResizeObserver){
  // Re-measuring the chat changes its own height. Coalesce layout writes
  // outside the observer notification pass, especially on mobile WebKit.
  let resizeFrame=0;
  const mobileSize=new ResizeObserver(()=>{
    if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{
      resizeFrame=0;sizeMobileThread();
    });
  });
  for(const block of [document.querySelector('.topbar'),figure,hero,page.querySelector('.route'),page.querySelector('.panel-head'),interior])
    if(block)mobileSize.observe(block);
}
window.addEventListener('resize',sizeMobileThread,{passive:true});
const movement=flowMotion();
function refresh(){
  const waiting=movement.pending();
  const landing=!waiting&&!page.hidden&&!page.classList.contains('dk-active')&&!by('composer').hidden&&!welcome.hidden;
  // Also cover the classic theme. Keep individual links (including signing)
  // under the application's own availability rules.
  root.toggleAttribute('data-start',landing);
  const lang=copy[page.lang]?page.lang:'ru';
  localizeToolbar(lang);
  const words=copy[lang];
  const active=mode!=='classic';
  const names=phrases[lang]||phrases.ru;
  from.textContent=names[0];to.textContent=names[1];
  const original=by('welcome').querySelector('h3').textContent;
  const predefined=lang==='ru'&&original==='Что хочется упростить в работе?';
  const labels=['','Что хотите упростить?','С чего начнём?','Что у вас происходит?','Расскажите о задаче','С чем вам помочь?'];
  const head=active&&landing&&mode!=='2';
  // Reuse the existing welcome region. Restore it to the conversation when it
  // is needed there, including before showing the light client.
  if(head&&welcome.parentNode!==hero)hero.prepend(welcome);
  else if(!head&&welcome.parentNode===hero)by('log').prepend(welcome);
  hero.setAttribute('aria-labelledby',head?question.id:'page-title');
  question.textContent=predefined?labels[mode]||original:original;
  question.lang=lang;
  const custom=typeof state!=='undefined'&&state?.site?.brandSub&&typeof heroDefaults!=='undefined'&&state.site.brandSub!==heroDefaults.brandSub;
  const defaultLead=state?.site?.brandMeta===heroDefaults.brandMeta;
  const prompts={
    3:'Выберите похожую ситуацию или напишите о своей задаче. Помощник подберёт исполнителя.',
    4:'Напишите или продиктуйте, с чем нужна помощь. Помощник уточнит детали и найдёт исполнителя.',
    5:'Напишите или скажите, что нужно сделать. Я помогу найти исполнителя.'
  };
  lead.textContent=state?.localRehearsal&&landing
    ? state.cloudReady ? 'Yandex AI Studio · Сообщения обрабатываются в облаке. Письма и оплата отключены.'
    : 'Локальное демо без писем и оплаты. Выберите «Теряем заявки» и следуйте золотой рамке.'
    : (lang==='ru'&&prompts[mode])||introductions[lang];
  root.classList.toggle('flow-plain',landing&&defaultLead);
  root.classList.toggle('flow-custom',Boolean(active&&head&&custom));
  root.classList.toggle('flow-meta',Boolean(active&&!landing&&!page.hidden&&(custom||
    (typeof state!=='undefined'&&state?.site?.brandMeta&&state.site.brandMeta!==heroDefaults.brandMeta))));
  root.classList.toggle('flow-start',active&&landing);
  root.classList.toggle('flow-catalog',active&&page.hidden);
  root.classList.toggle('flow-work',active&&!page.hidden&&!landing);
  showSections();
  root.classList.toggle('flow-compact',active&&landing&&['1','4','5'].includes(mode));
  sendText.textContent=words[landing?0:1];
  micText.textContent=words[2];stopText.textContent=words[3];
  // The actual form and dispatch semantics are controlled by app.js.
  const label=active?sendText.textContent:(typeof tr==='function'&&tr('send')!=='send'?tr('send'):'Отправить сообщение');
  by('send').title=label;by('send').setAttribute('aria-label',label);
  sizeMobileThread();
  movement.sync();
}
const observer=new MutationObserver(refresh);
observer.observe(interior,{attributes:true,attributeFilter:['class']});
observer.observe(page,{attributes:true,attributeFilter:['class','hidden','lang']});
observer.observe(by('steps'),{subtree:true,attributes:true,attributeFilter:['aria-current','class']});
for(const id of ['composer','welcome','typing'])observer.observe(by(id),{attributes:true,attributeFilter:['hidden']});
observer.observe(by('choices'),{childList:true});
observer.observe(welcome.querySelector('h3'),{childList:true});
// The rail is created by DealDesk after boot. An empty order is just a
// placeholder. Retain the trash link after archiving the last real order,
// without leaking the previous account's layout through logout.
const railWatch=new MutationObserver(()=>{
  const rail=by('dk-rail');
  if(!rail)return;
  railWatch.disconnect();
  // An empty active list can also mean every order was archived. Leave a
  // way back through account history after a reload. Reuse the current
  // account's trash action instead of loading or storing any archive data.
  const trash=button('text-link flow-trash');
  trash.append(symbol('trash3'),' Корзина заказов');
  by('history-more').after(trash);
  let owner,hadOrders=false,openingTrash=false;
  trash.addEventListener('click',()=>{
    const action=rail.querySelector('.project-foot button');
    if(!action)return;
    by('account-dialog').close();
    openingTrash=true;
    action.click();
  });
  const updateHistory=()=>{
    const account=state?.account?.email;
    if(owner!==account){owner=account;hadOrders=openingTrash=false}
    const listed=Boolean(rail.querySelector('.project-item'));
    const inTrash=Boolean(rail.querySelector('.project-foot .bi-arrow-left'));
    const empty=Boolean(rail.querySelector('.project-empty'))&&!listed;
    trash.hidden=!empty;
    if(listed)hadOrders=true;
    page.classList.toggle('flow-history',listed||inTrash);
    page.classList.toggle('flow-archive',hadOrders&&empty);
    if(openingTrash&&inTrash)rail.querySelector('.project-main,.project-foot button')?.focus();
    openingTrash=false;
  };
  new MutationObserver(updateHistory).observe(rail,{childList:true});
  updateHistory();
});
railWatch.observe(page,{childList:true});
choose(initial());

})();
