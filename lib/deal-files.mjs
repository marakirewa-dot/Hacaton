import {createPublicKey,verify,createHash,randomUUID} from 'node:crypto';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

export const digest=value=>createHash('sha256').update(value).digest('hex');
export const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
export const kinds={brief:'Техническое задание',offer:'Коммерческое предложение',contract:'Договор',amendment:'Дополнительное соглашение',act:'Акт',file:'Приложение'};
export function field(value,max,optional=false){
  const v=typeof value==='string'?value.replace(/\r\n/g,'\n').trim():'';
  if((!optional&&!v)||v.length>max||/[\0-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/u.test(v))fail(422,'Проверьте заполнение полей.');
  return v;
}
const mb=1024*1024;
function decode(value,limit){
  if(typeof value!=='string'||value.length>Math.ceil(limit/3)*4)fail(413,'Неверный размер файла.');
  const bytes=Buffer.from(value,'base64');
  if(!bytes.length||bytes.length>limit||bytes.toString('base64')!==value)fail(422,'Не удалось прочитать файл.');
  return bytes;
}
export function upload(input){
  const name=field(input.name,125);
  if(!/\.(txt|pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|png|jpe?g|webp|csv|tsv|md|json|xml)$/i.test(name)||/[\\/\n:*?"<>|]/.test(name))
    fail(422,'Выберите PDF, документ Office или OpenDocument, текст, таблицу или изображение.');
  const bytes=decode(input.data,6*mb);
  const ext=name.split('.').pop().toLowerCase();
  const zip='504b0304',ole='d0cf11e0a1b11ae1';
  const magic={pdf:'25504446',docx:zip,xlsx:zip,pptx:zip,odt:zip,ods:zip,odp:zip,doc:ole,xls:ole,ppt:ole,
    rtf:'7b5c727466',jpg:'ffd8ff',jpeg:'ffd8ff',png:'89504e470d0a1a0a',webp:'52494646'};
  if((magic[ext]&&!bytes.subarray(0,8).toString('hex').startsWith(magic[ext]))||
    (ext==='webp'&&bytes.toString('latin1',8,12)!=='WEBP'))fail(422,'Формат файла не соответствует расширению.');
  if(!magic[ext] && (bytes.includes(0)||bytes.includes('PRIVATE KEY-----')))fail(422,'Выберите обычный текстовый документ.');
  return {name,kind:field(input.kind,15),bytes};
}
export function documentRecord(files,kind,name,bytes,role){
  if(!Object.hasOwn(kinds,kind))fail(422,'Выберите категорию документа.');
  if(files.length>=35 || files.reduce((s,f)=>s+f.size,0)+bytes.length>32*mb)fail(413,'Превышен лимит документов сделки.');
  const version=kind==='file'?1:1+files.filter(f=>f.kind===kind).length;
  return {id:randomUUID(),kind,version,name,by:role,size:bytes.length,sha:digest(bytes),at:Date.now(),signatures:[]};
}
export function contract(row,offer,input){
  const customer=field(input.customer,180),vendor=field(input.vendor,180),extra=field(input.terms,2800);
  const text=['ДЕМОНСТРАЦИЯ · ПРОЕКТ ДОГОВОРА № '+row.id,
    'Подготовлен '+new Date().toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'}),'',
    'Заказчик — '+customer,'Исполнитель — '+vendor,'','1. Предмет и объём работ',offer.scope,
    '','2. Результат и порядок приёмки',offer.result,
    ...(offer.kpi?['Для приёмки последнего этапа нужно пройти не менее '+offer.kpi.minimum+' из '+offer.kpi.sample+' проверок.']:[]),
    '','3. Стоимость и сроки',offer.price+' · '+offer.duration,
    '','4. Условия оплаты и дополнительные условия',extra,'','Приложение. Согласованное ТЗ при подаче заявки',row.brief,
    '','Учебный пример. Для заключения реального договора подготовьте и согласуйте отдельный документ.'].join('\r\n');
  return {bytes:Buffer.from(text),kind:'contract',name:'Проект договора '+row.id+'.txt'};
}
// Detached CMS integrity check. Trust chains and powers of representation are separate checks.
let verifying=0;
async function cms(content,signature,env){
  if(verifying>=2)fail(429,'Проверяется другой документ. Повторите через минуту.');
  verifying++;
  let dir;
  try {
    dir=await mkdtemp(join(tmpdir(),'kv-cms-'));
    await writeFile(join(dir,'document'),content,{mode:0o600});
    await writeFile(join(dir,'signature'),signature,{mode:0o600});
    const args=['cms','-verify','-binary','-inform','DER','-noverify','-in','signature','-content','document','-out','verified','-signer','signer.pem'];
    const opts={cwd:dir,timeout:10000,maxBuffer:64000,env:{PATH:process.env.PATH}};
    if(env.DEAL_GOST_DIR){
      opts.env.OPENSSL_ENGINES=env.DEAL_GOST_DIR;
      args.push('-engine','gost');
    }
    await promisify(execFile)('openssl',args,opts);
    const {readFile}=await import('node:fs/promises');
    const {X509Certificate}=await import('node:crypto');
    const certs=await readFile(join(dir,'signer.pem'),'utf8');
    const cert=new X509Certificate(certs);
    if((certs.match(/BEGIN CERTIFICATE/g)||[]).length!==1 || !content.equals(await readFile(join(dir,'verified'))))throw Error();
    if(Date.now()>Date.parse(cert.validTo)||Date.now()<Date.parse(cert.validFrom))throw Error();
    return cert.fingerprint256;
  } catch {
    fail(422,'Подпись не прошла проверку на сервере. Проверьте сертификат, формат и версию файла.');
  } finally {verifying--;if(dir)await rm(dir,{recursive:true,force:true});}
}
export async function makeProof(env,id,doc,role,body,read){
  let bytes,method,signer;
  if(body.method==='demo'){
    const statement=JSON.stringify(['KV-DEMO-1',id,doc.id,doc.sha,role]);
    try {
      const pub=createPublicKey({key:decode(body.key,256),format:'der',type:'spki'});
      if(pub.asymmetricKeyType!=='ec'||pub.asymmetricKeyDetails.namedCurve!=='prime256v1'||
        !verify('sha256',Buffer.from(statement),{key:pub,dsaEncoding:'ieee-p1363'},decode(body.signature,64)))throw Error();
      bytes=Buffer.from(JSON.stringify({method:'DEMO / ECDSA P-256 SHA-256',statement,key:body.key,signature:body.signature},null,2));
      signer=digest(body.key);method='demo';
    }catch{fail(422,'Не удалось проверить учебную подпись. Откройте документ заново.');}
  }else if(body.method==='cades'){
    bytes=decode(body.signature,2*mb);
    signer=await cms(Buffer.from(read(doc.id)),bytes,env);
    method='cades';
  }else fail(422,'Выберите способ подписания.');
  if(doc.signatures.some(s=>s.method!==method || s.signer===signer))fail(409,'Нужен тот же способ подписи и отдельный ключ другой стороны.');
  const sig={id:randomUUID(),of:doc.id,method,by:role,signer,at:Date.now(),sha:digest(bytes),
    name:doc.name+'.'+role+(method==='demo'?'.demo.json':'.sig')};
  return {sig,bytes};
}
