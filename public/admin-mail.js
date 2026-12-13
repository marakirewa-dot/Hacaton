'use strict';
const siteMail = (() => {
  const el = key => document.getElementById('mail-' + key);
  const put = (key, value) => { el(key).textContent = value; };
  const button = (key, action) => el(key).addEventListener('click',action);
  const date = value => value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}) : '';
  let folder = 'inbox', offset = 0, selected, status, replyId, busy = false, epoch = 0;
  let sales = false;
  const remoteFolder = (name,secondary=sales) => secondary ? (name==='sent'?'salesSent':'salesInbox') : name;
  let attempt;
  function notice(ok, message) {
    const node = el('notice');
    node.className = 'alert ' + (ok ? 'alert-ok' : 'alert-err');
    node.hidden = !message;
    node.textContent = message;
    if (message) node.scrollIntoView({block:'nearest'});
  }
  function showCheck(check) {
    el('check').hidden=!check;
    if(!check)return;
    const demo=status?.simulated;
    for(const key of ['imap','smtp']){
      el(key).className='pill '+(check[key]?'pass':'fail');
      put(key,key.toUpperCase()+' · '+(demo?'демо':check[key]?'доступ есть':'ошибка'));
    }
    const when=new Date(check.checkedAt).toLocaleString('ru-RU');
    put('checked',(demo?'Имитация проверки':'Последняя проверка')+' · '+when);
  }
  async function request(action, body = {}) {
    const started = epoch;
    const r = await fetch('/api/admin/mail/' + action, {method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result = await r.json().catch(() => {
      throw Error(action === 'send' ? 'Ответ сайта не получен. Перед повтором проверьте доставку.' :
        'Сайт не ответил. Повторите попытку позже.');
    });
    if (started !== epoch) throw Error();
    if (r.status === 401) { reset(); await loadAdminState(); throw Error(); }
    if(action==='verify')showCheck(result.check);
    if (!r.ok) throw Error(result.error || 'Почта временно недоступна.');
    return result;
  }
  async function task(label, work) {
    if (busy) return;
    busy = true;
    const started = epoch;
    const state = el('state').textContent;
    notice(true,'');
    put('state',label);
    const controls = document.querySelectorAll('#pane-mail button, #pane-mail input, #pane-mail select, #pane-mail textarea');
    controls.forEach(c => c.disabled = true);
    try { await work(); }
    catch (e) {
      if (started === epoch) notice(false, e.name === 'TypeError' ? 'Проверьте соединение. Перед повторной отправкой убедитесь, что письмо не ушло.' : e.message);
    } finally {
      if (el('state').textContent === label) put('state',state);
      controls.forEach(c => c.disabled = false);
      busy = false;
    }
  }
  function clearLetter() {
    selected = null;
    el('letter').hidden = el('result').hidden = true;
    el('review').open = false;
    el('empty').hidden = !el('form').hidden;
    for (const key of ['subject','meta','body','note','preview','summary','draft']) put(key,'');
    for (const btn of el('list').children) btn.removeAttribute('aria-current');
  }
  function clearForm() {
    el('form').reset();
    el('form').hidden = true;
    el('empty').hidden = !!selected;
    replyId = attempt = null;
  }
  function reset() {
    ++epoch;
    clearForm();
    clearLetter();
    el('connect').reset();
    el('setup').hidden = el('workspace').hidden = el('controls').hidden = true;
    for (const key of ['list','count','state','address']) put(key,'');
    notice(true,'');
    sales = false;
    folder = 'inbox';
    offset = 0;
    status = null;
    showCheck(null);
  }
  async function openLetter(item, btn) {
    const result = await request('read',{folder:remoteFolder(folder),id:item.id});
    clearLetter();
    selected = {...result, id:item.id};
    const m = selected.message;
    btn.setAttribute('aria-current','true');
    el('letter').hidden = false;
    el('empty').hidden = true;
    put('subject',m.subject || 'Без темы');
    put('meta',[m.from + ' → ' + m.to, date(m.date || item.date),
      m.replyTo && m.replyTo !== m.from ? 'Адрес ответа ' + m.replyTo : ''].filter(Boolean).join(' · '));
    put('body',m.text || 'Для просмотра содержимого откройте письмо у провайдера.');
    put('note',[m.attachments ? 'Вложений у провайдера — ' + m.attachments : '',
      m.shortened ? 'Показано начало письма.' : '',
      !result.preview ? 'Для этого письма разбор отключён.' : '',
      !status.ai ? 'Для разбора подключите Yandex AI Studio.' : ''].filter(Boolean).join(' · '));
    el('reply').hidden = sales;
    el('reply').textContent = folder === 'sent' ? 'Написать ещё' : 'Ответить';
    el('review').hidden = !status.ai || !result.preview;
    el('assist').hidden = false;
    if (result.preview) {
      const p = result.preview;
      put('preview',[p.direction,p.subject,p.text,p.shortened ? 'Передаётся только начало письма.' : ''].filter(Boolean).join('\n\n'));
    }
    if (window.innerWidth <= 800) el('letter').scrollIntoView({block:'start'});
  }
  async function list(nextFolder = folder, start = 0, secondary = sales) {
    const data = await request('list',{folder:remoteFolder(nextFolder,secondary),offset:start});
    sales = secondary;
    el('info').classList.toggle('active',!sales);
    el('sales').classList.toggle('active',sales);
    put('address',sales?'sales@rtyujbvb.ru':status.simulated?'Почта · локальное демо':status.address);
    el('compose').hidden = sales || !!status.simulated;
    el('setup').hidden = sales || !status.enabled || status.simulated;
    folder = nextFolder;
    offset = start;
    clearLetter();
    for (const key of ['inbox','sent']) el(key).classList.toggle('active',key === folder);
    el('list').replaceChildren();
    put('count',data.total ? (start+1)+'–'+(start+data.letters.length)+' из '+data.total : 'Писем пока нет');
    for (const item of data.letters) {
      const btn = document.createElement('button');
      const title = document.createElement('strong');
      const detail = document.createElement('small');
      title.textContent = item.subject || 'Без темы';
      detail.textContent = [item.peer,date(item.date),item.receipt?'Журнал отправки':''].filter(Boolean).join(' · ');
      btn.type = 'button';
      btn.append(title,detail);
      btn.addEventListener('click',() => task('Открываю письмо…',() => openLetter(item,btn)));
      el('list').append(btn);
    }
    el('newer').hidden = !offset;
    el('older').hidden = !data.letters.length || offset + data.letters.length >= data.total;
  }
  async function load() {
    status = await request('status');
    put('address',status.simulated?'Почта · локальное демо':status.address || 'Почта сайта');
    el('boxes').hidden = !status.sales;
    showCheck(status.check);
    el('compose').hidden=!!status.simulated;
    put('state',status.simulated ? 'Учебный ящик. Проверка IMAP и SMTP имитируется, письма не отправляются.' :
      !status.enabled ? 'Для подключения задайте на сервере MAILBOX_ADDRESS и MAILBOX_KEY.' :
      status.connected ? 'Настройки сохранены · ' + (status.provider === 'regru' ? 'REG.RU' : 'Beget') :
      'Ящик ещё не подключён. После создания у провайдера проверьте доступ ниже.');
    el('provider').value = status.provider || 'regru';
    put('setup-title',status.connected ? 'Изменить провайдера или пароль' : 'Подключение ящика');
    el('setup').hidden = !status.enabled || status.simulated;
    el('setup').open = !status.connected;
    el('workspace').hidden = el('controls').hidden = !status.connected;
    if (status.connected) {
      const state = el('state').textContent;
      put('state','Загружаю письма…');
      try { await list(); } finally { if (status) put('state',state); }
    }
  }
  function compose(reply = false, draft = '') {
    if (!el('form').hidden && (el('text').value || el('to').value || el('title').value) &&
        !confirm('Заменить текущий черновик?')) return;
    clearForm();
    if (reply && selected) {
      const m = selected.message;
      el('to').value = folder === 'sent' ? m.to : m.replyTo;
      el('title').value = ('Re: ' + m.subject.replace(/^(?:re:\s*)+/i,'')).slice(0,250);
      replyId = /^<[^<>\s\x00-\x1f]{1,250}>$/.test(m.messageId) ? m.messageId : null;
      el('text').value = draft;
    }
    el('form').hidden = false;
    el('empty').hidden = true;
    el('form').scrollIntoView({block:'nearest'});
    el(reply ? 'text' : 'to').focus();
  }
  const checking = 'Проверяю входящие и отправку… Это может занять до минуты.';
  const verified = 'Доступ к входящей почте (IMAP) и серверу отправки (SMTP) подтверждён.';
  button('verify',() => task(checking,async () => {
    showCheck(null);
    await request('verify');
    notice(true,status.simulated?'Учебная проверка завершена. Подключения к провайдеру не было.':verified);
  }));
  el('connect').addEventListener('submit',e => {
    e.preventDefault();
    task(checking,async () => {
      const password = el('password').value;
      el('password').value = '';
      await request('connect',{provider:el('provider').value,password});
      await load();
      notice(true,verified);
    });
  });
  for (const key of ['inbox','sent']) button(key,() => task('Загружаю письма…',() => list(key)));
  for (const box of ['info','sales']) button(box,() => task('Загружаю письма…',async () => {
    if (!el('form').hidden) { notice(false,'Закройте черновик перед сменой ящика.'); return; }
    await list('inbox',0,box==='sales');
  }));
  button('refresh',() => task('Обновляю список…',() => list()));
  button('older',() => task('Загружаю письма…',() => list(folder,offset+20)));
  button('newer',() => task('Загружаю письма…',() => list(folder,Math.max(0,offset-20))));
  button('compose',() => compose());
  button('reply',() => compose(true));
  button('use',() => compose(true,el('draft').textContent));
  button('cancel',() => { if (!el('text').value || confirm('Закрыть черновик без сохранения?')) clearForm(); });
  button('assist',() => task('DeepSeek разбирает письмо…',async () => {
    const data = await request('assist',{folder,id:selected.id,digest:selected.preview.digest});
    put('summary',data.summary);
    put('draft',data.draft);
    el('assist').hidden = true;
    el('result').hidden = false;
    el('result').scrollIntoView({block:'nearest'});
  }));
  el('form').addEventListener('submit',e => {
    e.preventDefault();
    const data = {to:el('to').value.trim(),subject:el('title').value.trim(),text:el('text').value.trim(),inReplyTo:replyId};
    if (!confirm('Отправить письмо «' + data.subject + '» получателю ' + data.to + '?')) return;
    const key = JSON.stringify(data);
    if (key !== attempt?.key) attempt = {key,id:crypto.randomUUID()};
    task('Отправляю письмо…',async () => {
      const result = await request('send',{...data, requestId:attempt.id});
      clearForm();
      notice(result.saved,result.saved ? 'Сервер принял письмо. Копия в «Отправленных».' :
        'Сервер принял письмо, но сохранить копию не удалось. Не отправляйте его повторно.');
    });
  });
  return {open:() => task('Проверяю подключение…',load),reset};
})();
