import {randomUUID} from 'node:crypto';
import nodemailer from 'nodemailer';
import {labels} from './interview.mjs';
import {members} from './matching.mjs';

const emailPattern = /^[^\s<>,;@"\\]+@[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,}$/i;
export function contactsFrom(body) {
  const callback=body.contactMethod==='phone';
  const name = typeof body.name === 'string' ? body.name.trim().replace(/ +/g, ' ') : '';
  const email = !callback && typeof body.email === 'string' ? body.email.trim() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (!/^[\p{L}][\p{L}\p{M}’'-]*(?: [\p{L}][\p{L}\p{M}’'-]*){0,5}$/u.test(name) || name.length > 150 || (!callback && !name.includes(' '))) {
    throw new Error(callback?'Укажите, как к вам обращаться.':'Укажите фамилию и имя, а также отчество, если оно есть.');
  }
  if (!callback && (!emailPattern.test(email) || email.length > 254)) throw new Error('Проверьте адрес вашей почты.');
  if (!/^\+?[\d ()-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, ''))) {
    throw new Error('Укажите номер телефона с кодом города или оператора.');
  }
  if (body.consent !== true) throw new Error('Подтвердите передачу контактов выбранной компании.');
  return {name, email, phone};
}

export function smtpFrom(env) {
  if (!env.SMTP_HOST || !emailPattern.test(env.SMTP_FROM ?? '')) return null;
  const port = Number(env.SMTP_PORT || 465);
  const local = ['127.0.0.1', 'localhost', '::1'].includes(env.SMTP_HOST);
  return {from: env.SMTP_FROM, transport: nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465 && !local,
    auth: env.SMTP_USER ? {user: env.SMTP_USER, pass: env.SMTP_PASS} : undefined,
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    disableFileAccess: true, disableUrlAccess: true,
  })};
}

export function createOutbox(db, smtp) {
  db.exec('CREATE TABLE IF NOT EXISTS leads (' +
    'id TEXT PRIMARY KEY, session TEXT NOT NULL, revision INTEGER NOT NULL, company TEXT NOT NULL, ' +
    'payload TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER DEFAULT 0, next_at INTEGER DEFAULT 0, ' +
    'updated INTEGER NOT NULL, UNIQUE(session, revision, company))');
  const read = db.prepare('SELECT * FROM leads WHERE id = ?');
  const existing = db.prepare('SELECT id FROM leads WHERE session = ? AND revision = ? AND company = ?');
  const save = db.prepare('INSERT OR IGNORE INTO leads (id, session, revision, company, payload, status, updated) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const claim = db.prepare("UPDATE leads SET status = 'sending', attempts = attempts + 1, updated = ? WHERE id = ? AND status IN ('queued','awaiting_address') AND next_at <= ?");
  const update = db.prepare('UPDATE leads SET status = ?, next_at = ?, updated = ? WHERE id = ?');
  const receipts = db.prepare('SELECT id, company, status FROM leads WHERE session = ? AND revision = ? ORDER BY updated');
  const next = db.prepare("SELECT id FROM leads WHERE status IN ('queued','awaiting_address') AND next_at <= ? ORDER BY updated LIMIT 10");
  function enqueue(session, revision, match, brief, contacts, onCreate) {
    const id = 'КВ-' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
    const payload = JSON.stringify({brief, contacts, name: match.name, consentAt: new Date().toISOString(),
      score: match.score, criteria: match.criteria.map(c => ({label: c.label, met: c.met}))});
    const result = save.run(id, session, revision, match.id, payload, match.email ? 'queued' : 'awaiting_address', Date.now());
    if (result.changes) onCreate?.(id);
    return existing.get(session, revision, match.id).id;
  }
  async function deliver(id) {
    if (!smtp) return;
    const row = read.get(id);
    if (!row || !['queued', 'awaiting_address'].includes(row.status)) return;
    const to = members.find(c => c.id === row.company)?.business_email;
    if (!emailPattern.test(to || '')) {
      update.run('awaiting_address', Date.now() + 60000, Date.now(), id);
      return;
    }
    if (!claim.run(Date.now(), id, Date.now()).changes) return;
    const {brief, contacts, name, consentAt} = JSON.parse(row.payload);
    const text = [
      'Новая заявка из сервиса подбора АЦРКК', id, '',
      'Клиент выбрал компанию «' + name + '» для обсуждения следующей задачи.', '',
      ...Object.entries(labels).filter(([field])=>brief[field]&&!/^(?:Уточнить|Уточним с исполнителем|Пока не знаю)$/iu.test(brief[field]))
        .map(([field,label])=>field==='problem'&&brief[field].startsWith('Задача — ')?brief[field]:label+' — '+brief[field]),
      '', contacts.email?'Контакт для ответа':'Клиент просит перезвонить', contacts.name, ...[contacts.email].filter(Boolean), contacts.phone, '',
      'Клиент подтвердил передачу брифа и контактов этой компании ' + consentAt + '.',
    ].join('\n');
    let status = 'accepted';
    let delay = 0;
    try {
      const result = await smtp.transport.sendMail({from: smtp.from, to, ...(contacts.email?{replyTo:contacts.email}:{}),
        subject: 'Заявка на внедрение · ' + id, text,
        messageId: '<kv-' + id.slice(3).toLowerCase() + '@' + smtp.from.split('@').at(-1) + '>'});
      if (!result.accepted?.length) status = 'rejected';
    } catch (error) {
      // After DATA an interrupted connection may already have handed off the message.
      if (error.responseCode >= 500) status = 'rejected';
      else if (error.responseCode >= 400 || ['CONN', 'AUTH', 'EHLO', 'STARTTLS', 'MAIL FROM', 'RCPT TO'].includes(error.command)) {
        status = 'queued';
        delay = Math.min(3600000, 60000 * (row.attempts + 1));
      } else status = 'verify';
    }
    update.run(status, Date.now() + delay, Date.now(), id);
  }
  async function flush() {
    if (!smtp) return;
    db.prepare("UPDATE leads SET status='verify' WHERE status='sending' AND updated < ?").run(Date.now() - 300000);
    for (const {id} of next.all(Date.now())) await deliver(id);
  }
  return {enqueue, deliver, flush, list: (session, revision) => receipts.all(session, revision)};
}
