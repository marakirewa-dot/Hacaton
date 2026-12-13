import {ImapFlow} from 'imapflow';
import {simpleParser} from 'mailparser';
import {htmlToText} from 'html-to-text';
import nodemailer from 'nodemailer';

const hosts = {
  regru: {imap:'mail.hosting.reg.ru', smtp:'mail.hosting.reg.ru'},
  beget: {imap:'imap.beget.com', smtp:'smtp.beget.com'},
};
const tls = {minVersion:'TLSv1.2', rejectUnauthorized:true};
// REG.RU can take 15+ seconds to acknowledge a successful AUTH on either protocol.
const timeouts = {connectionTimeout:10000, greetingTimeout:15000, socketTimeout:35000};
const imapLimit = 48000;
const maxBytes = 2 * 1024 * 1024;
const pageSize = 20;
const mailAddress = /^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
export const validAddress = s => typeof s === 'string' && s.length <= 254 && mailAddress.test(s);
export const validProvider = id => typeof id === 'string' && Object.hasOwn(hosts, id);
export class MailError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const plain = (value, limit) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0,limit);
const identity = (box, uid) => String(box.uidValidity) + '-' + uid;
const unavailable = () => new MailError(404,'Письмо недоступно. Обновите список.');
function providerError(protocol, error) {
  const service = protocol === 'IMAP' ? 'Сервер входящей почты (IMAP)' : 'Сервер отправки (SMTP)';
  if (['ETIMEOUT','ETIMEDOUT','CONNECT_TIMEOUT','GREETING_TIMEOUT'].includes(error?.code))
    return new MailError(504,service + ' не ответил вовремя. Повторите проверку позже.');
  if (error?.authenticationFailed || error?.code === 'EAUTH')
    return new MailError(502,service + ' отклонил вход. Проверьте провайдера и пароль самого ящика.');
  return new MailError(502,service + ' недоступен. Повторите попытку позже.');
}

async function sentPath(client) {
  const all = await client.list();
  return all.find(f => f.specialUse === '\\Sent')?.path ||
    all.find(f => /^(?:sent|sent messages|sent items|отправленные)$/iu.test(f.name))?.path;
}
async function folderPath(client, folder) {
  if (folder === 'inbox') return 'INBOX';
  if (folder === 'sent') return sentPath(client);
  throw new MailError(400,'Неизвестная папка.');
}

export async function parseLetter(source) {
  if (source.length > maxBytes) throw new MailError(413,'Откройте письмо размером больше 2 МБ у провайдера.');
  const mail = await simpleParser(source, {skipImageLinks:true, skipTextToHtml:true,
    skipTextLinks:true, keepCidLinks:true, ignoreEmbedded:true, skipHtmlToText:true, maxHeadSize:128000});
  const address = addr => plain(addr?.value?.[0]?.address, 254);
  const sourceText = mail.text?.trim() || (mail.html && mail.html.length <= 300000 ? htmlToText(mail.html, {
    wordwrap:false, limits:{maxDepth:64,maxInputLength:300000},
    selectors:[{selector:'img',format:'skip'}, {selector:'a',options:{ignoreHref:true}}],
  }) : '');
  const text = plain(sourceText, 40000);
  return {subject:plain(mail.subject, 350), from:address(mail.from), to:address(mail.to),
    replyTo:address(mail.replyTo) || address(mail.from), date:mail.date?.toJSON() || '',
    messageId:plain(mail.messageId, 252), attachments:mail.attachments.length,
    text, shortened:sourceText.length > 40000};
}

export function mailTransport({provider, address, password}, adapters = {}) {
  if (!validProvider(provider) || !validAddress(address) || !password) throw new MailError(422,'Проверьте параметры ящика.');
  const server = hosts[provider];
  const options = {auth:{user:address, pass:password}, secure:true, tls, logger:false, ...timeouts};
  async function imap(action, limit = imapLimit) {
    const connect = adapters.imap || (config => new ImapFlow(config));
    const client = connect({...options, host:server.imap, port:993, disableAutoIdle:true, disableCompression:true,
      maxResponseSize:maxBytes * 2, maxLiteralSize:maxBytes + 1, maxLineLength:256000});
    let failure;
    client.on('error', error => { failure ??= error; client.close(); });
    const timer = setTimeout(() => { failure = {code:'ETIMEOUT'}; client.close(); }, limit);
    try {
      await client.connect();
      return await action(client);
    } catch (error) {
      if (error instanceof MailError) throw error;
      throw providerError('IMAP',failure || error);
    } finally { clearTimeout(timer); client.close(); }
  }
  async function smtp(action) {
    const connect = adapters.smtp || (config => nodemailer.createTransport(config));
    const transport = connect({...options, host:server.smtp, port:465, disableFileAccess:true, disableUrlAccess:true});
    try { return await action(transport); } finally { transport.close(); }
  }
  async function verify() {
    const [incoming,outgoing] = await Promise.allSettled([
      imap(c => c.mailboxOpen('INBOX', {readOnly:true})),
      smtp(t => t.verify()),
    ]);
    const imapError = incoming.status === 'rejected'
      ? (incoming.reason instanceof MailError ? incoming.reason : providerError('IMAP',incoming.reason)) : null;
    const smtpError = outgoing.status === 'rejected' ? providerError('SMTP',outgoing.reason) : null;
    if (imapError || smtpError) {
      const first=imapError || smtpError;
      const failure=new MailError(first.status,[imapError,smtpError].filter(Boolean).map(e=>e.message).join(' '));
      failure.checks={imap:!imapError,smtp:!smtpError};
      throw failure;
    }
  }
  async function list(folder, offset = 0, limit = pageSize) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new MailError(400,'Проверьте номер страницы.');
    return imap(async client => {
      const path = await folderPath(client, folder);
      if (!path) return {total:0, letters:[]};
      const box = await client.mailboxOpen(path,{readOnly:true});
      const total = box.exists;
      const end = total - offset;
      if (end < 1) return {total, letters:[]};
      const rows = await client.fetchAll(Math.max(1,end - limit + 1) + ':' + end,
        {uid:true, envelope:true, internalDate:true, size:true});
      return {total, letters:rows.sort((a,b) => b.uid - a.uid).map(row => {
        const env = row.envelope || {};
        return {id:identity(box,row.uid), subject:plain(env.subject,350),
          peer:plain((folder === 'sent' ? env.to : env.from)?.[0]?.address,254),
          date:row.internalDate || env.date || '', bytes:row.size};
      })};
    });
  }
  async function read(folder, id) {
    if (typeof id !== 'string' || !/^[1-9]\d{0,9}-[1-9]\d{0,9}$/.test(id)) throw unavailable();
    const [validity, uid] = id.split('-');
    const source = await imap(async client => {
      const path = await folderPath(client, folder);
      if (!path) throw unavailable();
      const box = await client.mailboxOpen(path,{readOnly:true});
      if (String(box.uidValidity) !== validity) throw unavailable();
      const row = await client.fetchOne(uid,{uid:true, size:true, source:{start:0,maxLength:maxBytes + 1}}, {uid:true});
      if (!row?.source || identity(box,row.uid) !== id) throw unavailable();
      if (row.size > maxBytes) throw new MailError(413,'Откройте письмо размером больше 2 МБ у провайдера.');
      return row.source;
    });
    try { return await parseLetter(source); }
    catch (error) {
      if (error instanceof MailError) throw error;
      throw new MailError(422,'Не удалось разобрать письмо. Откройте его у провайдера.');
    }
  }
  async function send({to,subject,text,inReplyTo}) {
    if (!validAddress(to) || typeof subject !== 'string' || !subject.trim() || subject.length > 250 ||
        /[\x00-\x1f\x7f]/.test(subject) || typeof text !== 'string' || !text.trim() || text.length > 12000 ||
        (inReplyTo && (typeof inReplyTo !== 'string' || !/^<[^<>\s\x00-\x1f]{1,250}>$/.test(inReplyTo)))) {
      throw new MailError(422,'Укажите одного получателя, тему и текст письма.');
    }
    const compose = nodemailer.createTransport({streamTransport:true, buffer:true, newline:'windows',
      disableFileAccess:true, disableUrlAccess:true});
    const {message} = await compose.sendMail({from:address, to, subject:subject.trim(), text:text.trim(),
      ...(adapters.composeHtml ? {html:adapters.composeHtml(text.trim())} : {}),
      ...(inReplyTo ? {inReplyTo,references:[inReplyTo]} : {})});
    const started = Date.now();
    try {
      const result = await smtp(t => t.sendMail({envelope:{from:address,to:[to]}, raw:message}));
      if (!result.accepted?.length) throw Error();
    } catch (error) {
      // Nodemailer also uses CONN for lost acknowledgements after DATA.
      if (error.code === 'EAUTH' || ['EHLO','HELO','STARTTLS','MAIL FROM','RCPT TO'].includes(error.command) ||
          error.command?.startsWith('AUTH ') || (error.responseCode >= 400 && error.responseCode < 600)) {
        const rejection = error.code === 'EAUTH' || !error.responseCode ? providerError('SMTP',error) :
          new MailError(502,'Сервер отправки (SMTP) отклонил письмо. Код ' + Number(error.responseCode) + '. Проверьте адрес получателя и ограничения ящика.');
        rejection.notSent = true;
        throw rejection;
      }
      throw new MailError(502,'Нет подтверждения от сервера отправки (SMTP). Перед повтором проверьте доставку.');
    }
    // Transactional invitations contain one-use access links. Keep them out of the admin mailbox.
    if(adapters.transactional)return {accepted:true,saved:false};
    // Never retry SMTP when only the IMAP copy failed.
    // Return the SMTP receipt before the 65s reverse proxy timeout.
    const remaining = 60000 - (Date.now() - started);
    if (remaining <= 0) return {accepted:true, saved:false};
    try {
      const saved = await imap(async client => {
        let path = await sentPath(client);
        if (!path) { await client.mailboxCreate('Sent'); path = 'Sent'; }
        return client.append(path,message,['\\Seen']);
      }, Math.min(imapLimit,remaining));
      return {accepted:true, saved:Boolean(saved)};
    } catch { return {accepted:true, saved:false}; }
  }
  // Transactional codes are never copied to the shared IMAP Sent folder.
  async function sendCode(to,code) {
    if (!validAddress(to) || !/^\d{6}$/.test(code)) throw Error('Invalid verification message');
    const result=await smtp(t=>t.sendMail({from:{name:'Связка',address},to,
      subject:'Связка — подтверждение регистрации',
      text:'Код подтверждения регистрации в сервисе «Связка» — '+code+
        '.\n\nКод действует 10 минут. Никому его не сообщайте. Если вы не регистрировались, проигнорируйте письмо.'}));
    if (!result.accepted?.length) throw Error('Delivery failed');
  }
  return {verify,list,read,send,sendCode};
}
