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
    $('page-title').textContent='Каталог участников';
    $('hero-text').textContent='Компетенции компаний Краснодарского края из открытых разделов членства АЦРКК.';
    for (const [id] of heroFields) $(id).removeAttribute('lang');
    return;
  }
  for (const [id,field,key] of heroFields) {
    const node=$(id);
    const value=state?.site?.[field] ?? heroDefaults[field];
    if (value===heroDefaults[field] && translations[key]) {
      node.textContent=tr(key);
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
  document.querySelector('.brief-head h2').replaceChildren(art('file'),' '+(language==='ru'?'Что уже знаем':tr('title')));
  $('brief-empty').textContent=tr('briefEmpty');
  $('send').title=tr('send');$('send').setAttribute('aria-label',tr('send'));
  $('message').setAttribute('aria-label',tr(state.stage==='results'?'follow':'type'));
  $('early').replaceChildren(tr('match')+' ',icon('arrow-right'));
  $('match-in-chat').replaceChildren(tr('showCompanies')+' ',icon('arrow-right'));
  $('match-ready-text').textContent=tr('matchReady');
  $('typing-label').textContent=tr('typing');
  $('copy-brief').replaceChildren(art('copy'),' '+tr('copy'));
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
  for(const field of Object.keys(state.labels)) {
    const label=el('label','',tr(field));
    const input=el(field==='problem'||field==='goal'?'textarea':'input');
    if (input.tagName==='TEXTAREA') input.rows=4;
    input.name=field;input.value=state.brief[field]||'';input.maxLength=1800;
    input.required=field==='problem';input.placeholder=tr('unknown');
    label.append(input);form.append(label);
  }
  const submit=el('button','primary wide',tr('save'));
  submit.type='submit';form.append(submit);
  $('editor').showModal();
}
$('edit-fields').addEventListener('submit',async e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target));
  const size=Object.entries(data).reduce((n,[k,v])=>n+tr(k).length+(v.trim()||tr('unknown')).length+4,tr('title').length+1);
  const input=e.target.elements.problem;
  input.setCustomValidity(!data.problem.trim()?tr('askproblem'):size>1800?size+' / 1800':'');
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
    mark.textContent=({m5:'ВА',m9:'ПКИ',m13:'ЭТ'})[company.id] || company.name.slice(0,2).toUpperCase();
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
  const response = await fetch(path, data === undefined ? {cache: 'no-store'} : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...data,chatId:state?.chatId}),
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
  if (value) dictation.abort();
  $('new').disabled = value || !state?.revision;
  $('account-trigger').disabled = $('history-shortcut').disabled = value || !state;
  $('early').disabled = $('match-in-chat').disabled = value;
  $('copy-brief').disabled = value;
  for (const control of document.querySelectorAll('#choices button,#results button,#handoff button')) control.disabled = value;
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
      try { state = await request('/api/session'); selected = null; $('message').value=''; render(); } catch {}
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
    const updated = await request('/api/turn', {action,text,brief,language,dialogue:'guided',channel:speech?'voice':'text',chatId:state.chatId,revision:state.revision,requestId:crypto.randomUUID()});
    const revised=action==='consult' && JSON.stringify(updated.brief)!==JSON.stringify(state.brief);
    dictated='';dictatedLang='';
    const now=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    updated.messages.forEach((m,i)=>{m.time=state.messages[i]?.time || (i>=state.messages.length?now:'')});
    state = updated;
    selected = null;
    callRequested=false;
    if(action==='consult' && state.offerCall && state.matches.some(c=>c.id===state.offerCall)){
      selected=state.offerCall;
      callRequested=true;
    }
    if (action === 'say' || action === 'consult') $('message').value = '';
    render();
    if(selected)$('handoff').scrollIntoView({block:'start'});
    else if (state.stage==='results' && (!['consult','pilot'].includes(action) || revised) && (state.matches.length || state.market)) $('results').scrollIntoView({block: 'start'});
    else if (action==='consult' || action==='pilot' || state.stage==='results') $('log').scrollIntoView({block:'nearest'});
    else if (action === 'refine') requestAnimationFrame(() => $('message').focus({preventScroll: true}));
  }, tr('working'), typing);
}
function renderMessages() {
  const initial = state.messages.length === 0;
  $('welcome').hidden = !initial;
  const nodes = state.messages.map((m,i) => {
    const p = el('p', 'bubble ' + m.role, m.text);
    p.setAttribute('aria-label', tr(m.role==='user'?'chatUser':'chatAssistant')+'. '+m.text);
    const line=el('div','chat-line '+m.role);
    line.append(p);
    const meta=el('small','stamp');
    meta.append(art('tick'));
    if(m.time)meta.append(document.createTextNode(m.time));
    line.append(meta);
    return line;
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
  if (state.stage === 'results' && !selected) {
    $('choices-label').textContent = tr('more');
    $('choices-wrap').hidden = false;
    if (state.matches.length || state.market) {
      if(chatLanguage()==='ru' && state.offerCall==='choose'){
        for(const c of state.matches)choices.append(button(c.name,'choice',()=>selectCompany(c.id,true)));
      }else if(chatLanguage()==='ru' && state.matches.length===1 && !state.market?.priority){
        choices.append(button('Попросить перезвонить','choice',()=>selectCompany(state.matches[0].id,true)));
      }
      if(state.matches.length && !state.market?.priority)choices.append(button(tr('pilot'), 'choice', () => turn('pilot')));
      choices.append(button(tr('askVendor'), 'choice', () => turn('consult',tr('askVendor'))));
    }
    if(chatLanguage()!=='ru') choices.append(button(tr('copy'), 'choice', copyBrief));
    $('choices-wrap').hidden=!choices.childElementCount;
  }
  requestAnimationFrame(() => { $('log').scrollTop = $('log').scrollHeight; });
}
function renderSidebar() {
  const step = selected || state.receipts.length ? 2 : state.stage === 'results' ? 1 : 0;
  [...$('steps').children].forEach((li, index) => {
    const done = index < step || (index === 2 && state.receipts.some(r => r.status === 'accepted'));
    li.classList.toggle('done', done);
    li.classList.toggle('current', index === step && !done);
    const mark = li.querySelector('.step-no');
    if (done) mark.replaceChildren(art('done'));
    else mark.textContent = String(index + 1);
    if (index === step) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  const values = Object.entries(state.labels).filter(([key]) => state.brief[key] && state.brief[key]!==tr('unknown') && state.brief[key]!=='Уточним с исполнителем');
  $('brief-count').hidden=chatLanguage()==='ru';
  $('brief-empty').hidden = values.length > 0;
  $('brief-count').textContent = values.length + ' / ' + Object.keys(state.labels).length;
  $('brief-fields').replaceChildren(...values.map(([key, label]) => {
    const item = el('div');
    item.append(el('dt', '', tr(key)), el('dd', '', state.brief[key]));
    return item;
  }));
  $('early').hidden = !state.canMatch || state.stage !== 'intake';
  $('copy-brief').hidden = $('edit-brief').hidden = !state.canMatch;
}
async function copyBrief() {
  const content = [tr('title'), '',
    ...Object.entries(state.labels).map(([field]) => tr(field)+' — '+(state.brief[field]||tr('unknown')).replace(/\s+/gu,' ')),
    ...(state.requested.length ? [tr('topics')+' — '+state.requested.join(', ')] : []),
  ].join('\n');
  try { await navigator.clipboard.writeText(content); feedback(tr('copied')); }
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
function renderResults() {
  const results = $('results');
  results.replaceChildren();
  $('handoff').replaceChildren();
  $('composer').hidden = Boolean(selected);
  $('message').placeholder = tr(state.stage==='results'?'follow':'type');
  if (state.stage !== 'results') return;
  const language=chatLanguage();
  const matches=language===state.language ? state.matches : state.matches.map(match=>localizeMatch(match,language,tr));
  const chosen = matches.find(m => m.id === selected);
  if (chosen) { renderHandoff(chosen); return; }
  const market=language==='ru' && state.market;
  const head = el('div', 'results-head');
  head.append(el('h3', '', language==='ru' && !matches.length && !market ? 'Уточним задачу' : tr('ready')), button(tr('refine'), 'secondary', () => turn('refine')));
  results.append(head);
  if (market?.priority)results.append(marketResults(market));
  if (market && matches.length) results.append(el('h4','member-heading',market.priority?'Участники АЦРКК · смежные услуги':'Участники АЦРКК'));
  if (!matches.length && !market) {
    const empty = el('div', 'empty-results');
    empty.append(el('p', '', language==='ru' ? 'Пока нет подтверждённого совпадения. Напишите уточнение прямо в чат, и я проверю ещё раз.' : tr('nomatch')));
    const browse = el('a', 'text-link', tr('browse')+' →'); browse.href = '#catalog';
    empty.append(browse); results.append(empty);
    if (language === 'ru') results.append(marketDirectoryLink());
    return;
  }
  for (const [i, match] of matches.entries()) {
    const card = el('article', i === 0 && !market?.priority ? 'result first' : 'result');
    const top = el('div', 'result-head');
    const fit = el('div','fit fit-'+match.fitLevel);
    fit.append(el('span','fit-label',market?.priority ? 'По общим критериям' : match.fitLabel || tr('matchScore')));
    if (Number.isFinite(match.score)) {
      const score = el('strong', 'score', match.score + '%');
      score.setAttribute('aria-label', tr('matchScore') + ' ' + match.score + '%');
      fit.append(score);
    }
    const site=companyLink(match,'match-link');
    const name=el('h4','',match.name);
    if (site.tagName==='A') name.append(' ',icon('arrow-up-right'));
    else name.append(el('small','',tr('missing')));
    site.append(companyMark(match),name);
    top.append(site,fit);
    card.append(top,el('p','plain-summary',match.plainSummary || match.summary || match.task));
    const directions = match.whyList || match.criteria.filter(c=>c.id && (c.met || c.partial)).map(c=>c.label);
    if (directions.length) {
      const list=el('ul','match-directions');
      list.append(...directions.map(text=>el('li','',text)));
      card.append(list);
    }
    if (match.verifyPoints?.length) {
      const call=el('div','verify-points');
      const list=el('ul');
      list.append(...match.verifyPoints.map(text=>el('li','',text)));
      call.append(el('h5','',tr('callTitle')),list);
      card.append(call);
    }
    card.append(detailsFor(match));
    const actions = el('div', 'actions');
    const receipt = state.receipts.find(r => r.company === match.id);
    const choose = button(receipt ? tr('status') : tr('choose'), i === 0 ? 'primary' : 'secondary', () => selectCompany(match.id));
    choose.append(icon('arrow-right'));
    actions.append(choose);
    if(language==='ru' && !receipt)actions.append(button('Попросить перезвонить','secondary',()=>selectCompany(match.id,true)));
    card.append(actions); results.append(card);
  }
  if (market && !market.priority)results.append(marketResults(market));
  if (language === 'ru') results.append(marketDirectoryLink());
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
  const agreement=callRequested?'Разрешаю передать описание задачи, имя и телефон для обратного звонка':tr('share');
  consent.append(check,el('span','',agreement+' — '+[state.inbox?tr('coordinator'):'',match.name].filter(Boolean).join(', ')+'.'));
  const submit = el('button','primary',callRequested?'Попросить перезвонить':tr(state.mailReady&&match.email?'direct':state.inbox?'leave':'queueLead'));
  submit.type = 'submit'; submit.append(icon('arrow-up-right'));
  const action = el('div', 'actions span-all'); action.append(submit); form.append(consent, action);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    run(async () => {
      state = await request('/api/leads', {companyId: match.id, revision: state.revision,
        contactMethod:callRequested?'phone':'email',name: data.get('name'), email: data.get('email'), phone: data.get('phone'), consent: check.checked});
      render();
    }, 'Сохраняю заявку…');
  });
  box.append(form); $('handoff').append(box);
}
function render() {
  if (state.site) {
    const site = state.site;
    $('brand-title').textContent = site.brandTitle;
    $('footer-title').textContent = [site.brandTitle, site.associationContact].filter(Boolean).join(' · ');
    $('welcome').querySelector('h3').textContent = site.welcomeTitle;
    document.title = site.brandSub + ' · ' + site.brandTitle;
  }
  $('mode').classList.toggle('live', state.mode === 'yandex' || state.mode === 'script');
  updateLanguage(); renderMessages(); renderSidebar(); renderResults(); cabinet.refresh(); lock(busy); updateRail();
}
function renderDirectory() {
  const query = $('catalog-search').value.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
  const companies = directory.companies.filter(c => [c.name, c.task, c.group, ...c.industries, ...c.skills]
    .join(' ').toLocaleLowerCase('ru').replaceAll('ё', 'е').includes(query));
  $('catalog-count').textContent = 'Найдено ' + companies.length + ' из ' + directory.info.memberCount;
  $('catalog-list').replaceChildren(...companies.map(c => {
    const url=c.hasWebsite && webUrl(c.profileUrl);
    const card=companyLink(c,'catalog-card',url);
    const header=el('div','logo-row');
    header.append(companyMark(c));
    if (url) header.append(icon('arrow-up-right','external-arrow'));
    const address=url ? url.hostname.replace(/^www\./,'') : 'Сайт не подтверждён';
    const domain=el('span','company-domain',address);
    domain.prepend(icon(url ? 'globe2' : 'info-circle'));
    card.append(header,el('span','group-label',c.group),el('h3','',c.name),el('p','',c.task),domain);
    return card;
  }));
  if (!companies.length) $('catalog-list').append(el('p', '', 'Попробуйте другое название или вид услуги.'));
}
async function navigate() {
  closePanels();
  const catalog = location.hash === '#catalog';
  $('chat-page').hidden = catalog; $('catalog-page').hidden = !catalog;
  $('nav-chat').removeAttribute('aria-current'); $('nav-catalog').removeAttribute('aria-current');
  $(catalog ? 'nav-catalog' : 'nav-chat').setAttribute('aria-current', 'page');
  renderHero();
  if (catalog) {
    try { directory = await request('/api/catalog'); renderDirectory(); }
    catch { $('catalog-count').textContent = 'Не удалось загрузить каталог. Обновите страницу.'; }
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
const dictation=setupDictation({mic:$('dictate'),options:$('speech-options'),offline:$('offline-mic'),chooseSpeechLanguage,
  lang:chatLanguage,t:tr,feedback,insert:insertDraft,available:()=>Boolean(state?.speechReady)});
$('composer').addEventListener('submit', event => {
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
  run(async () => { state = await request('/api/new', {}); selected = null; $('message').value = ''; render(); });
});
$('catalog-search').addEventListener('input', () => { if (directory) renderDirectory(); });
window.addEventListener('hashchange', navigate);
const cabinet = setupAccount();
async function start() {
  await navigate();
  try {
    const [session,strings,matchCopy]=await Promise.all([
      request('/api/session'),request('/messages.json?v=16'),import('/match-copy.js?v=14'),
    ]);
    state=session;
    translations=strings;
    localizeMatch=matchCopy.localizeMatch;
    selected = state.receipts.at(-1)?.company || null; render();
  }
  catch { feedback('Не удалось открыть диалог. Проверьте соединение и обновите страницу.', true); }
}

function art(name){return $('artwork').content.querySelector('.'+name).cloneNode(true)}
let railIndex=0, items=[], moreChats=false;
function closePanels(){
 document.body.classList.remove('rail-open','brief-open');
 $('veil').hidden=true;
 document.querySelector('.chat-menu').open=false;
}
const isMobile=()=>matchMedia('(max-width:980px)').matches;
function togglePanel(name){
 const open=document.body.classList.contains(name);
 closePanels();
 if(!open){document.body.classList.add(name);$('veil').hidden=false}
}
$('rail-toggle').onclick=()=>isMobile()?togglePanel('rail-open'):document.body.classList.toggle('collapsed');
$('mobile-brief').onclick=()=>togglePanel('brief-open');
$('veil').onclick=closePanels;
document.addEventListener('keydown',e=>{if(e.key==='Escape')closePanels()});
document.addEventListener('click',e=>{if(!e.target.closest('.chat-menu'))document.querySelector('.chat-menu').open=false});
window.addEventListener('resize',()=>{if(!isMobile())closePanels()});
$('open-profile').onclick=()=>{closePanels();cabinet.open(state?.account.guest?'login':'home')};
$('view-chats').onclick=()=>{closePanels();cabinet.open()};
$('find-chat').oninput=paintChats;
$('alerts').onclick=()=>{
 if(!state)return;
 const lines=state.receipts.map(r=>(state.matches.find(m=>m.id===r.company)?.name||'Заявка')+' · '+(r.status==='accepted'?'Заявка принята':'Статус заявки уточняется'));
 if(state.stage==='results')lines.push('Подбор завершён. Откройте чат, чтобы посмотреть результат.');
 $('notices').replaceChildren(...(lines.length?lines:['Новых уведомлений в этом чате нет.']).map(s=>el('p','',s)));
 $('notifications').showModal();$('badge').hidden=true;
};
function paintChats(){
 if(!state)return;
 const q=$('find-chat').value.trim().toLowerCase(),list=$('recent');
 list.replaceChildren();
 const current=items.find(m=>m.id===state.chatId);
 const rows=[{id:state.chatId,revision:state.revision,title:state.requested?.[0]||current?.title||state.brief.problem||state.messages[0]?.text||'Новый чат'},...items.filter(m=>m.id!==state.chatId)];
 for(const row of rows.filter(r=>r.title.toLowerCase().includes(q))){
  const b=button(row.title,'plain recent-row',()=>{
   if(busy)return;
   closePanels();
   if(location.hash==='#catalog')location.hash='chat';
   if(row.id!==state.chatId)cabinet.go(row.id);
   else $('message').focus({preventScroll:true});
  });
  b.title=row.title;
  if(row.id===state.chatId)b.setAttribute('aria-current','page');
  list.append(chatRow(b,row));
 }
 if(!list.children.length)list.append(el('p','rail-note','Ничего не найдено'));
 if(moreChats)list.append(button('Показать ещё','plain rail-note',()=>fetchChats(items.length)));
}
const deleteDialog=$('delete-chat');
let deletion=null;
function chatRow(openButton,item){
 const wrap=el('div','chat-row');
 wrap.append(openButton);
 if(!item.revision)return wrap;
 const trash=button('','plain trash-chat',()=>{
   if(busy||deleteDialog.open)return;
   deletion=item;
   $('delete-name').textContent=item.title;
   $('delete-error').hidden=true;
   deleteDialog.showModal();
 });
 trash.title='Удалить чат';
 trash.setAttribute('aria-label','Удалить чат «'+item.title+'»');
 trash.append(icon('trash3'));
 wrap.append(trash);
 return wrap;
}
$('cancel-delete').onclick=()=>deleteDialog.close();
deleteDialog.oncancel=e=>{if($('confirm-delete').disabled)e.preventDefault()};
deleteDialog.onclose=()=>{deletion=null};
$('confirm-delete').onclick=async()=>{
 if(!deletion||busy)return;
 const {id,revision}=deletion;
 $('cancel-delete').disabled=$('confirm-delete').disabled=true;
 lock(true);
 try{
   const next=await request('/api/account/delete-chat',{id,revision});
   if(id===state.chatId){
     state=next;
     selected=null;
     callRequested=false;
     dictated=dictatedLang=$('message').value='';
     feedback();
     render();
     document.querySelector('.conversation').scrollTop=0;
   }else{
     state.account=next.account;
     items=items.filter(item=>item.id!==id);
     paintChats();
     fetchChats();
   }
   deleteDialog.close();
   cabinet.reloadHistory();
 }catch(error){
   $('delete-error').textContent=error.message==='Failed to fetch'?tr('connectionLost'):error.message;
   $('delete-error').hidden=false;
 }finally{
   $('cancel-delete').disabled=$('confirm-delete').disabled=false;
   lock(false);
 }
};
async function fetchChats(offset=0){
 const seq=++railIndex;
 try{
  const result=await request('/api/account/history?offset='+offset);
  if(seq!==railIndex)return;
  items=offset?[...items,...result.items]:result.items;
  moreChats=result.more;
  paintChats();
 }catch{if(seq===railIndex)$('recent').append(button('Обновить историю','plain rail-note',()=>fetchChats()))}
}
function updateRail(){
 const user=state.account;
 $('who').textContent=user.name||user.email||'Гостевой профиль';
 $('mail').textContent=user.guest?'Войти в аккаунт':user.email;
 $('badge').hidden=!state.receipts.length;
 $('badge').textContent=state.receipts.length;
 $('upload-label').textContent=chatLanguage()==='ru'?'Загрузить':tr('attach');
 $('chat-title').textContent=state.requested?.[0] || state.brief.business || (chatLanguage()==='ru'?'Бизнес-ассистент':tr('chat'));
 $('chat-title').title=$('chat-title').textContent;
 const brand=state.site?.brandTitle;
 $('brand-display').textContent=brand && brand!=='Код внедрения'?brand:'Связка';
 document.querySelector('.wordmark').setAttribute('aria-label',$('brand-display').textContent+', открыть чат');
 document.title=$('chat-title').textContent+' · '+$('brand-display').textContent;
 $('find-chat').value='';
 items=[];moreChats=false;paintChats();fetchChats();
 document.body.classList.toggle('results-view',state.stage==='results');
}
$('new').addEventListener('click',()=>{closePanels();location.hash='chat'});
$('nav-catalog').addEventListener('click',closePanels);



start();
