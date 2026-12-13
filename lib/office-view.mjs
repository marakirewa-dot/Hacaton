import {createConnection} from 'node:net';
import {digest,fail} from './deal-files.mjs';

const maxPDF=32*1024*1024;
const unavailable='Сейчас не удалось подготовить документ. Повторите попытку или скачайте оригинал.';

// Each Unix connection starts a network-isolated, single-use converter.
function convert(ext,bytes){
  return new Promise((resolve,reject)=>{
    const stream=createConnection({path:'/run/svyazka-view.sock'});
    const timer=setTimeout(()=>stream.destroy(new Error('timeout')),34000);
    const chunks=[];
    let length=0;
    stream.on('connect',()=>{
      stream.write(ext+' '+bytes.length+'\n');
      stream.end(bytes);
    });
    stream.on('data',chunk=>{
      length+=chunk.length;
      if(length>maxPDF+32)stream.destroy(new Error('size'));
      else chunks.push(chunk);
    });
    stream.on('close',()=>clearTimeout(timer));
    stream.on('error',reject);
    stream.on('end',()=>{
      const response=Buffer.concat(chunks);
      const header=/^PDF (\d{1,8})\n/.exec(response.toString('latin1',0,24));
      if(!header||length-header[0].length!==Number(header[1]))return reject(new Error('format'));
      resolve(response.subarray(header[0].length));
    });
  });
}

export function officeViewer(render=convert){
  const jobs=new Map(),history=new Map();
  return async function view(id,file,bytes){
    const ext=/\.(docx?|pptx?|odt|odp|rtf)$/i.exec(file.name)?.[1].toLowerCase();
    if(!ext)fail(422,'Выберите документ Word, RTF, OpenDocument или презентацию.');
    const hash=digest(bytes);
    if(file.sha&&file.sha!==hash)fail(409,'Файл изменился. Откройте его заново.');
    const key=[id,hash,ext].join('/');
    if(jobs.has(key))return jobs.get(key);
    const now=Date.now();
    for(const [owner,entry] of history)if(entry.until<=now)history.delete(owner);
    const bucket=history.get(id)||{until:now+60000,count:0};
    if(jobs.size>=2||bucket.count>=15)fail(429,'Сервис просмотра занят. Подождите немного и откройте файл снова.');
    bucket.count++;history.set(id,bucket);
    const work=Promise.resolve().then(()=>render(ext,bytes)).then(pdf=>{
      if(!Buffer.isBuffer(pdf)||pdf.length>maxPDF||!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('format');
      return pdf;
    }).catch(err=>{
      if(err.message==='format')fail(422,'Не удалось прочитать документ. Проверьте, открывается ли он без пароля.');
      fail(503,unavailable);
    }).finally(()=>jobs.delete(key));
    jobs.set(key,work);
    return work;
  };
}
