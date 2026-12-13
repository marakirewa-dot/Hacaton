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
function chatLanguage(){
  if(languages.includes($('language').value))return $('language').value;
  if(state?.messages.length)return state.language||'ru';
  const fallback=(navigator.language||'ru').slice(0,2);
  return languages.includes(fallback)?fallback:'ru';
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
function displayChoices() {
  const lang=chatLanguage();
  if(!state.messages.length) {
    const base=lang==='ru'?state.choices:['stock1','voice1','crm1'].map((key,i)=>({
      text:tr(key),label:tr(key),icon:['box-seam','telephone','chat-left-dots'][i],
    }));
    return [...base,...(state.starterExamples || []).map(option=>({...option,label:tr(option.id),text:tr(option.id+'Text')}))];
  }
  if(lang===state.language)return state.choices;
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
  $('brief-next').hidden=!progress||progress.ready||!progress.next;
  $('brief-next').textContent=progress?.next?'Сейчас обсуждаем · '+progress.next.toLowerCase():'';
  $('brief-plan').hidden=!progress?.ready||!state.canMatch||!!state.deal&&!state.deal.closed;
  $('brief-fields').replaceChildren(...values.map(([label, value]) => {
    const item = el('div');
    item.append(el('dt', '', label), el('dd', '', value));
    return item;
  }));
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
$('source-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file || busy) return;
  event.target.value = '';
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
function chooseSpeechLanguage(start) {
  // The text detector has no words to work with before the first recording.
  const menu=$('language');
  if(menu.value!=='auto' || state.messages.length) return start();
  const picker=$('voice-picker');
  if(picker.open)return;
  picker.lang=chatLanguage();
  picker.returnValue='';
  $('voice-title').textContent=tr('voiceTitle');
  picker.querySelector('.close-dialog').setAttribute('aria-label',tr('close'));
  picker.querySelector('form').replaceChildren(...Array.from(menu.options).slice(1).map(option=>{
    const button=el('button','choice',option.textContent);
    button.value=button.lang=option.value;
    button.type='submit';
    return button;
  }));
  picker.addEventListener('close',()=>{
    if(!languages.includes(picker.returnValue)||menu.disabled)return;
    menu.value=picker.returnValue;
    render();
    start();
  },{once:true});
  picker.showModal();
}
const dictation=setupDictation({field:$('message'),mic:$('dictate'),options:$('speech-options'),offline:$('offline-mic'),chooseSpeechLanguage,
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
