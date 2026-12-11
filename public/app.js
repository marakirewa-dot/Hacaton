'use strict';

const $ = id => document.getElementById(id);
let state;
let selected = null;
let busy = false;
let directory;
let translations={},dictated='',dictatedLang='';
const languages=['ru','en','de','fr','es'];
function chatLanguage(){
  if(languages.includes($('language').value))return $('language').value;
  if(state?.messages.length)return state.language||'ru';
  const fallback=(navigator.language||'ru').slice(0,2);
  return languages.includes(fallback)?fallback:'ru';
}
function tr(id) { return translations[id]?.[languages.indexOf(chatLanguage())]||translations[id]?.[0]||id; }
function updateLanguage() {
  const language=chatLanguage();
  $('chat-interior').lang=language;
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
  document.querySelector('.brief-head h2').replaceChildren(icon('file-earmark-text'),' '+(language==='ru'?'Ваш бриф':tr('title')));
  $('brief-empty').textContent=tr('briefEmpty');
  $('send').title=tr('send');$('send').setAttribute('aria-label',tr('send'));
  $('message').setAttribute('aria-label',tr(state.stage==='results'?'follow':'type'));
  $('early').replaceChildren(tr('match')+' ',icon('arrow-right'));
  $('copy-brief').replaceChildren(icon('copy'),' '+tr('copy'));
  $('edit-brief').replaceChildren(icon('pencil'),' '+tr('edit'));
  $('contact-hint').replaceChildren(icon('lock'),' '+tr('hint'));
  $('attach').title='PDF · DOCX · XLSX · TXT · WAV · MP3 · 6 MB · '+(language==='ru'?'аудио до 30 с':'audio ≤ 30 s');
  $('attach').setAttribute('aria-label',tr('attach'));
  if(language!=='ru' && state.mode!=='yandex')$('mode').textContent=tr(state.mode==='fallback'?'fallback':'fast');
  dictation.refresh();
}
function displayChoices() {
  const lang=chatLanguage();
  if(!state.messages.length && lang!=='ru')return ['stock1','voice1','crm1'].map((key,i)=>({text:tr(key),label:tr(key),icon:['box-seam','telephone','chat-left-dots'][i]}));
  if(lang===state.language)return state.choices;
  return state.choices.map(option=>{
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
function link(text, url, className = '') {
  const node = el('a', className, text);
  node.href = url;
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
function companyLink(company, className) {
  if (!company.hasWebsite || !company.profileUrl) return el('div',className+' no-website');
  const node=link('',company.profileUrl,className);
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
  $('early').disabled = value;
  $('copy-brief').disabled = value;
  for (const control of document.querySelectorAll('#choices button,#results button,#handoff button')) control.disabled = value;
  $('chat-interior').setAttribute('aria-busy', String(value));
}
async function run(work, waiting) {
  if (busy) return;
  lock(true);
  feedback(waiting);
  try { await work(); feedback(); }
  catch (error) {
    if (error.status === 409 || error.status === 401) {
      try { state = await request('/api/session'); selected = null; $('message').value=''; render(); } catch {}
    }
    feedback(error.message === 'Failed to fetch' ? 'Связь прервалась. Попробуйте ещё раз.' : error.message, true);
  } finally { lock(false); }
}
async function turn(action, text = '',brief) {
  await run(async () => {
    const speech=Boolean(dictated && text===dictated);
    const language=$('language').value!=='auto' || action==='edit'?chatLanguage():speech?dictatedLang:'auto';
    const updated = await request('/api/turn', {action,text,brief,language,channel:speech?'voice':'text',revision:state.revision,requestId:crypto.randomUUID()});
    dictated='';dictatedLang='';
    state = updated;
    selected = null;
    if (action === 'say' || action === 'consult') $('message').value = '';
    render();
    if (action === 'consult' || action === 'pilot') $('log').scrollIntoView({block:'nearest'});
    else if (state.stage === 'results') $('results').scrollIntoView({block: 'start'});
    else if (action === 'refine') requestAnimationFrame(() => $('message').focus({preventScroll: true}));
  }, chatLanguage()!=='ru'?tr('working'):action === 'pilot' ? 'Готовлю план проверки. Это может занять до 45 секунд…' :
    action === 'consult' ? 'Сверяю ответ с брифом и карточками…' :
    action === 'say' ? 'Разбираю задачу…' : 'Обновляю подбор…');
}
function renderMessages() {
  const initial = state.messages.length === 0;
  $('welcome').hidden = !initial;
  const nodes = state.messages.map(m => {
    const p = el('p', 'bubble ' + m.role, m.text);
    p.setAttribute('aria-label', (m.role === 'user' ? 'Вы. ' : 'Помощник. ') + m.text);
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
  if (state.canMatch && state.stage === 'intake') {
    choices.append(button(tr('match')+' →', 'choice', () => turn('match')));
    $('choices-wrap').hidden = false;
  }
  if (state.stage === 'results' && !selected) {
    $('choices-label').textContent = tr('more');
    $('choices-wrap').hidden = false;
    if (state.matches.length) {
      choices.append(button(tr('pilot'), 'choice', () => turn('pilot')),
        button(tr('askVendor'), 'choice', () => turn('consult',tr('askVendor'))));
    }
    choices.append(button(tr('copy'), 'choice', copyBrief));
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
    if (done) mark.replaceChildren(icon('check-lg'));
    else mark.textContent = String(index + 1);
    if (index === step) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  const values = Object.entries(state.labels).filter(([key]) => state.brief[key]);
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
  if(chatLanguage()!=='ru'){
    details.append(el('summary','',tr('details')+' · '+match.earned+'/'+match.total));
    for (const c of match.criteria.filter(c=>c.id)) {
      const row=el('p','',tr(c.id)+' — '+(c.met?'+'+c.weight:c.partial?tr('some'):tr('missing')));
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
function selectCompany(id) {
  selected = id;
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
function renderResults() {
  const results = $('results');
  results.replaceChildren();
  $('handoff').replaceChildren();
  $('composer').hidden = Boolean(selected);
  $('message').placeholder = tr(state.stage==='results'?'follow':'type');
  if (state.stage !== 'results') return;
  const chosen = state.matches.find(m => m.id === selected);
  if (chosen) { renderHandoff(chosen); return; }
  const head = el('div', 'results-head');
  head.append(el('h3', '', tr('ready')), button(tr('refine'), 'secondary', () => turn('refine')));
  results.append(head);
  if (!state.matches.length) {
    const empty = el('div', 'empty-results');
    empty.append(el('p', '', tr('nomatch')));
    const browse = el('a', 'text-link', tr('browse')+' →'); browse.href = '#catalog';
    empty.append(browse); results.append(empty); return;
  }
  for (const [i, match] of state.matches.entries()) {
    const card = el('article', i === 0 ? 'result first' : 'result');
    const top = el('div', 'result-head');
    const score = el('strong', 'score', match.score + '%');
    score.setAttribute('aria-label', 'Совпадение по критериям ' + match.score + '%');
    const site=companyLink(match,'match-link');
    const name=el('h4','',match.name);
    if (match.hasWebsite) name.append(' ',icon('arrow-up-right'));
    else name.append(el('small','',tr('missing')));
    site.append(companyMark(match),name);
    top.append(site,score);
    const explanation=match.criteria.find(c=>['mail','mes','mailServer'].includes(c.id) && c.detail);
    const reason=match.criteria.find(c=>c.met && c.weight===5);
    card.append(top);
    if(chatLanguage()!=='ru') {
      card.append(el('p','',match.criteria.filter(c=>c.id&&(c.met||c.partial)).map(c=>tr(c.id)+(c.partial?' · '+tr('some'):'')).join(' / ')));
    } else {
    if (explanation) {
      card.append(el('p','match-kind',explanation.id!=='mail'?explanation.label:explanation.met ? 'Поиск писем в продукте' : 'Смежный опыт · поиск по смыслу'),
        el('p','',explanation.detail));
    } else card.append(el('p','',match.task));
    if (reason && reason!==explanation) card.append(el('p', '', 'По вашему запросу подтверждено направление «' + reason.label + '».'));
    for (const criterion of match.criteria) {
      if (criterion!==explanation && criterion.partial && criterion.detail) card.append(el('p','',criterion.detail));
    }
    }
    card.append(detailsFor(match));
    const actions = el('div', 'actions');
    const receipt = state.receipts.find(r => r.company === match.id);
    const choose = button(receipt ? tr('status') : tr('choose'), i === 0 ? 'primary' : 'secondary', () => selectCompany(match.id));
    choose.append(icon('arrow-right'));
    actions.append(choose);
    card.append(actions); results.append(card);
  }
}
function contactField(label, name, type, placeholder, full = false) {
  const wrapper = el('label', full ? 'span-all' : '', label);
  const input = el('input');
  Object.assign(input, {name, type, required: true, placeholder, autocomplete: name === 'phone' ? 'tel' : name});
  input.maxLength = name === 'name' ? 150 : name === 'email' ? 254 : 24;
  wrapper.append(input);
  return wrapper;
}
const statusMessages = {
  accepted: 'Почтовый сервер исполнителя принял письмо с брифом и вашими контактами.',
  awaiting_address: 'Заявка сохранена. Отправка станет возможной, когда в каталоге появится рабочая почта этой компании.',
  sending: 'Идёт отправка письма исполнителю.',
  queued: 'Заявка сохранена в очереди. Письмо ещё не отправлено.',
  rejected: 'Почтовый сервер отклонил письмо. Заявка сохранена для проверки адреса и почтовых настроек.',
  verify: 'Не удалось подтвердить приём письма. Статус требует проверки по журналу почты.',
};
function renderHandoff(match) {
  const box = el('section', 'handoff');
  box.append(button('← '+tr('back'), 'back', () => selectCompany(null)));
  const receipt = state.receipts.find(r => r.company === match.id);
  if (receipt) {
    box.append(el('h3', '', tr('lead')+' '+receipt.id), el('p', '',match.name),
      el('p', '', tr(statusMessages[receipt.status]?receipt.status:'verify')));
    if (state.inbox && !state.mailReady) box.append(el('p', '',tr('forward')));
    if (receipt.status !== 'accepted') box.append(button(tr('refresh'), 'secondary', () => run(async () => {
      state = await request('/api/session'); render();
    }, 'Проверяю статус…')));
    $('handoff').append(box); return;
  }
  box.append(el('h3', '', tr('lead')+' · '+match.name));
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
  form.append(contactField(tr('person'), 'name', 'text', tr('person'), true),
    contactField(tr('email'), 'email', 'email', 'name@company.ru'),
    contactField(tr('telephone'), 'phone', 'tel', '+7 (999) 000-00-00'));
  for (const key of ['name','email','phone']) form.elements[key].value=state.account[key] || '';
  if (state.account.guest) {
    const create=button(tr('register'), 'history-shortcut span-all', () => cabinet.open('register', form));
    create.prepend(icon('person-plus'));
    form.append(create);
  }
  const consent = el('label', 'consent span-all');
  const check = el('input'); Object.assign(check, {type: 'checkbox', name: 'consent', required: true});
  consent.append(check,el('span','',tr('share')+' — '+[state.inbox?tr('coordinator'):'',match.name].filter(Boolean).join(', ')+'.'));
  const submit = el('button','primary',tr(state.mailReady&&match.email?'direct':state.inbox?'leave':'queueLead'));
  submit.type = 'submit'; submit.append(icon('arrow-up-right'));
  const action = el('div', 'actions span-all'); action.append(submit); form.append(consent, action);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    run(async () => {
      state = await request('/api/leads', {companyId: match.id, revision: state.revision,
        name: data.get('name'), email: data.get('email'), phone: data.get('phone'), consent: check.checked});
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
    if (location.hash !== '#catalog') {
      $('page-title').textContent = site.brandSub;
      $('hero-text').textContent = site.brandMeta;
    }
  }
  $('mode').textContent = ({
    script: state.revision ? 'Быстрый ответ · без вызова ИИ' : 'Онлайн · ИИ для сложных вопросов',
    yandex:'Yandex AI Studio',
    fallback:'Резервный режим · подбор по каталогу',
    local:'Локальный режим · подбор по каталогу',
  })[state.mode];
  $('mode').classList.toggle('live', state.mode === 'yandex' || state.mode === 'script');
  updateLanguage(); renderMessages(); renderSidebar(); renderResults(); cabinet.refresh(); lock(busy);
}
function renderDirectory() {
  const query = $('catalog-search').value.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
  const companies = directory.companies.filter(c => [c.name, c.task, c.group, ...c.industries, ...c.skills]
    .join(' ').toLocaleLowerCase('ru').replaceAll('ё', 'е').includes(query));
  $('catalog-count').textContent = 'Найдено ' + companies.length + ' из ' + directory.info.memberCount;
  $('catalog-list').replaceChildren(...companies.map(c => {
    const card=companyLink(c,'catalog-card');
    const header=el('div','logo-row');
    header.append(companyMark(c));
    if (c.hasWebsite) header.append(icon('arrow-up-right','external-arrow'));
    const address=c.hasWebsite ? new URL(c.profileUrl).hostname.replace(/^www\./,'') : 'Сайт не подтверждён';
    const domain=el('span','company-domain',address);
    domain.prepend(icon(c.hasWebsite ? 'globe2' : 'info-circle'));
    card.append(header,el('span','group-label',c.group),el('h3','',c.name),el('p','',c.task),domain);
    return card;
  }));
  if (!companies.length) $('catalog-list').append(el('p', '', 'Попробуйте другое название или вид услуги.'));
}
async function navigate() {
  const catalog = location.hash === '#catalog';
  $('chat-page').hidden = catalog; $('catalog-page').hidden = !catalog;
  $('nav-chat').removeAttribute('aria-current'); $('nav-catalog').removeAttribute('aria-current');
  $(catalog ? 'nav-catalog' : 'nav-chat').setAttribute('aria-current', 'page');
  $('page-title').textContent = catalog ? 'Каталог участников' : state?.site?.brandSub || 'Навигатор решений';
  $('hero-text').textContent = catalog ? 'Компетенции компаний Краснодарского края из открытых разделов членства АЦРКК.' :
    state?.site?.brandMeta || 'Найдите исполнителя для задачи вашего бизнеса среди участников Ассоциации цифрового развития.';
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
$('copy-brief').addEventListener('click',copyBrief);
$('how').addEventListener('click', () => $('method-dialog').showModal());
$('new').addEventListener('click', () => $('reset-dialog').showModal());
document.querySelectorAll('.close-dialog').forEach(node => node.addEventListener('click', () => node.closest('dialog').close()));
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
    [state,translations]=await Promise.all([request('/api/session'),request('/messages.json?v=6')]);
    selected = state.receipts.at(-1)?.company || null; render();
  }
  catch { feedback('Не удалось открыть диалог. Проверьте соединение и обновите страницу.', true); }
}
start();
