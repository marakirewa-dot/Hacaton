import {randomBytes, randomUUID} from 'node:crypto';
import {profiles, publishProfile, catalogInfo, companySite} from './matching.mjs';
import {yandexSettings, understand} from './yandex.mjs';
import {newInterview} from './interview.mjs';
import {createAdminMail} from './admin-mail.mjs';

const clean = (s, n = 250) => typeof s === 'string' ? s.trim().slice(0, n) : '';
const tags = s => (Array.isArray(s) ? s : clean(s, 3000).split(',')).map(v => clean(v, 120)).filter(Boolean).slice(0, 60);
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const cookie = 'acrkk_admin_sid';
const defaults = {
  brandTitle: 'Связка', brandSub: 'Бизнес-ассистент',
  brandMeta: 'От задачи до результата в одном чате. Бизнес-ассистент составит ТЗ и подберёт исполнителя из каталога АЦРКК.',
  welcomeTitle: 'Что хочется упростить в работе?', associationContact: '',
};
function profileFrom(body) {
  const prev = profiles.find(p => p.id === body.id);
  if (body.id && !prev) fail(404, 'Профиль не найден.');
  const name = clean(body.name, 140), task = clean(body.task, 2400);
  if (!name || !task) fail(422, 'Заполните название компании и задачу.');
  const input = clean(body.website_url ?? prev?.website_url, 800);
  const website = companySite(input);
  if (input && !website) fail(422, 'Укажите прямой адрес сайта компании с https:// или оставьте поле пустым.');
  const email = clean(body.business_email ?? prev?.business_email, 254);
  if (email && !/^[^\s@,;<>]+@[a-z\d.-]+\.[a-z]{2,}$/i.test(email)) fail(422, 'Проверьте почту компании.');
  return {
    id: 'custom-' + randomUUID(), listing_category: 'landing_member', membership_sources: [{url:catalogInfo.url}],
    metrics: [], evidence: [], catalog_solutions: [], ...prev,
    name, task, website_url: website || null, profile_sources: website ? [website] : prev?.profile_sources || [],
    business_email: email || null, primary_group: clean(body.primary_group) || prev?.primary_group || 'ИТ-решения',
    specialization: clean(body.specialization) || prev?.specialization || 'ИТ-решения',
    qualification_note: clean(body.qualification_note ?? prev?.qualification_note, 650),
    skills: tags(body.skills ?? prev?.skills), industries: tags(body.industries ?? prev?.industries),
  };
}
function leadView(row) {
  const p = JSON.parse(row.payload);
  return {leadId: row.id, createdAt: p.consentAt, status: row.status, contact: p.contacts, brief: p.brief,
    selectedCompanies:[{company_id: row.company, name: p.name, matchPercent: p.score}], criteria:p.criteria};
}

export function createAdmin(db, env, cloudFetch, mailboxTransport) {
  const enabled = Boolean(env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD);
  const startedAt = new Date().toISOString();
  const tokens = new Map();
  db.exec('CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  for (const row of db.prepare('SELECT payload FROM profiles').all()) publishProfile(JSON.parse(row.payload));
  const config = JSON.parse(db.prepare("SELECT payload FROM settings WHERE id='runtime'").get()?.payload || '{}');
  const initial = yandexSettings(env);
  let yandex = {folderId:initial.folder || '', model:initial.model || 'deepseek-v4.1-flash',
    agentId:initial.promptId || '', customSystemPrompt:'', ...config.yandex};
  let site = {...defaults, ...config.site};
  // Respect custom names while upgrading stored defaults from previous releases.
  if (site.brandTitle==='Код внедрения') site.brandTitle=defaults.brandTitle;
  if (site.brandSub==='Навигатор решений') site.brandSub=defaults.brandSub;
  if(site.brandMeta==='Найдите исполнителя для задачи вашего бизнеса среди участников Ассоциации цифрового развития.')site.brandMeta=defaults.brandMeta;
  const settingsFor = y => ({...initial, key:y.apiKey || initial.key, folder:y.folderId,
    model:y.model, promptId:y.agentId, extraInstructions:y.customSystemPrompt,
    skills:y.folderId === initial.folder ? initial.skills : []});
  const handleMail = createAdminMail(db, env, () => settingsFor(yandex), cloudFetch, mailboxTransport);
  const publicSite = () => Object.fromEntries(Object.keys(defaults).map(k => [k,site[k]]));
  const masked = () => ({site:{...publicSite(), telegramChatId:site.telegramChatId, hasToken:!!site.telegramBotToken},
    yandex:{folderId:yandex.folderId, model:yandex.model, agentId:yandex.agentId, customSystemPrompt:yandex.customSystemPrompt,
      configured: !!(settingsFor(yandex).key && yandex.folderId)}});
  function parseYandex(input) {
    const next = {...yandex};
    for (const k of ['folderId','model','agentId','customSystemPrompt','apiKey']) {
      if (typeof input[k] !== 'string') continue;
      const value = clean(input[k], k === 'customSystemPrompt' ? 8000 : 300);
      if (k === 'apiKey' && !value) continue;
      if (k !== 'customSystemPrompt' && /[\r\n]/.test(value)) fail(422, 'Проверьте параметры подключения.');
      next[k] = value;
    }
    if (!next.model) fail(422, 'Укажите модель.');
    return next;
  }
  async function telegram(text) {
    if (!site.telegramBotToken || !site.telegramChatId) return false;
    try {
      const res = await fetch('https://api.telegram.org/bot' + site.telegramBotToken + '/sendMessage', {
        method:'POST', headers:{'Content-Type':'application/json'}, redirect:'error', signal: AbortSignal.timeout(6000),
        body: JSON.stringify({chat_id:site.telegramChatId, text}),
      });
      return res.ok && (await res.json()).ok;
    } catch { return false; }
  }
  function setCookie(res,value) {
    res.setHeader('Set-Cookie', cookie + '=' + value +
      '; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=' + (value ? 28800 : 0) + (env.COOKIE_SECURE === 'true' ? '; Secure' : ''));
  }
  function startSession(res,json) {
    const id = randomBytes(32).toString('hex');
    tokens.set(id, Date.now() + 28800000);
    setCookie(res,id);
    return json(200, {ok:true,redirect:'/admin'});
  }
  async function handle({req, res, path, json, body, deals,journey,accounts,active}) {
    if (!enabled) fail(404, 'Страница не найдена.');
    const now = Date.now();
    for (const [id, until] of tokens) if (until <= now) tokens.delete(id);
    const sid = req.headers.cookie?.match(/(?:^|;\s*)acrkk_admin_sid=([a-f0-9]{64})(?:;|$)/)?.[1];
    const post = req.method === 'POST';
    if (req.method === 'GET' && path === '/api/admin/session')
      return json(200, {authenticated:tokens.has(sid)});
    if (post && path === '/api/admin/logout') {
      tokens.delete(sid);
      setCookie(res,'');
      return json(200, {ok:true});
    }
    if (!tokens.has(sid)) fail(401, 'Войдите в панель администратора.');
    if(deals?.autonomous&&post&&path==='/api/admin/element/chat'){
      if(env.COOKIE_SECURE==='true'&&!req.headers.origin?.startsWith('https://'))fail(403,'Откройте сайт по HTTPS.');
      // Only a pilot created by this project's authenticated team has this participant.
      // A caller cannot turn a public or personal lead into a project conversation.
      return await deals.handle({req,res,path,json,accounts,readBody:async()=>body,projectPilot:true});
    }
    if(deals && post && ['/api/admin/element','/api/admin/element/send'].includes(path)){
      if(env.COOKIE_SECURE==='true'&&!req.headers.origin?.startsWith('https://'))fail(403,'Откройте сайт по HTTPS.');
      const mail=await handleMail('status',{});
      if(!mail.connected)fail(409,'Подключите почту сайта в разделе «Почта».');
      if(path==='/api/admin/element'){
        const draft=deals.element.prepare(req,res,accounts,body.address);
        journey?.log(draft.chatId,'brief','partner');
        return json(200,draft);
      }
      const ctx=accounts.read(req);
      if(!ctx||ctx.chat!==body.chatId||active.has(ctx.chat))fail(409,'Откройте подготовленный диалог.');
      deals.create(req,ctx,accounts.session(ctx),body,true);
      journey?.log(ctx.chat,'lead');
      return json(200,{ok:true});
    }
    if(deals && post && path==='/api/admin/partners'){
      if(deals.autonomous&&body.company!=='m11')fail(409,'В деморежиме все заявки идут на почту проекта. Можно сохранить только согласованный адрес «Пятого Элемента».');
      if(!profiles.some(c=>c.id===body.company)||body.confirm!==true)fail(422,'Выберите компанию и подтвердите адрес.');
      if(body.address&&!(await handleMail('status',{})).connected)fail(409,'Подключите почту сайта.');
      return json(200,{partners:deals.element.configure(body.company,body.address)});
    }
    if(deals && path==='/api/admin/finance'){
      if(post)return json(200,await deals.moderate(body));
      if(req.method==='GET')return json(200,deals.finance());
    }
    if (post && path.startsWith('/api/admin/mail/')) {
      if (env.COOKIE_SECURE === 'true' && !req.headers.origin?.startsWith('https://')) fail(403,'Откройте почту по HTTPS.');
      const action=path.slice('/api/admin/mail/'.length);
      try {
        return json(200,await handleMail(action,body));
      } catch (e) {
        if(action==='verify' && e.check)return json(e.status,{error:e.message,check:e.check});
        throw e;
      }
    }
    if (req.method === 'GET' && path === '/api/admin/state') {
      const leads = db.prepare('SELECT * FROM leads ORDER BY updated DESC').all().map(leadView);
      const activeChatSessions = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE revision > 0 AND touched >= ?').get(now - 86400000).n;
      return json(200, {ok:true, startedAt, activeChatSessions, demoFinance:!!deals, partners:deals?.element.routes(),
        aiManager:!!deals?.autonomous,elementInvite:deals?.element.invitation(accounts.read(req)?.owner),
        journey:journey?.report(),config:masked(), leads, companies:profiles});
    }
    if (post && path === '/api/admin/company') {
      const profile = profileFrom(body);
      db.prepare('INSERT OR REPLACE INTO profiles VALUES (?,?)').run(profile.id, JSON.stringify(profile));
      publishProfile(profile);
      return json(200, {ok:true, count:profiles.length});
    }
    if (post && path === '/api/admin/config') {
      const next = {...site};
      const nextYandex = parseYandex(body.yandex || {});
      for (const k of [...Object.keys(defaults), 'telegramBotToken', 'telegramChatId']) {
        if (typeof body.site?.[k] !== 'string') continue;
        const value = clean(body.site[k], 300);
        if (k === 'telegramBotToken') {
          if (!value) continue;
          if (!/^\d+:[\w-]+$/.test(value)) fail(422, 'Проверьте токен Telegram.');
        }
        next[k] = value || defaults[k] || '';
      }
      db.prepare("INSERT OR REPLACE INTO settings VALUES ('runtime',?)").run(JSON.stringify({site:next, yandex:nextYandex}));
      site = next;
      yandex = nextYandex;
      return json(200, {ok:true, config:masked()});
    }
    if (post && path === '/api/admin/test-yandex') {
      const settings = settingsFor(parseYandex(body));
      if (!settings.key || !settings.folder) fail(422, 'Задайте ключ и Folder ID.');
      try {
        await understand(settings, newInterview(), 'Нужен учёт остатков в магазине.', cloudFetch);
        return json(200, {ok:true, provider:settings.model, latencyMs:Date.now()-now, reply:'Модель ответила в формате брифа.'});
      } catch { fail(502, 'Модель не вернула бриф. Проверьте доступ и настройки.'); }
    }
    if (post && path === '/api/admin/test-telegram') {
      if (!await telegram('Проверка уведомлений сервиса «Связка».')) fail(502, 'Проверьте настройки Telegram.');
      return json(200, {ok:true});
    }
    if (req.method === 'DELETE' && path.startsWith('/api/admin/lead/')) {
      const id = decodeURIComponent(path.slice('/api/admin/lead/'.length));
      if(deals?.protectedDeal(id))fail(409,'У заявки есть история расчётов.');
      if (!db.prepare("DELETE FROM leads WHERE id = ? AND status != 'sending'").run(id).changes) fail(409, 'Заявка отсутствует или уже отправляется.');
      return json(200, {ok:true});
    }
    fail(404, 'Страница не найдена.');
  }
  return {enabled, handle, startSession, publicSite, sendCode:handleMail.sendCode, settings:() => settingsFor(yandex),
    notify:id => telegram('Новая заявка ' + id + '. Бриф и контакты доступны в панели администратора.')};
}
