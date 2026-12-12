'use strict';

function setupAccount() {
  const dialog=$('account-dialog'), auth=$('auth-form'), profile=$('profile-form');
  const messages=$('account-error'), list=$('history-list');
  const changes = 'BroadcastChannel' in window ? new BroadcastChannel('navigator-session') : null;
  const date = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  let mode='home', pending=false, loadNumber=0, contacts=null;

  let adminActive=false, adminCheck=0;
  async function checkAdmin() {
    if (!state.inbox) return;
    const check=++adminCheck;
    try {
      const session=await request('/api/admin/session');
      if (check!==adminCheck || !dialog.open) return;
      adminActive=session.authenticated;
      if (adminActive && mode==='login' && !auth.elements.email.value && !auth.elements.password.value) show('home');
      else refresh();
    } catch {
      if (check===adminCheck) {
        adminActive=false;
        refresh();
      }
    }
  }
  function updateCarry() {
    const email=auth.elements.email.value.trim();
    $('carry-label').hidden=mode!=='login' || !state.account.guest || !state.account.hasHistory || email.toLowerCase()==='admin';
    $('carry-warning').hidden=$('carry-label').hidden || auth.elements.carry.checked;
  }
  function notice(text='') {
    messages.hidden=!text;
    messages.textContent=text;
    if (text) messages.scrollIntoView({block:'nearest'});
  }
  function refresh() {
    if (location.hash==='#login') {
      history.replaceState(history.state,'',location.pathname+location.search);
      queueMicrotask(()=>open('login'));
    }
    const user=state.account, avatar=$('account-trigger');
    const initials=(user.name || user.email).split(/\s+/).slice(0,2).map(p=>p.charAt(0)).join('').toUpperCase();
    $('face').replaceChildren(user.guest ? icon('person') : initials);
    avatar.classList.toggle('signed-in',adminActive || !user.guest);
    $('history-shortcut').hidden=!state.revision;
    $('contact-hint').hidden=Boolean(state.revision);
    $('history-shortcut').querySelector('span').textContent=tr(user.guest?'saveChatHistory':'chatHistory');
    $('avatar').replaceChildren(adminActive && user.guest ? 'А' : initials || icon('person'));
    $('identity-title').textContent=user.name || (user.guest ? 'Гостевой профиль' : 'Мой профиль');
    $('identity-email').textContent=user.email || 'Без привязки почты';
    $('admin-actions').hidden=!adminActive;
    if (adminActive && user.guest) {
      $('identity-title').textContent='Администратор';
      $('identity-email').textContent='Доступ к панели открыт';
    }
    $('guest-actions').hidden=!user.guest || adminActive;
    $('logout').hidden=user.guest;
    profile.elements.name.value=user.name;
    profile.elements.phone.value=user.phone;
  }
  function passwordVisible(show) {
    $('auth-password').type=show ? 'text' : 'password';
    $('show-password').replaceChildren(icon(show ? 'eye-slash' : 'eye'));
    $('show-password').setAttribute('aria-label',show ? 'Скрыть пароль' : 'Показать пароль');
  }
  let verifying=false, retryAt=0, timer;
  const code=auth.elements.code, resend=$('resend-code');
  function countdown() {
    clearTimeout(timer);
    const seconds=Math.max(0,Math.ceil((retryAt-Date.now())/1000));
    resend.disabled=pending || seconds>0;
    resend.textContent=seconds ? 'Повторно через '+seconds+' с' : 'Отправить код ещё раз';
    if (seconds && verifying && dialog.open) timer=setTimeout(countdown,1000);
  }
  function verificationStep(active) {
    verifying=active;
    code.value='';
    code.required=active;
    $('code-step').hidden=!active;
    auth.elements.email.closest('label').hidden=active;
    $('auth-password').closest('.password-field').parentElement.hidden=active;
    $('auth-intro').hidden=active;
    $('auth-switch').hidden=active;
    $('reuse-label').hidden=active || mode!=='register' || !contacts || !(contacts.name || contacts.phone);
    if(active) {
      $('account-title').textContent='Подтвердите почту';
      $('code-address').textContent=auth.elements.email.value.trim();
      $('auth-submit').textContent='Подтвердить регистрацию';
      passwordVisible(false);
    }
    countdown();
  }
  async function sendCode() {
    if (pending || busy) return;
    if (auth.elements.password.value.trim().length<10) return notice('Пароль должен содержать не менее 10 символов.');
    pending=true;
    notice();
    dialog.querySelectorAll('button,input').forEach(node=>node.disabled=true);
    const submit=$('auth-submit'), label=submit.textContent;
    submit.textContent='Отправляем код…';
    try {
      const result=await request('/api/account/request-code',{email:auth.elements.email.value.trim()});
      retryAt=Date.now()+result.retryAfter*1000;
      verificationStep(true);
      $('code-status').textContent='Код отправлен. Он действует 10 минут. Если письма нет во входящих, проверьте папку «Спам».';
    } catch (e) {
      submit.textContent=label;
      notice(e.message==='Failed to fetch'?'Проверьте соединение и повторите попытку.':e.message);
    } finally {
      pending=false;
      dialog.querySelectorAll('button,input').forEach(node=>node.disabled=false);
      countdown();
      if (verifying) code.focus();
    }
  }
  resend.addEventListener('click',sendCode);
  $('change-address').addEventListener('click',()=>{show('register');auth.elements.email.focus();});
  function show(next) {
    mode=next;
    verificationStep(false);
    const home=next==='home', register=next==='register';
    notice();
    $('account-title').textContent=home ? 'Личный кабинет' : register ? 'Создать аккаунт' : 'Вход в аккаунт';
    $('account-home').hidden=!home;
    $('account-back').hidden=home;
    auth.hidden=home;
    $('auth-password').value='';
    passwordVisible(false);
    dialog.scrollTop=0;
    if (home) {
      refresh();
      historyPage(0);
      return;
    }
    $('auth-intro').textContent=register ? 'Укажите почту и придумайте пароль. Мы пришлём шестизначный код. Если письмо не придёт, проверьте папку «Спам».' :
      'Введите почту или логин и пароль от вашего аккаунта.';
    const identity=auth.elements.email;
    $('auth-identity').textContent=register ? 'Электронная почта' : 'Почта или логин';
    identity.type=register ? 'email' : 'text';
    identity.placeholder=register ? 'name@company.ru' : 'Почта или логин';
    if (register && identity.value.trim().toLowerCase()==='admin') identity.value='';
    $('auth-password').autocomplete=register ? 'new-password' : 'current-password';
    $('auth-password').minLength=register ? 10 : 1;
    $('auth-password').placeholder=register ? 'От 10 символов' : 'Введите пароль';
    $('auth-submit').textContent=register ? 'Получить код' : 'Войти';
    $('auth-switch').textContent=register ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться';
    updateCarry();
    $('reuse-label').hidden=!register || !contacts || !(contacts.name || contacts.phone);
    (auth.elements.email.value ? $('auth-password') : auth.elements.email).focus();
  }
  function open(next='home',form) {
    if (busy || pending || !state) return;
    auth.reset();
    if (form) {
      contacts={name:form.elements.name.value.trim(),phone:form.elements.phone.value.trim()};
      auth.elements.email.value=form.elements.email.value.trim();
    }
    $('profile-status').textContent='';
    $('profile-section').open=false;
    dialog.showModal();
    show(next);
    checkAdmin();
  }
  function resume() {
    dialog.close();
    location.hash='chat';
    requestAnimationFrame(()=>{
      $('chat-page').scrollIntoView({block:'start'});
      $('log').scrollTop=$('log').scrollHeight;
      if (!selected) $('message').focus({preventScroll:true});
    });
  }
  async function historyPage(offset) {
    const task=++loadNumber;
    $('history-more').hidden=true;
    if (!offset) list.replaceChildren(el('p','history-empty','Загружаем чаты…'));
    try {
      const {items,more}=await request('/api/account/history?offset='+offset);
      if (task!==loadNumber || !dialog.open) return;
      if (!offset) list.replaceChildren();
      for (const item of items) {
        const current=item.id===state.chatId;
        const row=button('','history-row',()=>{
          if (pending) return;
          if (current) resume();
          else change('/api/account/open',{id:item.id});
        });
        if (current) row.setAttribute('aria-current','true');
        const desc=el('span','history-description');
        const label=current ? 'Текущий' : item.stage==='results' ? 'Подбор готов' : 'В работе';
        desc.append(el('strong','',item.title),el('small','',label+' · '+date.format(item.touched)));
        row.append(icon('chat-left-text'),desc,icon('chevron-right'));
        list.append(row);
      }
      if (!list.childElementCount) list.append(el('p','history-empty','Здесь появятся чаты после первого сообщения помощнику.'));
      $('history-more').hidden=!more;
    } catch (e) {
      if (task!==loadNumber) return;
      if (!offset) list.replaceChildren();
      list.append(button('Обновить историю','secondary',event=>{event.currentTarget.remove();historyPage(offset);}));
      notice(e.message);
    }
  }
  async function change(path,data={}) {
    if (pending || busy) return;
    const editing=path.endsWith('/profile'), register=path.endsWith('/register');
    const authChange=register || path.endsWith('/login') || path.endsWith('/logout');
    pending=true;
    notice();
    $('profile-status').textContent='';
    dialog.querySelectorAll('button,input').forEach(node=>node.disabled=true);
    try {
      const updated=await request(path,data);
      if (path==='/api/account/login' && updated.redirect==='/admin') {
        auth.reset();
        dialog.close();
        location.assign('/admin');
        return;
      }
      if (path==='/api/admin/logout') {
        ++adminCheck;
        adminActive=false;
        refresh();
        changes?.postMessage('admin-logout');
        return;
      }
      const sameChat=updated.chatId===state.chatId;
      const draft=document.querySelector('#handoff .contact-form');
      const keep=sameChat && draft && (register || editing);
      const values=keep ? Object.fromEntries(new FormData(draft)) : {};
      const previous=state.account;
      state=updated;
      if (!sameChat) {
        $('message').value='';
        selected=state.receipts.at(-1)?.company || null;
      }
      feedback();
      render();
      if (keep) {
        const form=document.querySelector('#handoff .contact-form');
        for (const key of ['name','email','phone']) {
          if (form && values[key] && values[key]!==previous[key]) form.elements[key].value=values[key];
        }
      }
      if (authChange) changes?.postMessage('changed');
      if (editing) $('profile-status').textContent='Данные сохранены';
      else if (authChange) {
        auth.reset();
        contacts=null;
        $('profile-section').open=false;
        if (register && location.hash!=='#catalog' && (state.revision || selected)) {
          dialog.close();
          feedback('Аккаунт создан. История чатов сохранена.');
        } else show('home');
      } else resume();
    } catch(e) {
      if(!dialog.open)feedback(e.message,true);
      notice(e.message==='Failed to fetch' ? 'Связь прервалась. Попробуйте ещё раз.' : e.message);
    } finally {
      pending=false;
      dialog.querySelectorAll('button,input').forEach(node=>node.disabled=false);
      countdown();
    }
  }
  $('account-trigger').addEventListener('click',()=>open());
  $('history-shortcut').addEventListener('click',()=>open(state.account.guest ? 'register' : 'home'));
  $('register').addEventListener('click',()=>show('register'));
  $('login').addEventListener('click',()=>show('login'));
  $('account-back').addEventListener('click',()=>show('home'));
  $('auth-switch').addEventListener('click',()=>show(mode==='register' ? 'login' : 'register'));
  $('show-password').addEventListener('click',()=>passwordVisible($('auth-password').type==='password'));
  $('logout').addEventListener('click',()=>change('/api/account/logout'));
  $('open-admin').addEventListener('click',()=>location.assign('/admin'));
  $('logout-admin').addEventListener('click',()=>change('/api/admin/logout'));
  $('history-new').addEventListener('click',()=>change('/api/new'));
  $('history-more').addEventListener('click',()=>historyPage(list.childElementCount));
  auth.elements.carry.addEventListener('change',updateCarry);
  auth.elements.email.addEventListener('input',updateCarry);
  profile.addEventListener('submit',event=>{
    event.preventDefault();
    change('/api/account/profile',Object.fromEntries(new FormData(profile)));
  });
  profile.addEventListener('input',()=>{ $('profile-status').textContent='';notice(); });
  auth.addEventListener('submit',event=>{
    event.preventDefault();
    if (mode==='register' && !verifying) return sendCode();
    const data={email:auth.elements.email.value,password:auth.elements.password.value};
    if (mode==='register') data.code=code.value;
    if (mode==='login' && !$('carry-label').hidden) data.importChats=auth.elements.carry.checked;
    if (mode==='register' && contacts && auth.elements.reuse.checked) data.contacts=contacts;
    change('/api/account/'+mode,data);
  });
  dialog.addEventListener('cancel',event=>{ if (pending) event.preventDefault(); });
  dialog.addEventListener('click',event=>{
    const {clientX:x,clientY:y}=event;
    if (event.target!==dialog || pending || (x===0 && y===0)) return;
    const {left,right,top,bottom}=dialog.getBoundingClientRect();
    if (x<left || x>right || y<top || y>bottom) dialog.close();
  });
  dialog.addEventListener('close',()=>{
    clearTimeout(timer);
    ++loadNumber;
    auth.reset();
    contacts=null;
    list.replaceChildren();
  });
  changes?.addEventListener('message',event=>{
    if (event.data!=='admin-logout') return location.reload();
    ++adminCheck;
    adminActive=false;
    if (state) refresh();
  });
  window.addEventListener('pageshow',event=>{ if (event.persisted) location.reload(); });
  return {open,refresh,go:id=>change('/api/account/open',{id}),
    reloadHistory:()=>{if(dialog.open && mode==='home')historyPage(0)}};
}
