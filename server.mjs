import {createServer} from 'node:http';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
import {createDeals,dealBrief,dealMatch} from './lib/deals.mjs'; /* KV DEALS */
import {practice} from './lib/mediator-practice.mjs';
import {createAccounts} from './lib/accounts.mjs';
import {brands} from './lib/brands.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync, createReadStream, readFileSync, existsSync, statSync, readdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {publicInterview, cleanMessage, beginRevision, canMatch, findMatches, showMatches, labels, refreshEmptySelection, importBrief} from './lib/interview.mjs';
import {directoryInfo} from './lib/providers.mjs';
import {catalogPage} from './lib/directory.mjs';
import {createAdmin} from './lib/admin.mjs';
import {advise} from './lib/advisor.mjs';
import {serviceReply, intakeTurn, amendResults} from './lib/router.mjs';
import {withLocalAI} from './lib/windows-ai.mjs';
import {contactsFrom, smtpFrom, createOutbox} from './lib/leads.mjs';
import {chooseLanguage, fieldNames, fields, say} from './lib/dialogue.mjs';
import {createGateway} from './lib/gateway.mjs';
import {assessment,artworkTurn,compareOptions,tidyBrief,updateEstimate,isArtwork} from './lib/decision.mjs';
import {validNumbers,inputsFor} from './public/impact.js';
import {createJourney} from './lib/journey.mjs';
import {readTrialPartner} from './lib/trial-partner.mjs';
import {analyze,solution,supplierReply} from './lib/solutions.mjs';
import {explicitTerms} from './lib/interview.mjs';
import {specification,recoverIncident} from './lib/specification.mjs';
import {emptySubmission} from './lib/task-context.mjs';
import {recoverChoice,selectionTurn} from './lib/selection-turn.mjs';
import {recoverBriefing,editNotes} from './lib/briefing.mjs';
import {finishDraft} from './lib/brief-editor.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const assets = new Map([
  ...['impact','decision','practice'].map(name=>['/'+name+'.js',['public/'+name+'.js','text/javascript; charset=utf-8']]),
  ['/decision.css',['public/decision.css','text/css; charset=utf-8']],
  ['/deal', ['public/deal.html', 'text/html; charset=utf-8']],
  ['/deal.html', ['public/deal.html', 'text/html; charset=utf-8']],
  ['/deal.js', ['public/deal.js', 'text/javascript; charset=utf-8']],
  ['/deal.css', ['public/deal.css', 'text/css; charset=utf-8']],
  ['/brand.css', ['public/brand.css', 'text/css; charset=utf-8']],
  ...['svyazka','deal-client','deal-shield','deal-provider','deal-document'].map(name =>
    ['/'+name+'.svg', ['public/'+name+'.svg', 'image/svg+xml']]),
  ['/manager',['public/manager.html','text/html; charset=utf-8']],
  ['/mediator',['public/mediator.html','text/html; charset=utf-8']],
  ['/mediator.js',['public/mediator.js','text/javascript; charset=utf-8']],
  ['/mediator.css',['public/mediator.css','text/css; charset=utf-8']],
  ['/mediator-practice.js',['public/mediator-practice.js','text/javascript; charset=utf-8']],
  ['/deals.js',['public/deals.js','text/javascript; charset=utf-8']],
  ['/file-viewer.js',['public/file-viewer.js','text/javascript; charset=utf-8']],
  ['/workbook-worker.js',['public/workbook-worker.js','text/javascript; charset=utf-8']],
  ['/vendor/sheetjs.mjs',['node_modules/@e965/xlsx/xlsx.mjs','text/javascript; charset=utf-8']],
  ['/vendor/sheetjs-license.txt',['node_modules/@e965/xlsx/LICENSE','text/plain; charset=utf-8']],
  ['/deals.css',['public/deals.css','text/css; charset=utf-8']],
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/ai-market', ['public/ai-market.html', 'text/html; charset=utf-8']],
  ['/ai-market.js', ['public/ai-market.js', 'text/javascript; charset=utf-8']],
  ['/ai-market.css', ['public/ai-market.css', 'text/css; charset=utf-8']],
  ['/ai-market.json', ['public/ai-market.json', 'application/json; charset=utf-8']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/match-copy.js', ['public/match-copy.js', 'text/javascript; charset=utf-8']],
  ['/messages.json', ['public/messages.json', 'application/json; charset=utf-8']],
  ['/dictation.js', ['public/dictation.js', 'text/javascript; charset=utf-8']],
  ['/speech-worker.js', ['public/speech-worker.js', 'text/javascript; charset=utf-8']],
  ['/account.js', ['public/account.js', 'text/javascript; charset=utf-8']],
  ['/account.css', ['public/account.css', 'text/css; charset=utf-8']],
  ['/deal-sign', ['public/sign.html', 'text/html; charset=utf-8']],
  ['/sign', ['public/sign.html', 'text/html; charset=utf-8']],
  ['/sign.css', ['public/sign.css', 'text/css; charset=utf-8']],
  ['/sign.js', ['public/sign.js', 'text/javascript; charset=utf-8']],
  ['/cades.js', ['public/cades.js', 'text/javascript; charset=utf-8']],
  ['/vendor/cadesplugin_api.js', ['public/vendor/cadesplugin_api.js', 'text/javascript; charset=utf-8']],
  ...Object.values(brands).map(({logo}) => ['/logos/'+logo,
    ['public/logos/'+logo, ({svg:'image/svg+xml',ico:'image/x-icon',png:'image/png'})[logo.split('.').at(-1)]]]),
  ['/admin.js', ['public/admin.js', 'text/javascript; charset=utf-8']],
  ['/admin-mail.js', ['public/admin-mail.js', 'text/javascript; charset=utf-8']],
  ['/qr.png', ['public/qr.png', 'image/png']],
  ['/qr.svg', ['public/qr.svg', 'image/svg+xml']],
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
const manifest=JSON.parse(readFileSync(resolve(root,'lib/speech-manifest.json'),'utf8'));
for(const [url,folder] of [['pdf-fonts','standard_fonts'],['pdf-cmaps','cmaps']]){
  const dir='node_modules/pdfjs-dist/'+folder;
  if(existsSync(resolve(root,dir)))for(const name of readdirSync(resolve(root,dir))){
    if(/\.(bcmap|pfb|ttf)$/i.test(name))assets.set('/'+url+'/'+name,[dir+'/'+name,'application/octet-stream']);
  }
}
const speechReady=Object.keys(manifest.files).every(name=>existsSync(resolve(root,'speech-assets',name)));
if(speechReady) for(const name of Object.keys(manifest.files)) {
  const type=({js:'text/javascript',mjs:'text/javascript',json:'application/json',wasm:'application/wasm',txt:'text/plain'})[name.split('.').at(-1)];
  assets.set('/speech-assets/'+name,['speech-assets/'+name,type||'application/octet-stream']);
}
const compress=promisify(gzip);
function acceptsGzip(header=''){
  // An explicit gzip refusal takes precedence over a wildcard.
  let wildcard=false;
  for(const entry of header.split(',')){
    const match=entry.trim().match(/^(gzip|\*)\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i);
    if(!match)continue;
    const ok=match[2]===undefined||Number(match[2])>0;
    if(match[1]!=='*')return ok;
    wildcard=ok;
  }
  return wildcard;
}
// Only the fixed public list of directions is shared. Results, member
// profiles, private chat replies and search terms never enter this cache.
let directionBytes,compressedDirections;
async function sendCatalog(req,res,params,deals){
  const directions=params.get('view')==='directions';
  const raw=directions?(directionBytes??=Buffer.from(JSON.stringify(catalogPage(params)))):
    Buffer.from(JSON.stringify(catalogPage(params,deals?.results())));
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Accept-Encoding'};
  let body=raw;
  if(raw.length>=2048&&acceptsGzip(req.headers['accept-encoding'])){
    if(directions){
      compressedDirections??=compress(raw).catch(error=>{compressedDirections=undefined;throw error;});
      body=await compressedDirections;
    }else body=await compress(raw,{level:3});
    headers['Content-Encoding']='gzip';
  }
  res.writeHead(200,{...headers,'Content-Length':body.length});
  res.end(body);
}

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
  cloudFetch = fetch, smtp = smtpFrom(env), registrationSender, mailboxTransport, testPartner, convertOffice} = {}) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), {recursive: true});
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; ' +
    'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, revision INTEGER, state TEXT NOT NULL)');
  if (!db.prepare('PRAGMA table_info(sessions)').all().some(c => c.name === 'touched')) {
    db.exec('ALTER TABLE sessions ADD COLUMN touched INTEGER NOT NULL DEFAULT 0');
    db.prepare('UPDATE sessions SET touched=?').run(Date.now());
  }
  const admin = createAdmin(db, env, cloudFetch, mailboxTransport);
  const accounts = createAccounts(db,env,registrationSender ?? admin.sendCode);
  accounts.prune();
  const cleaner = setInterval(accounts.prune, 3600000);
  cleaner.unref();
  const persist = db.prepare('UPDATE sessions SET revision = ?, state = ?, touched = ? WHERE id = ? AND revision = ?');
  if(env.DEAL_DEMO==='1')smtp=null;
  const outbox = createOutbox(db, smtp);
  const notices=db.prepare("SELECT l.id, l.status, json_extract(l.payload,'$.name') name "+
    "FROM leads l JOIN sessions s ON s.id=l.session WHERE s.owner=? ORDER BY l.updated DESC LIMIT 15");
  const journey=createJourney(db);
  const provider=createGateway(cloudFetch);
  const rehearsal=env.DEAL_DEMO==='1'&&env.DEAL_MEDIATOR!=='0'?practice(env,admin.settings,cloudFetch):null;
  const deals=createDeals(db,env,mailboxTransport,journey,
    env.DEAL_DEMO==='1' ? testPartner??readTrialPartner(dbPath) : null, convertOffice,
    {settings:admin.settings,provider});
  const signing=(env.ENABLE_SIGNING ?? '1')==='1';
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
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if(path==='/mediator'||path==='/api/mediator/practice'){
        if(!rehearsal)throw httpError(404,'Демонстрация недоступна.');
        if(path!=='/mediator')return await rehearsal.handle({req,readBody,json});
      }
      const signingPage = path==='/sign'||path==='/deal-sign';
      if ((!deals && ['/deal-sign','/manager'].includes(path)) || (!signing &&
          (path==='/sign' || (!deals && ['/sign.css','/sign.js','/cades.js','/vendor/cadesplugin_api.js'].includes(path)))))
        throw httpError(404,'Страница не найдена.');
      if(deals && ['/api/deals','/api/deals/upload'].includes(path))
        return await deals.handle({req,res,path,json,accounts,readBody});
      if(path==='/manager'||path==='/deal-sign')res.setHeader('X-Robots-Tag','noindex, nofollow');
      const settings = admin.settings();
      const cloudReady = Boolean(settings.key && settings.folder);
      const adminPage = admin.enabled && (['/admin','/admin/','/ip.admin'].includes(path) ||
        (path === '/' && req.headers.host?.startsWith('admin.')));
      if (['GET','HEAD'].includes(req.method) && (assets.has(path) || adminPage)) {
        const [file, type] = adminPage ? ['public/admin.html','text/html; charset=utf-8'] : assets.get(path);
        if (file === 'public/svyazka.svg') res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; sandbox");
        else if (type === 'image/svg+xml') res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        if (signingPage) {
          // Only the signing page can load CryptoPro's native messaging bridge.
          res.setHeader('Content-Security-Policy', "default-src 'none'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; " +
            "style-src 'self'; font-src 'self'; img-src 'self' data:; script-src 'self' " +
            "chrome-extension://iifchhfnnmpdbibifmljnfjhpififfog/nmcades_plugin_api.js " +
            "chrome-extension://pfhgbfnnjiafkhfdkmpiflachepdcjod/nmcades_plugin_api.js " +
            "chrome-extension://epebfcehmdedogndhlcacafjaacknbcm/nmcades_plugin_api.js moz-extension: safari-extension:");
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        }
        if (adminPage) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        }
        const speechFile=path.startsWith('/speech-assets/');
        if(path==='/speech-worker.js') res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'");
        if (speechFile) res.setHeader('Content-Length',statSync(resolve(root,file)).size);
        const stream = createReadStream(resolve(root, file));
        stream.once('error', () => { if (!res.headersSent) json(404, {error: 'Файл не найден.'}); else res.destroy(); });
        stream.once('open', () => {
          res.writeHead(200, {'Content-Type': type, 'Cache-Control': speechFile ? 'public, max-age=604800' : adminPage ? 'no-store' : path === '/' ? 'no-cache' : 'private, max-age=60'});
          if (req.method==='HEAD') {stream.destroy();res.end();return;}
          res.once('close',()=>stream.destroy());
          stream.pipe(res);
        });
        return;
      }
      if (req.method === 'GET' && path === '/api/catalog') {
        return await sendCatalog(req,res,url.searchParams,deals);
      }
      if (req.method === 'GET' && ['/healthz','/api/health'].includes(path)) return json(200, {ok:true,
        yandex:{configured:cloudReady, model:settings.model, skills:settings.skills.length}, site:admin.publicSite(), stats:directoryInfo()});
      if (path.startsWith('/api/admin/')) {
        if (req.method !== 'GET' && !['http://' + req.headers.host,'https://' + req.headers.host].includes(req.headers.origin))
          throw httpError(403, 'Откройте панель на сайте.');
        const body = req.method === 'POST' && !['/api/admin/logout','/api/admin/test-telegram'].includes(path)
          ? await readBody(req, 65536) : {};
        return await admin.handle({req,res,path,json,body,deals,journey,accounts,active});
      }
      if (!['/api/session', '/api/turn', '/api/leads', '/api/new', '/api/account/history', '/api/account/open','/api/account/trash',
        '/api/account/login','/api/account/request-code','/api/account/register','/api/account/logout','/api/account/profile'].includes(path))
        throw httpError(404, 'Страница не найдена.');
      const reading = ['/api/session','/api/account/history'].includes(path);
      if (reading && req.method!=='GET') throw httpError(405, 'Метод не поддерживается.');
      if (!reading) {
        if (req.method !== 'POST') throw httpError(405, 'Метод не поддерживается.');
        const origin = req.headers.origin;
        if (![ 'http://' + req.headers.host, 'https://' + req.headers.host ].includes(origin) ||
            req.headers['content-type']?.split(';')[0] !== 'application/json') throw httpError(403, 'Откройте форму на сайте.');
      }
      const body = reading ? {} : await readBody(req);
      // The panel has its own cookie. Do not claim or transfer the visitor's chats.
      if (admin.enabled && path==='/api/account/login' && typeof body.email==='string' && body.email.trim().toLowerCase()==='admin') {
        await accounts.verifyAdmin(req,body.password);
        return admin.startSession(res,json);
      }
      let ctx = accounts.read(req);
      if (!ctx && (path==='/api/session' || (path==='/api/new' && !body.chatId))) ctx=accounts.start(req,res,cloudReady);
      if (!ctx) throw httpError(401, 'Сессия истекла. Обновите страницу.');
      if (path==='/api/account/history') {
        const offset = Number(url.searchParams.get('offset') || 0);
        if (!Number.isSafeInteger(offset) || offset<0) throw httpError(400,'Недопустимый номер записи.');
        const page=accounts.history(ctx,offset,url.searchParams.get('trash')==='1');
        deals?.history(page.items);
        return json(200,page);
      }
      if (body.chatId && body.chatId!==ctx.chat) throw httpError(409,'Другой диалог уже открыт. Обновите страницу.');
      if (!reading && path!=='/api/turn' && active.has(ctx.chat)) throw httpError(409,'Дождитесь ответа помощника.');
      if (path==='/api/new') ctx=accounts.changeChat(ctx,null,cloudReady);
      if(path==='/api/account/trash'){
        if(typeof body.id!=='string'||typeof body.restore!=='boolean')throw httpError(422,'Выберите заказ.');
        if(!body.restore&&(active.has(body.id)||deals?.active(body.id)))throw httpError(409,'Заказ в работе. Активную заявку нельзя убрать в корзину.');
        ctx=accounts.trash(ctx,body.id,body.restore,cloudReady);
      }
      if (path==='/api/account/open') {
        if (!body.id) throw httpError(400,'Выберите диалог.');
        ctx=accounts.changeChat(ctx,body.id,cloudReady);
      }
      if (path==='/api/account/profile') ctx=accounts.update(ctx,body);
      if (path==='/api/account/request-code') return json(200,await accounts.requestCode(ctx,req,body));
      if (path==='/api/account/register' || path==='/api/account/login')
        ctx=await accounts.authenticate(ctx,req,res,body,path==='/api/account/register',cloudReady);
      if (path==='/api/account/logout') ctx=accounts.logout(ctx,res,cloudReady);
      const session=ctx.chat, state=accounts.session(ctx);
      if(path==='/api/session'||path==='/api/new')journey.log(session,'visit',url.searchParams.get('via'));
      if(state.stage==='results'&&state.brief.goal&&state.messages.at(-2)?.text===state.brief.goal&&
        !state.refusedCompanies&&!deals?.view(session)&&!outbox.list(session,state.resultRevision??state.revision).length)recoverChoice(state);
      if(state.brief.problem&&!deals?.view(session)&&!outbox.list(session,state.resultRevision??state.revision).length){
        refreshEmptySelection(state);
        recoverIncident(state);
        recoverBriefing(state);
      }
      const snapshot = (session, state) => {
        const interview=publicInterview(state);
        const ru=interview.language==='ru'&&state.guided;
        const history=interview.matches.length?deals?.results():null;
        if(ru){
          interview.brief=tidyBrief(interview.brief,state.matchContext);
          if(state.stage==='results'){
            interview.assessment=assessment(state);
            interview.trial=state.trial===interview.assessment.plan;
            interview.alternatives=compareOptions(state,interview);
          }
        }
        const draft=interview.language==='ru'?tidyBrief(dealBrief(state),state.matchContext):state.brief;
        if((ru||deals)&&interview.language==='ru'&&(interview.canMatch||state.stage==='results'||state.dossier?.facts.problem)){
          const analysis=analyze(state,draft);
          const {analysis:details,...document}=specification(state,draft,analysis,interview);
          interview.specification=document;
          if(state.stage==='results'){
            interview.analysis=details||analysis;
            interview.matches=interview.matches.map(match=>({...match,solution:solution(match,state,interview.analysis)}));
          }
        }
        return {...interview, labels:state.language&&state.language!=='ru'?fieldNames(state.language):labels, catalog:directoryInfo(), site:admin.publicSite(),
        chatId:session, account:accounts.profile(ctx), signing, mailReady:Boolean(smtp), inbox:admin.enabled, cloudReady, speechReady,
        notifications:deals?deals.notifications(ctx.owner):notices.all(ctx.owner), resultRevision:state.resultRevision ?? state.revision,
        ...(deals?{demoSales:true,mediatorDemo:!!rehearsal,aiManager:deals.autonomous,localRehearsal:!!mailboxTransport?.simulated&&deals.autonomous,deal:deals.view(session),dealBrief:state.stage==='results'?draft:null,
        elementDraft:deals.element.preview(session),testPartner:deals.testPartner.preview(state),
          offerCall:undefined,matches:interview.matches.map(m=>({...dealMatch(m),partnerVersion:deals.autonomous?undefined:deals.element.route(m.id)?.version,proofs:history?.[m.id]||[]}))}:{}),
        receipts:outbox.list(session, state.resultRevision ?? state.revision)};
      };
      if (reading || path === '/api/new' || path.startsWith('/api/account/')) return json(200,snapshot(session,state));
      if (path === '/api/turn' && body.requestId && state.lastRequest === body.requestId) return json(200, snapshot(session, state));
      if (body.revision !== state.revision || active.has(session)) throw httpError(409, 'Диалог обновился. Проверьте последнюю реплику.');
      if(deals && path==='/api/leads'){
        deals.create(req,ctx,state,body);
        journey.log(session,'lead');
        return json(200,snapshot(session,state));
      }
      const linked=deals?.active(session);
      if(linked && (linked.stage!=='waiting' || !['consult','pilot'].includes(body.action))) throw httpError(409,'Заявка уже передана. Откройте чат или начните новый подбор.');
      if (path === '/api/leads') {
        const match = state.stage === 'results' && findMatches(state).find(c => c.id === body.companyId);
        if (!match) throw httpError(400, 'Выберите компанию из текущих рекомендаций.');
        let contacts;
        try { contacts = contactsFrom(body); } catch (error) { throw httpError(422, error.message); }
        const reviewed=body.specification;
        if(reviewed!==undefined&&(typeof reviewed!=='string'||reviewed.length>3000||emptySubmission(reviewed)||/[\u0000-\u0008\u000b-\u001f]/u.test(reviewed)))
          throw httpError(422,'Проверьте описание задачи и результата. Ограничение ТЗ — 3000 символов.');
        const id = outbox.enqueue(session, state.resultRevision ?? state.revision, match, reviewed?{problem:reviewed.trim()}:state.brief, contacts, admin.notify);
        journey.log(session,'lead');
        await outbox.deliver(id);
        return json(200, snapshot(session, state));
      }
      if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9-]{8,70}$/.test(body.requestId)) throw httpError(400, 'Не указан идентификатор сообщения.');
      active.add(session);
      try {
        const gateway=provider(env.TRUST_PROXY==='1' && req.headers['x-real-ip'] || req.socket.remoteAddress);
        const routing=deals?.testPartner.command(state,body,linked,()=>deals.element.preview(session));
        if(!routing)chooseLanguage(state,body);
        delete state.offerCall;
        if(body.dialogue==='guided')state.guided=true;
        state.mode = cloudReady ? 'script' : 'local';
        const previous=state.brief.problem;
        const oldTask=tidyBrief(state.brief,state.matchContext);
        const beforePlan=assessment(state).plan;
        const selection=!routing&&selectionTurn(state,body,{deals,session,linked});
        if(routing||selection){
          // Neither company selection nor a private code belongs in the brief, model or estimate.
          if(routing)delete state.resultRevision;
        }
        else if(state.privateTest&&!linked)throw httpError(409,'Вернитесь к подбору, чтобы изменить задачу.');
        else if(body.action==='assessment' && state.stage==='results' && state.language==='ru' && state.guided){
          const {kind,plan}=assessment(state);
          const inputs=validNumbers(kind,body.inputs);
          if(linked)throw httpError(409,'В этой заявке ТЗ уже передано менеджеру.');
          if(body.kind!==kind||!body.inputs||typeof body.inputs!=='object'||Array.isArray(body.inputs)||
             (body.plan!=null&&body.plan!==plan)||Object.keys(inputs).length!==Object.keys(body.inputs).length||
             inputsFor(kind).some(([k])=>body.inputs[k]!=null&&!(k in inputs)))throw httpError(422,'Проверьте значения расчёта.');
          state.resultRevision??=state.revision;
          state.estimate={kind,inputs};
          if(body.plan===plan)state.trial=plan;
          if(body.plan===null)delete state.trial;
        }
        else if (body.action==='edit'&&state.dossier?.facts.problem&&state.language==='ru') {
          if(!editNotes(state,body.brief))throw httpError(422,'Проверьте описание задачи. В брифе допустимы только рабочие детали, суммарно до 2300 символов.');
          await finishDraft(settings,state,gateway);
        }
        else if (body.action==='edit') {
          delete state.artwork;
          const clean=fields.map(k=>[k,typeof body.brief?.[k]==='string'?cleanMessage(body.brief[k]).replace(/\s+/g,' '):'']);
          const lines=clean.map(([key,value])=>say(state.language,key)+' — '+(value||say(state.language,'unknown')));
          const paste=[say(state.language,'title'),'',...lines].join('\n');
          if(!clean[0][1] || paste.length>1800 || !importBrief(state,paste,{editing:true})) throw httpError(422,'Заполните задачу и сократите бриф до 1800 символов.');
        }
        else if (body.action === 'match' && state.stage === 'intake' && state.dossier&&!canMatch(state))
          await intakeTurn(settings,state,'Показать варианты',gateway);
        else if (body.action === 'match' && state.stage === 'intake' && canMatch(state)) showMatches(state, true);
        else if (body.action === 'refine' && state.stage === 'results') beginRevision(state);
        else if (['consult','pilot'].includes(body.action) && state.stage === 'results') {
          const pilot = body.action === 'pilot';
          if (!pilot && (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1800))
            throw httpError(400, 'Введите вопрос длиной до 1800 символов.');
          const question = pilot ? (state.language==='ru'?'Как проверить решение до внедрения?':say(state.language,'pilot')) : cleanMessage(body.text);
          const clarified=!pilot&&!linked&&state.artwork&&/макет|опечат|ложн|эталон|брендбук|ошибок из|прайс|таблиц[а-я]* цен/iu.test(question)&&
            !/вместо|теперь (?:нуж|хоч)|другая задача|новая задача|не нужны|как провер/iu.test(question)&&artworkTurn(state,question);
          const economic=!pilot&&!linked&&state.language==='ru'&&state.guided&&/окуп[иа]|выгод|сколько денег|экономическ[а-я]* эффект|(?:расходы в месяц|ежемесячные расходы|разовые затраты|стоимость внедрения|подписка)\D{0,16}\d/iu.test(question)
            &&!/(?:вместо|новая задача|теперь нужно)/iu.test(question);
          if(economic)updateEstimate(state,question);
          const known=!pilot&&!clarified&&state.language==='ru'&&!state.artwork&&
            supplierReply(state,findMatches(state),question);
          const quick = known || (economic ? (assessment(state).summary||'В блоке «Оценка эффекта» укажите объём за месяц, ожидаемые изменения и затраты. Отдельно проверьте, сколько обращений уже возвращается без автоматизации.') : !pilot && serviceReply(state,question));
          if (!clarified && (linked || pilot || quick || (!importBrief(state,question) && !await amendResults(settings,state,question,gateway)))) {
            const answer = quick ? {text:quick,mode:known?'script':state.mode} :
              (pilot && state.pilot) || await advise(settings,state,question,pilot,gateway);
            if (pilot && answer.mode === 'yandex') state.pilot = answer;
            state.resultRevision ??= state.revision;
            state.mode = answer.mode;
            state.messages.push({role:'user',text:question}, {role:'assistant',text:answer.text});
          }
        }
        else if (body.action === 'say' && state.stage === 'intake') {
          if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1800) throw httpError(400, 'Введите сообщение длиной до 1800 символов.');
          const text = cleanMessage(body.text);
          await intakeTurn(settings,state,text,gateway);
          if(state.guided&&state.language==='ru'&&!state.dossier)explicitTerms(state.brief,text);
        } else throw httpError(400, 'Это действие сейчас недоступно.');
        if(!routing&&!selection&&state.guided&&state.language==='ru'&&!linked){
          const edited=body.action==='edit'&&['problem','goal','tools'].some(k=>oldTask[k]!==state.brief[k]);
          if(body.action==='edit'&&isArtwork(state.brief.problem))state.artwork=true;
          if(edited||body.action==='refine'||beforePlan!==assessment(state).plan&&previous&&previous!==state.brief.problem){
            delete state.trial;
            delete state.estimate;
          }
          if(body.action==='say'||edited||(body.action==='consult'&&previous!==state.brief.problem)){
            updateEstimate(state,edited?Object.values(state.brief).join('. '):body.text);
          }
        }
        if(deals){
          const current=deals.active(session);
          if(linked?.id!==current?.id||current&&current.stage!=='waiting')throw httpError(409,'Собеседник изменился. Черновик менеджеру не передан.');
        }
        state.lastRequest = body.requestId;
        state.revision++;
        if (state.messages.length > 500) throw httpError(422,'В этом чате уже 500 сообщений. Начните новый чат.');
        if (accounts.read(req)?.chat!==session || !persist.run(state.revision, JSON.stringify(state), Date.now(), session, body.revision).changes) {
          throw httpError(409, 'Диалог изменился в другой вкладке.');
        }
        journey.log(session,'chat');
        if(state.privateTest)journey.markTest(session);
        if(state.stage==='results')journey.log(session,'brief');
        if(state.trial)journey.log(session,'trial');
        json(200, snapshot(session, state));
      } finally { active.delete(session); }
    } catch (error) {
      if (!error.status) console.error('Не удалось обработать запрос.', error.code || error.name);
      if (!res.headersSent) json(error.status || 500, {error: error.status ? error.message : 'Не удалось обработать запрос. Попробуйте ещё раз.'});
    }
  });
  server.on('close', () => { rehearsal?.close();deals?.stop(); clearInterval(worker); clearInterval(cleaner); smtp?.transport.close?.(); db.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const server = createApp({env:withLocalAI(process.env)});
  server.listen(port, host, () => console.log('Связка · http://' + host + ':' + port));
}
