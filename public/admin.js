'use strict';
const $ = s => document.querySelector(s);
const state = { data: null };
if (location.hostname.startsWith('admin.')) {
  const site = new URL('/',location.origin);
  site.hostname = location.hostname.slice('admin.'.length);
  $('#open-site').href = site.href;
}

const siteUrl = $('#open-site').href;
const loginUrl = new URL('#login',siteUrl).href;
$('#site-login').href = loginUrl;
const changes = 'BroadcastChannel' in window ? new BroadcastChannel('navigator-session') : null;
changes?.addEventListener('message',event=>{
  if (event.data==='admin-logout') location.replace(siteUrl);
});
window.addEventListener('pageshow', event=>{ if (event.persisted) location.reload(); });

function renderJourney(rows){
  const names={direct:'Прямой вход',catalog:'Каталог',partner:'Партнёры',qr:'QR-код'};
  const box=$('#journey');
  box.replaceChildren();
  if(!rows.length)box.textContent='Данных по новым диалогам пока нет.';
  for(const r of rows){
    const section=document.createElement('p'),label=document.createElement('strong');
    const percent=(n,total)=>total?(100*n/total).toLocaleString('ru-RU',{maximumFractionDigits:1})+'% ('+n+' из '+total+')':'пока недостаточно данных';
    const rate=percent(r.pilots,r.mature);
    label.textContent=names[r.source]+' · конверсия за 14 дней — '+rate;
    section.append(label,document.createElement('br'),'Открыли — '+r.visits+' · начали чат — '+r.chat+
      ' · получили бриф — '+r.brief+' · добавили проверку — '+r.trial+' · отправили заявку — '+r.lead+
      ' · получили ответ — '+r.reply+' · согласовали — '+r.agreed+' · приняли все этапы — '+r.accepted);
    section.append(document.createElement('br'),'С условиями проверки в ТЗ до заявки — '+percent(r.afterTrial,r.tried)+
      '. Без них — '+percent(r.pilots-r.afterTrial,r.mature-r.tried)+'.');
    box.append(section,document.createElement('br'));
  }
}

function esc(s) {
  return String(s || '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}

function showAlert(el, ok, text) {
  el.hidden = false;
  el.className = 'alert ' + (ok ? 'alert-ok' : 'alert-err');
  el.textContent = text;
}

async function loadAdminState() {
  const r = await fetch('/api/admin/state',{cache:'no-store'}).catch(()=>null);
  if (!r?.ok) {
    state.data = null;
    closePilot();
    siteMail.reset();
    $('#leads-msg').hidden = true;
    $('#leads-list').replaceChildren();
    $('#companies-list').replaceChildren();
    for (const form of document.querySelectorAll('#view-app form')) form.reset();
    $('#view-login').hidden = false;
    $('#view-app').hidden = true;
    if (r?.status===401) {
      if(location.hash==='#element')try{sessionStorage.setItem('open-element','1')}catch{}
      location.replace(loginUrl);
    }
    else $('#access-status').textContent='Не удалось проверить доступ. Обновите страницу.';
    return;
  }
  const data = await r.json();
  state.data = data;
  $('#finance-tab').hidden=!data.demoFinance;
  $('#element-tab').hidden=!data.demoFinance;
  $('#partners-tab').hidden=!data.demoFinance;
  if(data.demoFinance){
    const company=$('#partner-company'),prev=company.value;
    company.replaceChildren(...data.companies.filter(p=>!data.aiManager||p.id==='m11').map(p=>new Option(p.name,p.id)));
    if(prev&&!data.aiManager)company.value=prev;
    if(data.aiManager){
      $('#partner-desc').textContent='Все заявки с сайта идут на sales@rtyujbvb.ru. ИИ-менеджер «Связки» отвечает в чате. Адрес «Пятого Элемента» используется только для отдельного приглашения из панели.';
      $('#partner-form button[type=submit]').textContent='Сохранить адрес';
      $('#partner-off').textContent='Убрать адрес';
    }
    showElement(data);
    partnerForm();
    if(location.hash==='#partners')$('#partners-tab').click();
  }
  let openElement=location.hash==='#element';
  try{openElement||=sessionStorage.getItem('open-element')==='1';sessionStorage.removeItem('open-element')}catch{}
  if(data.demoFinance&&openElement)$('#element-tab').click();
  $('#view-login').hidden = true;
  $('#view-app').hidden = false;

  const yReady = data.config.yandex.configured;
  $('#st-yandex').textContent = yReady ? 'Подключён' : 'Автономный';
  $('#top-api-pill').textContent = yReady ? `Yandex API: ${data.config.yandex.model}` : 'Автономный режим';
  $('#top-api-pill').className = 'pill ' + (yReady ? 'pill-ok' : 'pill-warn');
  $('#st-leads').textContent = data.leads.length;
  $('#tab-leads-cnt').textContent = data.leads.length;
  $('#st-companies').textContent = data.companies.length;
  $('#tab-comp-cnt').textContent = data.companies.length;
  $('#st-sessions').textContent = data.activeChatSessions;
  $('#top-meta').textContent = `Сервер запущен: ${new Date(data.startedAt).toLocaleString('ru-RU')} · База АЦРКК: ${data.companies.length} профилей`;

  // Fill Yandex form
  $('#y-key').value = '';
  $('#y-key').placeholder = yReady ? 'Ключ сохранён' : 'Введите API-ключ';
  $('#y-folder').value = data.config.yandex.folderId || '';
  $('#y-model').value = data.config.yandex.model || 'deepseek-v4.1-flash';
  $('#y-agent').value = data.config.yandex.agentId || '';
  $('#y-prompt').value = data.config.yandex.customSystemPrompt || '';

  // Fill Site form
  $('#s-title').value = data.config.site.brandTitle || '';
  $('#s-sub').value = data.config.site.brandSub || '';
  $('#s-meta').value = data.config.site.brandMeta || '';
  $('#s-welcome').value = data.config.site.welcomeTitle || '';
  $('#s-contact').value = data.config.site.associationContact || '';
  $('#s-tg-token').value = '';
  $('#s-tg-token').placeholder = data.config.site.hasToken ? 'Токен сохранён' : 'Введите токен';
  $('#s-tg-chat').value = data.config.site.telegramChatId || '';

  renderJourney(data.journey||[]);
  renderLeads(data.leads);
  renderCompanies(data.companies);
  if (!$('#pane-mail').hidden) siteMail.open();
}

function renderLeads(leads) {
  const box = $('#leads-list');
  if (!leads.length) {
    box.innerHTML = '<p class="card-desc">Заявок пока нет. Как только клиент отправит бриф на сайте — он появится здесь.</p>';
    return;
  }
  box.innerHTML = leads.map(l => `
    <div class="lead-item">
      <div class="item-head">
        <div>
          <strong>${esc(l.leadId)}</strong> · ${esc(l.contact?.name || 'Без имени')}
          ${l.contact?.company ? `<span class="pill">${esc(l.contact.company)}</span>` : ''}
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="pill">${new Date(l.createdAt).toLocaleString('ru-RU')}</span>
          <button class="btn btn-outline btn-sm" type="button" data-dl-lead="${esc(l.leadId)}">Скачать JSON</button>
          <button class="btn btn-danger btn-sm" type="button" data-del-lead="${esc(l.leadId)}">Удалить</button>
        </div>
      </div>
      <div class="meta-line">
        <strong>Контакты:</strong> ${esc([l.contact?.phone, l.contact?.email].filter(Boolean).join(' · '))}<br>
        <strong>Отрасль</strong> · ${esc(l.brief.business || '—')} · <strong>Системы</strong> · ${esc(l.brief.tools || '—')}<br>
        <strong>Задача</strong> · ${esc(l.brief.problem || '—')}<br>
        <strong>Результат</strong> · ${esc(l.brief.goal || '—')}<br>
        <strong>Бюджет</strong> · ${esc(l.brief.budget || '—')} · <strong>Срок</strong> · ${esc(l.brief.timing || '—')}<br>
        <strong>Почта</strong> · ${esc(({demo_queued:'Демо · в очереди',demo_sending:'Демо · отправляем',demo_accepted:'Демо · письмо принято сервером',demo_verify:'Демо · проверьте доставку',demo_rejected:'Демо · ошибка доставки',demo_skipped:'Демо · отменено',queued:'В очереди',awaiting_address:'Нет адреса исполнителя',accepted:'Принято сервером',sending:'Отправка',verify:'Требуется проверка',rejected:'Отклонено'})[l.status])}<br>
        <strong>Выбранные подрядчики:</strong> ${esc((l.selectedCompanies||[]).map(c => c.name + ' (' + c.matchPercent + '%)').join(', ') || '—')}
      </div>
      <details style="margin-top:8px">
        <summary style="cursor:pointer;font-size:12.5px;color:var(--violet)">Показать данные заявки в JSON</summary>
        <pre class="json-view">${esc(JSON.stringify(l, null, 2))}</pre>
      </details>
    </div>
  `).join('');

  box.querySelectorAll('[data-dl-lead]').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = leads.find(x => x.leadId === btn.dataset.dlLead);
      if (!item) return;
      const blob = new Blob([JSON.stringify(item, null, 2)], { type: 'application/json;charset=utf-8' });
      const a = document.createElement('a');
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = item.leadId + '.json';
      try { a.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    });
  });

  box.querySelectorAll('[data-del-lead]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Удалить заявку ' + btn.dataset.delLead + '?')) return;
      const message = $('#leads-msg');
      message.hidden = true;
      btn.disabled = true;
      try {
        const r = await fetch('/api/admin/lead/' + encodeURIComponent(btn.dataset.delLead), { method: 'DELETE' });
        if (!r.ok) {
          const data = await r.json().catch(() => ({}));
          showAlert(message,false,data.error || 'Не удалось удалить заявку. Попробуйте ещё раз.');
          return;
        }
        await loadAdminState();
      } catch {
        showAlert(message,false,'Не удалось обновить список заявок. Попробуйте обновить страницу.');
      } finally { btn.disabled = false; }
    });
  });
}

function renderCompanies(companies) {
  const box = $('#companies-list');
  box.innerHTML = companies.map(c => `
    <div class="company-item">
      <div class="item-head">
        <div>
          <strong>${esc(c.name)}</strong> <span class="pill">${esc(c.id)}</span>
          <span class="pill pill-ok">${esc(c.specialization)}</span>
        </div>
        <button class="btn btn-outline btn-sm" type="button" data-edit-co="${esc(c.id)}">Редактировать</button>
      </div>
      <div class="meta-line">
        <strong>Задача:</strong> ${esc(c.task)}<br>
        <strong>Навыки:</strong> ${esc((c.skills||[]).join(', '))}<br>
        <strong>Отрасли:</strong> ${esc((c.industries||[]).join(', '))}
      </div>
    </div>
  `).join('');

  box.querySelectorAll('[data-edit-co]').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = companies.find(x => x.id === btn.dataset.editCo);
      if (!c) return;
      $('#comp-form-title').textContent = 'Редактирование: ' + c.name;
      $('#co-id').value = c.id;
      $('#co-name').value = c.name || '';
      $('#co-spec').value = c.specialization || '';
      $('#co-group').value = c.primary_group || 'Прикладное ПО и ИИ';
      $('#co-site').value = c.website_url || '';
      $('#co-task').value = c.task || '';
      $('#co-skills').value = (c.skills || []).join(', ');
      $('#co-ind').value = (c.industries || []).join(', ');
      $('#co-email').value = c.business_email || '';
      $('#co-note').value = c.qualification_note || '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

$('#btn-logout').addEventListener('click', async () => {
  const r = await fetch('/api/admin/logout', { method: 'POST' }).catch(()=>null);
  if (!r?.ok) {
    $('#top-meta').textContent='Не удалось выйти. Проверьте соединение и повторите попытку.';
    return;
  }
  $('#view-app').hidden = true;
  state.data=null;
  siteMail.reset();
  changes?.postMessage('admin-logout');
  location.replace(siteUrl);
});
$('#btn-refresh').addEventListener('click', loadAdminState);

// Tabs
document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn[data-tab]').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-pane').forEach(p => p.hidden = p.id !== 'pane-' + btn.dataset.tab);
    if (btn.dataset.tab === 'finance') loadFinance();
    if (btn.dataset.tab === 'mail') siteMail.open();
    else $('#mail-password').value = '';
  });
});

function showElement(data){
  const saved=data.partners?.find(v=>v.company==='m11')?.address||'';
  const invite=data.elementInvite;
  const field=$('#element-email');
  field.value=saved;
  field.readOnly=!!data.aiManager;
  $('#element-receipt').hidden=!invite;
  $('#pilot-toggle').hidden=!(data.aiManager&&invite?.projectPilot);
  if($('#pilot-toggle').hidden||pilotOrder&&pilotOrder.id!==invite?.id)closePilot();
  $('#element-form').hidden=!!(data.aiManager&&invite&&!invite.closed&&!['skipped','rejected'].includes(invite.delivery));
  $('#element-form button').disabled=data.aiManager&&!saved;
  if(data.aiManager)field.nextElementSibling.textContent=saved?'Письмо уйдёт только после проверки ТЗ и отдельного подтверждения в чате.':'Сначала сохраните согласованную почту в разделе «Партнёры».';
  if(!invite)return;
  const at=t=>new Date(t).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' мск';
  const receipt={accepted:'Почтовый сервер принял письмо',sending:'Идёт отправка',queued:'Письмо в очереди',verify:'Доставка не подтверждена',rejected:'Письмо отклонено',skipped:'Отправка отменена'};
  $('#element-receipt-title').textContent=invite.id+' · '+at(invite.created);
  $('#element-receipt-state').textContent=(receipt[invite.delivery]||'Проверяем доставку')+'. '+(invite.closed?'Заявка закрыта.':invite.stage!=='waiting'?'Представитель подключился к диалогу.':invite.opened?'Вход по ссылке состоялся. Ждём первое сообщение.':'По ссылке ещё не входили.');
  $('#element-receipt-access').textContent=invite.expires&&invite.expires>Date.now()?
    (invite.opened?'Сеанс менеджера':'Ссылка в письме')+' действует до '+at(invite.expires)+'. Ключ в панели не отображается.':
    'Здесь нет активной ссылки. Проверьте историю отправки перед новым приглашением.';
  $('#element-open').hidden=!invite.chat;
}
$('#element-refresh').onclick=loadAdminState;
let pilotOrder,pilotBusy=false,pilotEpoch=0;
const desk=$('#pilot-desk'),pilotCompose=$('#pilot-compose');
function closePilot(){
  ++pilotEpoch;pilotOrder=null;
  desk.hidden=true;
  $('#pilot-toggle').setAttribute('aria-expanded','false');
  $('#pilot-brief').textContent=$('#pilot-state').textContent='';
  $('#pilot-log').replaceChildren();
  $('#pilot-alert').hidden=true;
  pilotCompose.reset();pilotCompose.hidden=true;
}
function renderPilot(d){
  pilotOrder=d;
  const log=$('#pilot-log'),events=d.events;
  const follow=log.scrollHeight-log.scrollTop-log.clientHeight<70;
  const date=t=>new Date(t).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'})+' мск';
  const node=(type,text)=>{const el=document.createElement(type);el.textContent=text;return el};
  const action=(name,fn)=>{
    const b=node('button',name);b.type='button';b.className='btn btn-outline btn-sm';b.onclick=fn;return b;
  };
  $('#pilot-brief').textContent=d.brief;
  $('#pilot-state').textContent=d.stage==='waiting'?'Ожидаем первое сообщение представителя.':d.label;
  if(!d.closed&&d.stage!=='waiting')$('#element-receipt-state').textContent='Представитель подключился к диалогу.';
  pilotCompose.hidden=d.stage==='waiting'||d.closed;
  const records=[],latest=events.findLastIndex(e=>e.type==='offer');
  for(const [i,e] of events.entries()){
    const own=e.role==='client',who=own?'Команда проекта':d.manager||'Представитель';
    const item=document.createElement('section');
    if(own)item.className='own';
    item.append(node('small',who+' · '+date(e.at)));
    if(e.text)item.append(node('p',e.text));
    for(const id of e.attachments||(e.file?[e.file]:[])){
      const file=d.files.find(f=>f.id===id);
      if(file)item.append(action('Скачать · '+file.name,()=>pilotRequest('download',{file:file.id},file)));
    }
    if(e.type==='offer'){
      const o=e.offer;
      item.append(node('p',[o.scope,o.result,o.price!=='После обсуждения'&&o.price,o.duration!=='После обсуждения'&&o.duration,date(o.when),o.place].filter(Boolean).join('\n')));
      if(i===latest&&d.stage==='offer'&&!d.closed){
        const row=document.createElement('div');row.className='actions-row';
        row.append(action('Согласовать встречу',()=>{
          if(confirm('Согласовать показанные условия встречи с представителем на '+date(o.when)+'?'))pilotRequest('confirm',{offer:i});
        }),action('Запросить изменения',()=>pilotRequest('revise',{offer:i})));
        item.append(row);
      }
    }else if(e.type==='confirm')item.append(node('p','Встреча согласована · '+date(events[e.offerIndex].offer.when)));
    else if(e.type==='revise')item.append(node('p','Запрошены изменения условий.'));
    else if(e.type==='decline'||e.type==='cancel')item.append(node('p','Заявка закрыта.'));
    if(item.childElementCount>1)records.push(item);
  }
  log.replaceChildren(...records);
  if(follow)log.scrollTop=log.scrollHeight;
}
async function pilotRequest(action='read',extra={},download){
  const id=state.data?.elementInvite?.id,epoch=pilotEpoch;
  if(!id||desk.hidden||pilotBusy)return;
  pilotBusy=true;
  const submit=pilotCompose.querySelector('button');
  const textarea=pilotCompose.elements.text;
  try{
    if(action!=='read')$('#pilot-alert').hidden=true;
    if(action==='message'){submit.disabled=true;textarea.readOnly=true}
    const r=await fetch('/api/admin/element/chat',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,actor:'client',action,version:pilotOrder?.events.length,stamp:pilotOrder?.stamp,...extra})});
    if(epoch!==pilotEpoch||id!==state.data?.elementInvite?.id)return;
    if(r.status===401){closePilot();await loadAdminState();return}
    if(!r.ok)throw Error((await r.json()).error||'Обновите сведения о пилоте.');
    if(download){
      const bytes=await r.blob();if(epoch!==pilotEpoch)return;
      const a=document.createElement('a');a.href=URL.createObjectURL(bytes);a.download=download.name;
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);return;
    }
    const data=await r.json();
    if(epoch!==pilotEpoch)return;
    if(!data.same)renderPilot(data.deal);
    if(action==='message')textarea.value='';
  }catch(e){if(epoch===pilotEpoch)showAlert($('#pilot-alert'),false,e.message)}
  finally{pilotBusy=false;submit.disabled=false;textarea.readOnly=false}
}
$('#pilot-toggle').onclick=()=>{
  if(!desk.hidden)return closePilot();
  desk.hidden=false;$('#pilot-toggle').setAttribute('aria-expanded','true');
  $('#pilot-state').textContent='Загружаем общий диалог…';
  pilotRequest();
};
pilotCompose.onsubmit=e=>{
  e.preventDefault();
  const text=pilotCompose.elements.text.value.trim();
  if(text&&pilotOrder&&!pilotCompose.hidden)pilotRequest('message',{text});
};
setInterval(()=>{
  if(!document.hidden&&!$('#pane-element').hidden&&!desk.hidden&&!pilotOrder?.closed)pilotRequest();
},4000);
$('#element-open').onclick=async()=>{
  const id=state.data?.elementInvite?.chat;
  if(!id)return;
  const r=await fetch('/api/account/open',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});
  if(r.ok)location.assign('/#chat');
  else $('#element-receipt-access').textContent='Войдите в аккаунт, в котором создавали эту заявку.';
};
function partnerForm(){
  const row=state.data.partners?.find(v=>v.company===$('#partner-company').value);
  $('#partner-address').value=row?.address||'';
  $('#partner-off').hidden=!row;
  $('#partner-mode').textContent=row?'Подключено. Адрес получателя виден только администратору.':'Сейчас заявки идут в демоящик проекта. Подключайте только согласованный с представителем адрес.';
  if(state.data.aiManager)$('#partner-mode').textContent=row?'Адрес сохранён. Публичные заявки на него не пересылаются.':'Публичные заявки идут в ящик проекта.';
  $('#partner-msg').hidden=true;
}
async function savePartner(disable){
  const company=$('#partner-company'),address=disable?'':$('#partner-address').value.trim(),id=company.value;
  const msg=$('#partner-msg');
  const prompt=state.data.aiManager?(disable?'Убрать сохранённый адрес?':'Сохранить '+address+' для отдельного приглашения? Письмо не отправится.'):(disable?'Отключить отправку новых заявок менеджеру?':'Направлять новые ТЗ на '+address+'? Письмо сейчас не отправится.');
  if(!id||!confirm(company.selectedOptions[0].text+' · '+prompt))return;
  const controls=[...$('#partner-form').elements];
  controls.forEach(c=>c.disabled=true);
  try{
    const r=await fetch('/api/admin/partners',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:id,address,confirm:true})});
    const data=await r.json();if(!r.ok)throw Error(data.error);
    state.data.partners=data.partners;partnerForm();
    if(state.data.aiManager)await loadAdminState();
    showAlert(msg,true,disable?'Почта отключена. Уже созданные заказы остались у прежнего получателя.':state.data.aiManager?'Адрес сохранён для отдельного приглашения.':'Почта подключена. Новые ТЗ уйдут после подтверждения клиентом.');
  }catch(e){showAlert(msg,false,e.message)}finally{controls.forEach(c=>c.disabled=false)}
}
$('#partner-company').onchange=partnerForm;
$('#partner-off').onclick=()=>savePartner(true);
$('#partner-form').onsubmit=e=>{e.preventDefault();savePartner(false)};

$('#element-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=e.currentTarget.querySelector('button'),msg=$('#element-msg');
  if(submit.disabled)return;
  submit.disabled=true;
  try{
    showAlert(msg,true,'Проверяем подбор. Письмо пока не отправлено.');
    const r=await fetch('/api/admin/element',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({address:$('#element-email').value.trim()})});
    const data=await r.json();
    if(!r.ok)throw Error(data.error);
    location.assign('/?via=partner#element');
  }catch(err){
    showAlert(msg,false,err.message||'Проверьте подключение.');
    submit.disabled=false;
  }
});

// Save Yandex config
$('#yandex-form').addEventListener('submit', async e => {
  e.preventDefault();
  const r = await fetch('/api/admin/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      yandex: {
        apiKey: $('#y-key').value,
        folderId: $('#y-folder').value,
        model: $('#y-model').value,
        agentId: $('#y-agent').value,
        customSystemPrompt: $('#y-prompt').value
      }
    })
  });
  const d = await r.json();
  showAlert($('#yandex-msg'), r.ok, r.ok ? 'Настройки Yandex AI Studio сохранены на сервере!' : (d.error || 'Ошибка сохранения'));
  if (r.ok) loadAdminState();
});

// Test Yandex API
$('#btn-test-yandex').addEventListener('click', async () => {
  showAlert($('#yandex-msg'), true, 'Отправляю тестовый запрос в Yandex AI Studio...');
  const r = await fetch('/api/admin/test-yandex', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: $('#y-key').value,
      folderId: $('#y-folder').value,
      model: $('#y-model').value,
      agentId: $('#y-agent').value
    })
  });
  const d = await r.json();
  if (r.ok) {
    showAlert($('#yandex-msg'), true, `Успешно (${d.latencyMs} мс, ${d.provider}): ${d.reply}`);
  } else {
    showAlert($('#yandex-msg'), false, `Ошибка API (${d.latencyMs || 0} мс): ${d.error}`);
  }
});

// Save Site & Telegram
$('#site-form').addEventListener('submit', async e => {
  e.preventDefault();
  const r = await fetch('/api/admin/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      site: {
        brandTitle: $('#s-title').value,
        brandSub: $('#s-sub').value,
        brandMeta: $('#s-meta').value,
        welcomeTitle: $('#s-welcome').value,
        associationContact: $('#s-contact').value,
        telegramBotToken: $('#s-tg-token').value,
        telegramChatId: $('#s-tg-chat').value
      }
    })
  });
  const d = await r.json();
  showAlert($('#site-msg'), r.ok, r.ok ? 'Настройки сайта и Telegram сохранены!' : (d.error || 'Ошибка'));
  if (r.ok) loadAdminState();
});

$('#btn-test-tg').addEventListener('click', async () => {
  const r = await fetch('/api/admin/test-telegram', { method: 'POST' });
  const d = await r.json();
  showAlert($('#site-msg'), r.ok, r.ok ? 'Тестовое сообщение отправлено в Telegram!' : ('Ошибка Telegram: ' + (d.error || r.status)));
});

// Save Company
$('#company-form').addEventListener('submit', async e => {
  e.preventDefault();
  const r = await fetch('/api/admin/company', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: $('#co-id').value || undefined,
      name: $('#co-name').value,
      specialization: $('#co-spec').value,
      primary_group: $('#co-group').value,
      website_url: $('#co-site').value,
      task: $('#co-task').value,
      skills: $('#co-skills').value,
      industries: $('#co-ind').value,
      business_email: $('#co-email').value,
      qualification_note: $('#co-note').value
    })
  });
  const d = await r.json();
  showAlert($('#co-msg'), r.ok, r.ok ? `Сохранено! Всего компаний в базе: ${d.count}` : (d.error || 'Ошибка'));
  if (r.ok) {
    $('#btn-clear-co').click();
    loadAdminState();
  }
});

$('#btn-clear-co').addEventListener('click', () => {
  $('#comp-form-title').textContent = 'Добавить или редактировать компанию АЦРКК';
  $('#co-id').value = '';
  $('#company-form').reset();
});

loadAdminState();

const financeBox=$('#finance-content');
const financeStatus=$('#finance-status');
let financeBusy=false;
$('#refresh-finance').onclick=()=>loadFinance();
async function loadFinance(body){
  if(financeBusy)return;
  financeBusy=true;
  financeStatus.textContent='Обновляем расчёты…';
  try{
    const r=await fetch('/api/admin/finance',{cache:'no-store',method:body?'POST':'GET',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data=await r.json();
    if(!r.ok)throw Error(data.error||'Обновите сводку.');
    renderFinance(data);
    financeStatus.textContent=body?'Изменения сохранены.':'';
  }catch(e){financeStatus.textContent=e.message}
  finally{financeBusy=false}
}
function renderFinance({rate,totals,rows}){
  const rub=n=>(n/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
  const node=(tag,text,cls='')=>{
    const el=document.createElement(tag);el.className=cls;el.textContent=text;return el;
  };
  financeBox.replaceChildren();
  const metrics=node('div','','stats-row');
  for(const [label,n] of [['Оборот принятых этапов',totals.paid+totals.commission],
    ['Комиссия',totals.commission],['В резерве',totals.held],['Возвраты',totals.returned]]){
    const item=node('div','','card');
    item.append(node('small',label),node('h3',rub(n)));metrics.append(item);
  }
  const form=node('form',''),input=node('input','');
  Object.assign(input,{type:'number',step:'0.01',min:'0',max:'20',required:true,value:rate/100,id:'demo-rate'});
  const label=node('label','Комиссия с исполнителя, % (0–20)');
  label.htmlFor=input.id;
  form.append(label,input,node('button','Применить к новым предложениям','btn-primary'));
  form.onsubmit=e=>{e.preventDefault();loadFinance({action:'tariff',rate:Math.round(input.valueAsNumber*100)})};
  financeBox.append(metrics,form,node('h3','Сделки · '+rows.length));
  for(const {id,name,version,balance:b,label,notes} of rows){
    const panel=node('article','','card');
    panel.append(node('h3',id+' · '+name+' · '+label),
      node('p','Принято '+b.accepted+' из '+b.count+' · цена '+rub(b.total)+' · в резерве '+rub(b.held)),
      node('p','Исполнителю '+rub(b.paid)+' · комиссия '+b.rate/100+'% — '+rub(b.commission)+' · возврат '+rub(b.returned)));
    if(b.status==='disputed'){
      for(const note of notes)panel.append(node('p',note));
      const decision=node('form',''),reason=node('textarea','');
      Object.assign(reason,{placeholder:'Обоснование решения для обеих сторон',required:true,maxLength:800});
      decision.append(reason);
      for(const [value,text] of [['resume','Возобновить'],['refund','Вернуть остаток '+rub(b.held)]]){
        const button=node('button',text,value==='refund'?'btn-danger':'btn-primary');
        button.value=value;decision.append(button);
      }
      decision.onsubmit=e=>{
        e.preventDefault();
        if(e.submitter&&confirm(e.submitter.textContent+' · '+id+'?'))
          loadFinance({action:e.submitter.value,id,version,reason:reason.value});
      };
      panel.append(decision);
    }
    financeBox.append(panel);
  }
}
