import {createRegistrationCodes} from './registration.mjs';
import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {newInterview} from './interview.mjs';

const day = 86400000;
const attemptWindow = 60_000;
const maxAttemptBuckets = 1024;
const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const invalidLogin = () => fail(401, 'Неверный логин или пароль.');
const stale = () => fail(409, 'Другой диалог уже открыт. Обновите страницу.');
const credentials = async (password, salt) => derive(password, salt, 64, {
  N:32768, r:8, p:3, maxmem:64 * 1024 * 1024,
});

export async function hashAdminPassword(password) {
  if (!password || password.length>256) throw Error('Проверьте длину пароля администратора.');
  const salt=randomBytes(16).toString('hex');
  return salt+':'+(await credentials(password,salt)).toString('hex');
}

function contactFields(body) {
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g,' ') : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (name.length > 150 || (name && !/^[\p{L}][\p{L}\p{M} .’'-]*$/u.test(name)))
    fail(422,'Проверьте написание имени.');
  if (phone && (phone.length > 24 || !/^\+?[\d ()-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g,''))))
    fail(422,'Введите телефон с кодом города или оператора.');
  return {name,phone};
}

export function createAccounts(db, env, sendCode) {
  const codes=createRegistrationCodes(sendCode);
  // A chat ID is only a selector. A separate, revocable cookie authenticates the browser.
  if (!db.prepare('PRAGMA table_info(sessions)').all().some(c => c.name === 'owner')) {
    db.exec('ALTER TABLE sessions ADD COLUMN owner TEXT');
  }
  db.exec('CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE, salt TEXT, verifier TEXT, '+
    "name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);" +
    'CREATE TABLE IF NOT EXISTS browsers (token TEXT PRIMARY KEY, owner TEXT NOT NULL, chat TEXT NOT NULL, expires INTEGER NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS browsers_owner ON browsers(owner);'+
    'CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner, touched DESC)');
  const find = db.prepare('SELECT b.owner, b.chat, b.token, a.email, a.name, a.phone FROM browsers b ' +
    'JOIN accounts a ON a.id=b.owner JOIN sessions s ON s.id=b.chat AND s.owner=b.owner WHERE b.token=? AND b.expires>?');
  const lookup = db.prepare('SELECT state, revision FROM sessions WHERE id=? AND owner=?');
  const addChat = db.prepare('INSERT INTO sessions(id,revision,state,touched,owner) VALUES(?,0,?,?,?)');
  db.exec('CREATE TABLE IF NOT EXISTS project_trash (chat TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, stamp INTEGER NOT NULL)');
  const last = db.prepare('SELECT id FROM sessions WHERE owner=? AND revision>0 AND id NOT IN (SELECT chat FROM project_trash) ORDER BY touched DESC, rowid DESC LIMIT 1');
  const historyList = db.prepare("SELECT id, touched, revision, json_extract(state,'$.stage') stage, "+
    "substr(coalesce(nullif(json_extract(state,'$.brief.problem'),''), json_extract(state,'$.messages[0].text'), 'Новый чат'),1,120) title "+
    'FROM sessions WHERE owner=? AND revision>0 AND id NOT IN (SELECT chat FROM project_trash) ORDER BY touched DESC, rowid DESC LIMIT 31 OFFSET ?');
  const trashList=db.prepare("SELECT id,touched,revision,json_extract(state,'$.stage') stage,"+
    "substr(coalesce(nullif(json_extract(state,'$.brief.problem'),''), json_extract(state,'$.messages[0].text'), 'Новый чат'),1,120) title "+
    'FROM sessions JOIN project_trash ON chat=id WHERE owner=? ORDER BY stamp DESC LIMIT 31 OFFSET ?');
  const adminHash=env.ADMIN_PASSWORD_HASH;
  if (adminHash && !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(adminHash))
    throw Error('Не удалось прочитать ADMIN_PASSWORD_HASH.');
  const attempts = new Map();
  const dummySalt = randomBytes(16).toString('hex');
  let deriving = 0;
  function atomic(callback) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = callback(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  function pruneAttempts(now) {
    // Buckets have a fixed window and are inserted in expiry order.
    for (const [ip,bucket] of attempts) {
      if (now < bucket.until) break;
      attempts.delete(ip);
    }
  }
  function prune() {
    const now = Date.now();
    db.prepare('DELETE FROM browsers WHERE expires<=?').run(now);
    // Keep an administrator-created project pilot while its invited manager
    // still has a live grant, even if the original guest browser has expired.
    const pilots=env.DEAL_AI_MANAGER==='1'&&db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('deals','deal_links','element_invitations','leads')").get().n===4;
    db.prepare('DELETE FROM sessions WHERE touched<? AND (owner IS NULL OR owner IN ' +
      '(SELECT id FROM accounts WHERE email IS NULL))'+(pilots?
        " AND NOT EXISTS (SELECT 1 FROM deals d JOIN leads l ON l.id=d.id JOIN element_invitations i ON i.deal=d.id JOIN deal_links g ON g.deal=d.id "+
        "WHERE d.chat=sessions.id AND d.company='m11' AND d.closed=0 AND json_extract(l.payload,'$.contacts.company')='Пилот с представителем' AND g.expires>?)":''))
      .run(now - 7*day,...(pilots?[now]:[]));
    db.exec('DELETE FROM browsers WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE id=browsers.chat);'+
      'DELETE FROM accounts WHERE email IS NULL AND NOT EXISTS (SELECT 1 FROM sessions WHERE owner=accounts.id)');
    pruneAttempts(performance.now());
  }
  function read(req) {
    const raw = req.headers.cookie?.match(/(?:^|;\s*)kv_session=([a-f0-9-]{36,64})(?:;|$)/)?.[1];
    return raw && find.get(digest(raw),Date.now());
  }
  function createChat(owner, cloudReady) {
    const id = randomUUID(), state = newInterview();
    state.mode = cloudReady ? 'script' : 'local';
    addChat.run(id,JSON.stringify(state),Date.now(),owner);
    return id;
  }
  function issue(res, owner, chat, days) {
    const secret = randomBytes(32).toString('hex');
    const token = digest(secret);
    db.prepare('INSERT INTO browsers VALUES (?,?,?,?)').run(token,owner,chat,Date.now()+days*day);
    res.setHeader('Set-Cookie','kv_session='+secret+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+(days*86400)+
      (env.COOKIE_SECURE==='true' ? '; Secure' : ''));
    return find.get(token,Date.now());
  }
  function guest(req, res, cloudReady) {
    const owner = randomUUID();
    db.prepare('INSERT INTO accounts(id,created) VALUES(?,?)').run(owner,Date.now());
    // Adopt a pre-upgrade browser's unclaimed chat exactly once. Never trust a new chat ID as a credential.
    const legacy = req?.headers.cookie?.match(/(?:^|;\s*)kv_session=([a-f0-9-]{36})(?:;|$)/)?.[1];
    const claimed = legacy && db.prepare('UPDATE sessions SET owner=? WHERE id=? AND owner IS NULL AND touched>?')
      .run(owner,legacy,Date.now()-7*day).changes;
    return issue(res, owner, claimed ? legacy : createChat(owner,cloudReady),7);
  }
  function start(req,res,cloudReady) {
    return atomic(() => guest(req,res,cloudReady));
  }
  function session(ctx) {
    return JSON.parse(lookup.get(ctx.chat,ctx.owner).state);
  }
  function profile(ctx) {
    return {guest:!ctx.email, email:ctx.email||'', name:ctx.name, phone:ctx.phone, hasHistory:Boolean(last.get(ctx.owner))};
  }
  function history(ctx, offset,trash=false) {
    const items = (trash?trashList:historyList).all(ctx.owner,offset);
    return {items:items.slice(0,30),more:items.length>30};
  }
  function changeChat(ctx, id, cloudReady) {
    if (id !== null && (typeof id !== 'string' || !lookup.get(id,ctx.owner))) fail(404,'Диалог не найден.');
    if(id&&db.prepare('SELECT 1 FROM project_trash WHERE chat=?').get(id))fail(409,'Сначала восстановите заказ из корзины.');
    const chat = id ?? (lookup.get(ctx.chat,ctx.owner).revision ? createChat(ctx.owner,cloudReady) : ctx.chat);
    db.prepare('UPDATE browsers SET chat=? WHERE token=?').run(chat,ctx.token);
    return {...ctx,chat};
  }
  function trash(ctx,id,restore,cloudReady){
    return atomic(()=>{
      if(typeof id!=='string'||!lookup.get(id,ctx.owner)?.revision)fail(404,'Заказ не найден.');
      if(restore){
        db.prepare('DELETE FROM project_trash WHERE chat=?').run(id);
        return ctx;
      }
      if(db.prepare('SELECT 1 FROM browsers WHERE chat=? AND token<>? AND expires>?').get(id,ctx.token,Date.now()))
        fail(409,'Заказ открыт на другом устройстве. Сначала закройте его там.');
      db.prepare('INSERT OR IGNORE INTO project_trash VALUES (?,?)').run(id,Date.now());
      return id===ctx.chat?changeChat(ctx,last.get(ctx.owner)?.id??null,cloudReady):ctx;
    });
  }
  function update(ctx,body) {
    const {name,phone} = contactFields(body);
    db.prepare('UPDATE accounts SET name=?, phone=? WHERE id=?').run(name,phone,ctx.owner);
    return {...ctx,name,phone};
  }
  function limit(req) {
    const ip = (env.TRUST_PROXY==='1' && req.headers['x-real-ip']) || req.socket.remoteAddress || '';
    const now = performance.now();
    let bucket = attempts.get(ip);
    if (!bucket || now >= bucket.until) {
      if (bucket) attempts.delete(ip);
      if (attempts.size >= maxAttemptBuckets) pruneAttempts(now);
      // Keep the rate limit of active addresses even when the map is full.
      if (attempts.size >= maxAttemptBuckets) fail(429,'Слишком много попыток. Попробуйте через минуту.');
      bucket={count:0,until:now+attemptWindow};
      attempts.set(ip,bucket);
    }
    if (++bucket.count>10 || deriving>=3) fail(429,'Слишком много попыток. Попробуйте через минуту.');
  }
  async function deriveLimited(password,salt) {
    deriving++;
    try { return await credentials(password,salt); } finally { deriving--; }
  }
  async function verifyAdmin(req,password) {
    limit(req);
    if (typeof password!=='string' || !password || password.length>256) invalidLogin();
    if (adminHash) {
      const [salt,verifier]=adminHash.split(':');
      if (!timingSafeEqual(await deriveLimited(password,salt),Buffer.from(verifier,'hex'))) invalidLogin();
    } else if (!env.ADMIN_PASSWORD || !timingSafeEqual(Buffer.from(digest(password)),Buffer.from(digest(env.ADMIN_PASSWORD)))) {
      invalidLogin();
    }
  }
  async function requestCode(ctx,req,body) {
    if (ctx.email) fail(409,'Вы уже вошли. Обновите страницу.');
    limit(req);
    const email=typeof body.email==='string' ? body.email.trim().toLowerCase() : '';
    if (db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))
      fail(409,'Эта почта уже используется. Войдите в аккаунт.');
    const ip=(env.TRUST_PROXY==='1' && req.headers['x-real-ip']) || req.socket.remoteAddress || '';
    return codes.request(ctx.token,email,ip);
  }
  async function authenticate(ctx,req,res,body,register,cloudReady) {
    if (ctx.email) fail(409,'Вы уже вошли. Обновите страницу.');
    limit(req);
    const email = typeof body.email==='string' ? body.email.trim().toLowerCase() : '';
    const password = body.password;
    if (email.length>254 || !/^[^\s<>,;@"\\]+@[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,}$/i.test(email)) fail(422,'Проверьте адрес почты.');
    if (typeof password!=='string' || password.length>256 || password.trim().length<10)
      fail(422,'Длина пароля должна быть от 10 до 256 символов.');
    const account=db.prepare('SELECT id,salt,verifier FROM accounts WHERE email=?').get(email);
    if (register) {
      if (account) fail(409,'Эта почта уже используется. Войдите в аккаунт.');
      if (body.contacts) contactFields(body.contacts);
      codes.consume(ctx.token,email,body.code);
    }
    const salt=register ? randomBytes(16).toString('hex') : (account?.salt || dummySalt);
    const hashed=await deriveLimited(password,salt);
    if (!register && (!account || !timingSafeEqual(hashed,Buffer.from(account.verifier,'hex')))) invalidLogin();
    return atomic(()=>{
      if (read(req)?.chat!==ctx.chat) stale();
      let owner=ctx.owner, chat=ctx.chat;
      if (register) {
        if (db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email)) fail(409,'Эта почта уже используется. Войдите в аккаунт.');
        db.prepare('UPDATE accounts SET email=?,salt=?,verifier=? WHERE id=? AND email IS NULL')
          .run(email,salt,hashed.toString('hex'),owner);
        if (body.contacts) update(ctx,body.contacts);
      } else {
        owner=account.id;
        const hasChats=last.get(ctx.owner);
        if (hasChats && typeof body.importChats!=='boolean') fail(409,'Выберите, переносить ли гостевые чаты.');
        const carry = body.importChats===true && hasChats;
        if (carry) {
          db.prepare('UPDATE sessions SET owner=? WHERE owner=? AND revision>0').run(owner,ctx.owner);
        }
        if (!carry || !lookup.get(chat,owner)) chat=last.get(owner)?.id ?? createChat(owner,cloudReady);
        db.prepare('DELETE FROM sessions WHERE owner=?').run(ctx.owner);
        db.prepare('DELETE FROM accounts WHERE id=? AND email IS NULL').run(ctx.owner);
      }
      db.prepare('DELETE FROM browsers WHERE owner=?').run(ctx.owner);
      return issue(res,owner,chat,30);
    });
  }
  function logout(ctx,res,cloudReady) {
    return atomic(()=>{
      db.prepare('DELETE FROM browsers WHERE token=?').run(ctx.token);
      return guest(null,res,cloudReady);
    });
  }
  return {read,start,session,profile,changeChat,history,trash,update,requestCode,authenticate,verifyAdmin,logout,prune};
}
