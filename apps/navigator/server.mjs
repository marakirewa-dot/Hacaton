import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync, createReadStream} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {newInterview, publicInterview, cleanMessage, applyAnswer, beginRevision, showMatches, labels} from './lib/interview.mjs';
import {members, catalogInfo, publicProfile, rankCompanies} from './lib/matching.mjs';
import {understand} from './lib/yandex.mjs';
import {createAdmin} from './lib/admin.mjs';
import {advise} from './lib/advisor.mjs';
import {serviceReply, tryLocalIntake} from './lib/router.mjs';
import {withLocalAI} from './lib/windows-ai.mjs';
import {contactsFrom, smtpFrom, createOutbox} from './lib/leads.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const assets = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/admin.js', ['public/admin.js', 'text/javascript; charset=utf-8']],
  ['/documents.js', ['public/documents.js', 'text/javascript; charset=utf-8']],
  ...['pdf','pdf.worker'].map(name => ['/' + name + '.min.mjs',
    ['node_modules/pdfjs-dist/build/' + name + '.min.mjs', 'text/javascript']]),
  ['/style.css', ['public/style.css', 'text/css; charset=utf-8']],
  ['/relief.jpg', ['public/relief.jpg', 'image/jpeg']],
  ['/icons/bootstrap-icons.min.css', ['node_modules/bootstrap-icons/font/bootstrap-icons.min.css', 'text/css']],
  ...['woff2', 'woff'].map(ext => ['/icons/fonts/bootstrap-icons.' + ext,
    ['node_modules/bootstrap-icons/font/fonts/bootstrap-icons.' + ext, 'font/' + ext]]),
  ...['cyrillic', 'latin'].map(script => ['/fonts/' + script + '.woff2',
    ['node_modules/@fontsource-variable/inter/files/inter-' + script + '-wght-normal.woff2', 'font/woff2']]),
]);
function httpError(status, message) { return Object.assign(new Error(message), {status}); }
async function readBody(req, max = 16000) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > max) throw httpError(413, 'Сообщение слишком большое.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  throw httpError(400, 'Не удалось прочитать запрос.');
}

export function createApp({env = process.env, dbPath = env.DB_PATH || resolve(root, '.local', 'navigator.sqlite'),
  cloudFetch = fetch, smtp = smtpFrom(env)} = {}) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), {recursive: true});
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; ' +
    'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, revision INTEGER, state TEXT NOT NULL)');
  if (!db.prepare('PRAGMA table_info(sessions)').all().some(c => c.name === 'touched')) {
    db.exec('ALTER TABLE sessions ADD COLUMN touched INTEGER NOT NULL DEFAULT 0');
    db.prepare('UPDATE sessions SET touched=?').run(Date.now());
  }
  const expire = db.prepare('DELETE FROM sessions WHERE touched < ?');
  const prune = () => expire.run(Date.now() - 7 * 86400000);
  prune();
  const cleaner = setInterval(prune, 3600000);
  cleaner.unref();
  const lookup = db.prepare('SELECT state FROM sessions WHERE id = ?');
  const insert = db.prepare('INSERT INTO sessions VALUES (?, 0, ?, ?)');
  const persist = db.prepare('UPDATE sessions SET revision = ?, state = ?, touched = ? WHERE id = ? AND revision = ?');
  const outbox = createOutbox(db, smtp);
  const admin = createAdmin(db, env, cloudFetch);
  const active = new Set();
  let flushing = false;
  const tick = async () => {
    if (flushing) return;
    flushing = true;
    try { await outbox.flush(); } finally { flushing = false; }
  };
  const worker = setInterval(() => tick().catch(() => console.error('Ошибка обработки почтовой очереди.')), 12000);
  worker.unref();

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (status, data) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify(data));
    };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const settings = admin.settings();
      const cloudReady = Boolean(settings.key && settings.folder);
      const snapshot = (session, state) => ({...publicInterview(state), labels, catalog:catalogInfo, site:admin.publicSite(),
        mailReady:Boolean(smtp), inbox:admin.enabled, cloudReady, receipts:outbox.list(session, state.resultRevision ?? state.revision)});
      const adminPage = admin.enabled && (['/admin','/admin/','/ip.admin'].includes(path) ||
        (path === '/' && req.headers.host?.startsWith('admin.')));
      if (['GET','HEAD'].includes(req.method) && (assets.has(path) || adminPage)) {
        const [file, type] = adminPage ? ['public/admin.html','text/html; charset=utf-8'] : assets.get(path);
        if (adminPage) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        }
        const stream = createReadStream(resolve(root, file));
        stream.once('error', () => { if (!res.headersSent) json(404, {error: 'Файл не найден.'}); else res.destroy(); });
        stream.once('open', () => {
          res.writeHead(200, {'Content-Type': type, 'Cache-Control': adminPage ? 'no-store' : path === '/' ? 'no-cache' : 'private, max-age=60'});
          stream.pipe(res);
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/catalog') return json(200, {info: catalogInfo, companies: members.map(publicProfile)});
      if (req.method === 'GET' && ['/healthz','/api/health'].includes(path)) return json(200, {ok:true,
        yandex:{configured:cloudReady, model:settings.model, skills:settings.skills.length}, site:admin.publicSite(), stats:catalogInfo});
      if (path.startsWith('/api/admin/')) {
        if (req.method !== 'GET' && !['http://' + req.headers.host,'https://' + req.headers.host].includes(req.headers.origin))
          throw httpError(403, 'Откройте панель на сайте.');
        const body = req.method === 'POST' && !['/api/admin/logout','/api/admin/test-telegram'].includes(path)
          ? await readBody(req, 65536) : {};
        return await admin.handle({req,res,path,json,body});
      }
      if (!['/api/session', '/api/turn', '/api/leads', '/api/new'].includes(path)) throw httpError(404, 'Страница не найдена.');
      const reading = req.method === 'GET' && path === '/api/session';
      if (!reading) {
        if (req.method !== 'POST' || path === '/api/session') throw httpError(405, 'Метод не поддерживается.');
        const origin = req.headers.origin;
        if (![ 'http://' + req.headers.host, 'https://' + req.headers.host ].includes(origin) ||
            req.headers['content-type']?.split(';')[0] !== 'application/json') throw httpError(403, 'Откройте форму на сайте.');
      }
      let session = req.headers.cookie?.match(/(?:^|;\s*)kv_session=([a-f\d-]{36})(?:;|$)/)?.[1];
      let row = session && lookup.get(session);
      if (path === '/api/new' || (reading && !row)) {
        session = randomUUID();
        const state = newInterview();
        state.mode = cloudReady ? 'script' : 'local';
        row = {state: JSON.stringify(state)};
        insert.run(session, row.state, Date.now());
        const secure = req.socket.encrypted || env.COOKIE_SECURE === 'true' ? '; Secure' : '';
        res.setHeader('Set-Cookie', 'kv_session=' + session + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800' + secure);
      }
      if (!row) throw httpError(401, 'Обновите страницу для начала диалога.');
      const state = JSON.parse(row.state);
      if (reading || path === '/api/new') return json(200, snapshot(session, state));
      const body = await readBody(req);
      if (path === '/api/turn' && body.requestId && state.lastRequest === body.requestId) return json(200, snapshot(session, state));
      if (body.revision !== state.revision || active.has(session)) throw httpError(409, 'Диалог обновился. Проверьте последнюю реплику.');
      if (path === '/api/leads') {
        const match = state.stage === 'results' && rankCompanies(state.brief, state.needs).find(c => c.id === body.companyId);
        if (!match) throw httpError(400, 'Выберите компанию из текущих рекомендаций.');
        let contacts;
        try { contacts = contactsFrom(body); } catch (error) { throw httpError(422, error.message); }
        const id = outbox.enqueue(session, state.resultRevision ?? state.revision, match, state.brief, contacts, admin.notify);
        await outbox.deliver(id);
        return json(200, snapshot(session, state));
      }
      if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9-]{8,70}$/.test(body.requestId)) throw httpError(400, 'Не указан идентификатор сообщения.');
      active.add(session);
      try {
        state.mode = cloudReady ? 'script' : 'local';
        if (body.action === 'match' && state.stage === 'intake' && state.brief.problem) showMatches(state, true);
        else if (body.action === 'refine' && state.stage === 'results') beginRevision(state);
        else if (['consult','pilot'].includes(body.action) && state.stage === 'results') {
          const pilot = body.action === 'pilot';
          if (!pilot && (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1800))
            throw httpError(400, 'Введите вопрос длиной до 1800 символов.');
          const question = pilot ? 'Как проверить решение до внедрения?' : cleanMessage(body.text);
          const quick = !pilot && serviceReply(state,question);
          const answer = quick ? {text:quick,mode:state.mode} :
            (pilot && state.pilot) || await advise(settings,state,question,pilot,cloudFetch);
          if (pilot && answer.mode === 'yandex') state.pilot = answer;
          state.resultRevision ??= state.revision;
          state.mode = answer.mode;
          state.messages.push({role:'user',text:question}, {role:'assistant',text:answer.text});
        }
        else if (body.action === 'say' && state.stage === 'intake') {
          if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1800) throw httpError(400, 'Введите сообщение длиной до 1800 символов.');
          const text = cleanMessage(body.text);
          if (!tryLocalIntake(state,text)) {
            let extracted = null;
            if (cloudReady) {
              try { extracted = await understand(settings, state, text, cloudFetch); } catch {
                console.warn('AI Studio не вернула полный ответ. Диалог продолжен локально.');
              }
            }
            state.mode = extracted ? 'yandex' : cloudReady ? 'fallback' : 'local';
            applyAnswer(state, text, extracted);
          }
        } else throw httpError(400, 'Это действие сейчас недоступно.');
        state.lastRequest = body.requestId;
        state.revision++;
        if (state.messages.length > 100) state.messages = state.messages.slice(-100);
        if (!persist.run(state.revision, JSON.stringify(state), Date.now(), session, body.revision).changes) {
          throw httpError(409, 'Диалог изменился в другой вкладке.');
        }
        json(200, snapshot(session, state));
      } finally { active.delete(session); }
    } catch (error) {
      if (!error.status) console.error('Не удалось обработать запрос.', error.code || error.name);
      if (!res.headersSent) json(error.status || 500, {error: error.status ? error.message : 'Не удалось обработать запрос. Попробуйте ещё раз.'});
    }
  });
  server.on('close', () => { clearInterval(worker); clearInterval(cleaner); smtp?.transport.close?.(); db.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const server = createApp({env:withLocalAI(process.env)});
  server.listen(port, host, () => console.log('Код внедрения · http://' + host + ':' + port));
}
