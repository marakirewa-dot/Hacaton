import {randomBytes,randomUUID} from 'node:crypto';
import {mailTransport} from './site-mail.mjs';
import {createAdminMail} from './admin-mail.mjs';
import {digest,fail} from './deal-files.mjs';

export const sender='info@rtyujbvb.ru', managerBox='sales@rtyujbvb.ru';
const origin='https://rtyujbvb.ru';
const day=86400000;
// Working hours 09:00–18:00 Moscow time, Monday through Friday.
export function deadline(at,hours){
  let t=at+10800000, left=hours*3600000;
  while(left>0){
    const date=new Date(t),base=Math.floor(t/day)*day;
    if([0,6].includes(date.getUTCDay())||t>=base+18*3600000){t=base+day;continue}
    t=Math.max(t,base+9*3600000);
    const step=Math.min(left,base+18*3600000-t);
    t+=step;left-=step;
  }
  return t-10800000;
}

export function template(text){
  const blocks=text.split('\n\n');
  const escaped=v=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll('\n','<br>');
  const button=blocks[3]?.match(/^https:\/\/rtyujbvb\.ru\/manager#access=[\w-]{43}$/);
  if(!button)return undefined;
  return '<!doctype html><html lang="ru"><body style="font:16px/1.5 Arial,sans-serif;color:#173c33"><div style="max-width:560px;margin:12px auto;padding:24px;border:1px solid #dce5df;border-radius:20px"><strong>Связка · Демонстрация</strong><h2 style="font-size:21px">'+escaped(blocks[1])+'</h2>'+
    '<p><a style="display:inline-block;background:#124e40;color:#ffffff;padding:12px 18px;border-radius:10px;text-decoration:none" href="'+button[0]+'">'+escaped(blocks[2])+'</a></p>'+
    blocks.slice(4).map((s,i)=>'<p style="overflow-wrap:anywhere;'+(i===0||i===blocks.length-5?'font-size:13px;color:#4a665d':'')+'">'+escaped(s)+'</p>').join('')+
    '</div></body></html>';
}
export function dealMail(db,env,transport){
  if(env.MAILBOX_ADDRESS!==sender)throw Error('Для демонстрации нужен ящик '+sender);
  const post=createAdminMail(db,env,()=>({}),undefined,transport||((config)=>mailTransport(config,{composeHtml:template,transactional:true})));
  db.exec(`CREATE TABLE IF NOT EXISTS deal_mail (
      id INTEGER PRIMARY KEY, deal TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, doc TEXT NOT NULL, due INTEGER NOT NULL, status TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS deal_pending ON deal_mail(status,due);
    CREATE TABLE IF NOT EXISTS deal_links(
      hash TEXT PRIMARY KEY, deal TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
      role TEXT NOT NULL, doc TEXT NOT NULL, expires INTEGER NOT NULL, device TEXT);
    CREATE INDEX IF NOT EXISTS deal_access ON deal_links(device,expires);
    UPDATE deal_mail SET status='verify' WHERE status='sending';`);
  const sql=s=>db.prepare(s);
  db.exec('CREATE TABLE IF NOT EXISTS manager_logins (deal TEXT PRIMARY KEY REFERENCES deals(id) ON DELETE CASCADE, credential TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL)');
  function credentials(deal){
    const login='mgr-'+randomBytes(6).toString('hex'),password=randomBytes(24).toString('base64url');
    const expires=Date.now()+30*day;
    sql('INSERT OR REPLACE INTO manager_logins VALUES (?,?,?)').run(deal,digest(login+'|'+password),expires);
    return {login,password,expires};
  }
  function queue(id,kind,doc='',due=Date.now()){
    sql("INSERT INTO deal_mail(deal,kind,doc,due,status,updated) VALUES(?,?,?,?,'queued',?)").run(id,kind,doc,due,Date.now());
  }
  function status(id,kind='invite',doc=''){
    return sql('SELECT status FROM deal_mail WHERE deal=? AND kind=? AND doc=? ORDER BY id DESC LIMIT 1').get(id,kind,doc)?.status;
  }
  function set(job,status){
    sql('UPDATE deal_mail SET status=?,updated=? WHERE id=?').run(status,Date.now(),job.id);
    if(job.kind==='invite')sql('UPDATE leads SET status=?,updated=? WHERE id=?').run('demo_'+status,Date.now(),job.deal);
    sql('UPDATE deals SET stamp=stamp+1 WHERE id=?').run(job.deal);
  }
  function prepare(job,row){
    const kind=job.kind;
    if(row.closed || (['remind','overdue'].includes(kind)&&row.stage!=='waiting'))return;
    if(kind==='director'&&!JSON.parse(row.files).some(f=>f.id===job.doc&&f.delegated&&!f.archived))return;
    const titles={invite:'Новая заявка',remind:'Клиент ждёт ответа',overdue:'Прошёл рабочий день',joined:'Менеджер подключился',offer:'Предложены условия',director:'Документ на подпись',closed:'Заявка закрыта',signed:'Подписи получены',confirm:'Клиент принял условия'};
    const role=kind==='director'?'director':'manager';
    const partner=sql('SELECT address FROM element_invitations WHERE deal=?').get(row.id);
    if(partner&&kind!=='invite')return;
    const auto=sql('SELECT 1 FROM deal_agents WHERE deal=?').get(row.id);
    if(auto&&partner)return;
    if(partner&&env.DEAL_AI_MANAGER==='1'){
      const approved=row.company==='m11'&&sql("SELECT 1 FROM partner_mailboxes WHERE company='m11' AND lower(address)=lower(?)").get(partner.address);
      if(!approved||sql("SELECT 1 FROM deal_mail WHERE deal=? AND kind='invite' AND id<>? AND status IN ('accepted','sending','verify')").get(row.id,job.id))return;
    }
    const to=partner?.address||(['invite','remind','director','confirm'].includes(kind)?managerBox:sender);
    const lines=['Связка · Демонстрация',titles[kind]+' · '+row.id+' · '+row.name];
    if(partner||to===managerBox){
      const token=randomBytes(32).toString('base64url');
      sql('INSERT INTO deal_links(hash,deal,role,doc,expires) VALUES (?,?,?,?,?)').run(digest(token),row.id,role,job.doc,Date.now()+7*day);
      lines.push(role==='director'?'Открыть документ для подписания':'Открыть заявку и чат с клиентом',
        origin+'/manager#access='+token,'Персональная ссылка на 7 дней. Не пересылайте её. После первого входа доступ сохранится в этом браузере.');
      if(partner){
        lines.push(row.company==='m11'?'Заявка для представителя «Пятого Элемента».':'Заявка для компании «'+row.name+'».',
          'Клиент — '+row.client,'Подтверждённое ТЗ клиента',row.brief.replace(/https?:\/\//gi,'[адрес] '),
          'Откройте заявку, укажите имя и напишите клиенту. После первого ответа вы продолжите разговор напрямую. Личная переписка клиента с ИИ останется закрытой.',
          'Доступ к этой заявке с другого устройства можно создать в кабинете менеджера. Для ответа используйте чат на сайте.');
        return {requestId:randomUUID(),to,subject:'Связка · '+row.name+' · новая заявка '+row.id,text:lines.join('\n\n')};
      }
      if(kind==='invite')lines.push('Клиент — '+row.client,'Подтверждённое ТЗ клиента',row.brief.replace(/https?:\/\//gi,'[адрес] ').slice(0,3200));
      if(auto)lines.push('Заявку ведёт ИИ-менеджер «Связки». В кабинете можно наблюдать за диалогом. Чтобы ответить лично, нажмите «Взять диалог».');
    }else{
      lines.push('Откройте диалог в истории чатов клиента на том же устройстве или в его аккаунте.',origin+'/#chat');
    }
    lines.push('Это сообщение демонстрационного стенда. Реальным участникам каталога письма не отправляются.');
    return {requestId:randomUUID(),to,subject:'[Демо] '+titles[kind]+' · '+row.id,text:lines.join('\n\n')};
  }
  let sending=false,stopped=false;
  async function flush(){
    if(sending||stopped)return;
    sending=true;
    try{
      while(!stopped){
        const job=sql("SELECT * FROM deal_mail WHERE status='queued' AND due<=? ORDER BY due,id LIMIT 1").get(Date.now());
        if(!job)break;
        const row=sql('SELECT * FROM deals WHERE id=?').get(job.deal);
        const letter=row&&prepare(job,row);
        if(!letter){set(job,'skipped');continue}
        set(job,'sending');
        let receipt='verify';
        try{
          const sent=await post('send',letter);
          if(sent.accepted)receipt='accepted';
        }catch(e){if(e.notSent || [409,422].includes(e.status))receipt='rejected';}
        if(!stopped)set(job,receipt);
      }
    }finally{sending=false}
  }
  const wake=()=>flush().catch(()=>console.error('Не удалось обработать уведомления сделок.'));
  const timer=setInterval(wake,12000);timer.unref();
  function signin(req,res,body){
    const now=Date.now();
    const cookie=req.headers.cookie?.match(/(?:^|;\s*)kv_desk=([a-f0-9]{64})(?:;|$)/)?.[1];
    let device=cookie&&digest(cookie);
    if(body.action==='logout'){
      if(device)sql('DELETE FROM deal_links WHERE device=?').run(device);
      res.setHeader('Set-Cookie','kv_desk=; Path=/api/deals; Max-Age=0; HttpOnly; SameSite=Strict'+(env.COOKIE_SECURE==='true'?'; Secure':''));
      return {logout:true};
    }
    if(body.action==='login'){
      const request=sql('SELECT m.deal FROM manager_logins m JOIN deals d ON d.id=m.deal WHERE m.credential=? AND m.expires>? AND d.closed=0')
        .get(digest(String(body.login).trim()+'|'+String(body.password).trim()),now);
      if(!request)fail(403,'Проверьте логин и пароль. Доступ действует 30 дней и только для открытой заявки.');
      body.id=request.deal;body.doc='';body.action='read';
      if(!device||!sql("SELECT 1 FROM deal_links WHERE device=? AND deal=? AND role='manager' AND expires>?").get(device,request.deal,now)){
        body.access=randomBytes(32).toString('base64url');
        sql("INSERT INTO deal_links(hash,deal,role,doc,expires) VALUES (?,?,'manager','',?)").run(digest(body.access),request.deal,now+60000);
        body.action='enter';
      }
    }
    if(body.action==='enter'){
      if(typeof body.access!=='string'||!/^[\w-]{43}$/.test(body.access))fail(403,'Проверьте ссылку из письма.');
      const hash=digest(body.access);
      const grant=sql('SELECT * FROM deal_links WHERE hash=? AND expires>?').get(hash,now);
      if(!grant||grant.device&&grant.device!==device)fail(403,'Ссылка уже использована или срок истёк. Запросите новое письмо у клиента.');
      if(!device||!sql('SELECT 1 FROM deal_links WHERE device=? AND expires>?').get(device,now)){
        const key=randomBytes(32).toString('hex');device=digest(key);
        res.setHeader('Set-Cookie','kv_desk='+key+'; Path=/api/deals; HttpOnly; SameSite=Strict; Max-Age=2592000'+(env.COOKIE_SECURE==='true'?'; Secure':''));
      }
      if(!grant.device)sql('UPDATE deal_links SET device=?,expires=? WHERE hash=? AND device IS NULL').run(device,now+30*day,hash);
      body.id=grant.deal;body.doc=grant.doc;body.action='read';
    }
    const items=device?sql(`SELECT DISTINCT d.id,d.name,d.stage,d.updated,g.role,g.doc FROM deal_links g JOIN deals d ON d.id=g.deal
      WHERE g.device=? AND g.expires>? AND d.closed=0 ORDER BY d.updated DESC`).all(device,now):[];
    if(!items.length)fail(403,'Откройте персональную ссылку из письма менеджеру.');
    const current=body.id?items.find(it=>it.id===body.id&&it.doc===(body.doc||'')):items[0];
    if(!current)fail(403,'Заявка отозвана или недоступна.');
    return {items,current,device};
  }
  return {queue,status,wake,signin,credentials,stop(){stopped=true;clearInterval(timer)}};
}
