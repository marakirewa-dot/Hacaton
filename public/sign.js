import {connect, certificates, sign, verify, explain, SigningError, asBase64, signatureBytes, sha256} from './cades.js?v=1';

const $ = id => document.getElementById(id);
const date = new Intl.DateTimeFormat('ru-RU', {dateStyle:'long'});
const sizes = new Intl.NumberFormat('ru-RU');
const mb = 1024 * 1024;
const work = $('work'), select = $('certificates'), confirm = $('confirmed');
let mode = 'sign', doc, signature, options = [], busy = false;

function ready() {
  $('submit').disabled = busy || !doc || (mode === 'sign' ? !select.value || !confirm.checked : !signature);
  $('approval').hidden = !select.value || !doc || !$('result').hidden;
}
function download(id, url, name) {
  const link = $(id);
  if (link.hasAttribute('href')) URL.revokeObjectURL(link.href);
  link.hidden = !url;
  link.removeAttribute('href');
  if (url) {
    link.href = url;
    link.download = name;
  }
}
function resetResult() {
  $('failure').hidden = $('result').hidden = true;
  $('certificate-step').hidden = mode !== 'sign';
  $('signature-step').hidden = mode === 'sign';
  $('signers').replaceChildren();
  $('submit').hidden = false;
  confirm.checked = false;
  download('save-signature');
  download('save-brief');
  ready();
}
function resetSignature() {
  signature = null;
  $('signature-file').value = $('signature-name').textContent = '';
  $('signature-info').hidden = true;
  $('pick-signature').hidden = false;
  resetResult();
}
function resetDocument() {
  doc = null;
  $('document-file').value = $('preview-content').textContent = $('digest').textContent = '';
  $('document-name').textContent = $('document-size').textContent = '';
  $('document-info').hidden = true;
  $('pick').hidden = false;
  download('brief-download');
  if (mode==='sign') $('action').textContent='Подписать документ';
  resetSignature();
}
function error(message, setup = false) {
  $('error').textContent = message;
  $('failure').hidden = false;
  $('install').hidden = !setup;
  $('failure').scrollIntoView({block:'nearest'});
}
async function run(message, operation, plugin = false) {
  if (busy) return;
  busy = work.disabled = $('sign-mode').disabled = $('verify-mode').disabled = true;
  $('progress').textContent = message;
  $('progress').hidden = false;
  $('failure').hidden = true;
  ready();
  let api;
  try {
    if (plugin) ({api} = await connect());
    await operation(api);
  } catch (e) {
    confirm.checked = false;
    error(e instanceof SigningError || plugin ? explain(e, mode) : 'Не удалось прочитать файл. Выберите его заново.', plugin);
  } finally {
    try { await api?.ReleasePluginObjects?.(); } catch {}
    busy = work.disabled = $('sign-mode').disabled = $('verify-mode').disabled = false;
    $('progress').hidden = true;
    ready();
  }
}

function switchMode(next, internal = false) {
  if ((busy && !internal) || next === mode) return;
  mode = next;
  resetSignature();
  const signing = mode === 'sign';
  $('sign-mode').setAttribute('aria-pressed', String(signing));
  $('verify-mode').setAttribute('aria-pressed', String(!signing));
  $('file-heading').textContent = signing ? 'Документ' : 'Исходный документ';
  $('pin').hidden = !signing;
  $('action').textContent = signing ? (doc?.brief ? 'Подписать бриф' : 'Подписать документ') : 'Проверить подпись';
  $('submit').querySelector('i').className = signing ? 'bi bi-pen' : 'bi bi-shield-check';
  $('guide-title').textContent = signing ? 'Два файла для отправки' : 'Что проверяем';
  $('guide-text').textContent = signing
    ? 'Оригинал останется без изменений. Скачайте отдельный файл подписи .sig и передайте получателю оба файла вместе.'
    : 'КриптоПро проверит, соответствует ли подпись исходному файлу. Даже небольшое изменение документа повлияет на результат.';
  $('needs').textContent = signing
    ? 'Действующий квалифицированный сертификат, КриптоПро CSP и расширение «КриптоПро ЭЦП Browser plug-in» на компьютере.'
    : 'Для проверки достаточно КриптоПро CSP, плагина и расширения браузера. Личный ключ не потребуется.';
}

function describe(cert) {
  const details = document.createElement('dl');
  for (const [label, value] of [
    ['Владелец', cert.name], ['Выдал', cert.issuer], ['Действует до', date.format(cert.until)],
    ['Серийный номер', cert.serial], ['Ключ', 'ГОСТ 2012, ' + cert.bits + ' бит · ' + cert.root],
  ]) {
    const term = document.createElement('dt'), description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    details.append(term, description);
  }
  return details;
}

function displaySelection() {
  resetResult();
  const current = options.find(item => item.id === select.value);
  $('chosen').replaceChildren(...(current ? [describe(current)] : []));
}

function search() {
  resetResult();
  options = [];
  select.replaceChildren();
  $('chosen').replaceChildren();
  $('found').hidden = $('issues').hidden = true;
  $('search-label').textContent = 'Повторить поиск';
  run('Подключаемся к КриптоПро. Если появится запрос, разрешите доступ к сертификатам.', async api => {
    $('progress').textContent = 'Проверяем сертификаты и цепочки доверия…';
    const {items, issues} = await certificates(api);
    options = items;
    $('issues-list').replaceChildren(...issues.map(reason => {
      const row = document.createElement('p');
      row.textContent = reason;
      return row;
    }));
    $('issues').hidden = !issues.length;
    $('issues').open = !items.length;
    if (!items.length) throw new SigningError('Подходящих сертификатов нет. Подключите токен, проверьте установку личного сертификата и повторите поиск.');
    select.add(new Option('Выберите сертификат', ''));
    for (const item of items) select.add(new Option(item.name + ' · до ' + date.format(item.until) + ' · № ' + item.serial.slice(-6), item.id));
    if (items.length === 1) select.selectedIndex = 1;
    $('found').hidden = false;
    $('search-label').textContent = 'Обновить список';
    displaySelection();
  }, true);
}

function checkFile(file, limit) {
  if (!file?.size) throw new SigningError('Файл пуст. Выберите другой файл.');
  if (file.size > limit * mb) throw new SigningError('Размер файла превышает ' + limit + ' МБ.');
  if (/\.(p12|pfx|key|pem)$/i.test(file.name)) throw new SigningError('Выберите документ. Файл закрытого ключа для работы не нужен.');
  if (/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(file.name))
    throw new SigningError('В имени файла есть управляющие символы. Переименуйте файл.');
}

async function prepare(file, brief = false) {
  checkFile(file, 25);
  // One snapshot for the preview, digest, signing, verification and brief download.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await sha256(bytes);
  $('digest').textContent = digest;
  $('document-name').textContent = file.name;
  $('document-size').textContent = sizes.format(bytes.length) + ' байт';
  $('preview').hidden = true;
  if (/\.(txt|csv|md)$/i.test(file.name) && bytes.length <= 256 * 1024) {
    try {
      $('preview-content').textContent = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
      $('preview').hidden = false;
      $('preview').open = brief;
    } catch { /* Do not show a corrupted preview for a different text encoding. */ }
  }
  doc = {bytes, name:file.name, brief};
  if (brief) download('brief-download', URL.createObjectURL(new Blob([bytes], {type:'text/plain;charset=utf-8'})), doc.name);
  $('pick').hidden = true;
  $('document-info').hidden = false;
}

function choose(files, detached = false) {
  if (busy || !files.length) return;
  const [file] = files, count = files.length;
  if (detached) resetSignature();
  else resetDocument();
  run('Читаем файл на этом устройстве…', async () => {
    if (count > 1) throw new SigningError('Выберите один файл.');
    if (!detached) return prepare(file);
    checkFile(file, 2);
    signature = signatureBytes(new Uint8Array(await file.arrayBuffer()));
    $('signature-name').textContent = file.name;
    $('pick-signature').hidden = true;
    $('signature-info').hidden = false;
  });
}

function result(people, bytes) {
  $('signers').replaceChildren(...people.map(describe));
  $('result-title').textContent = bytes ? 'Подпись создана и проверена' : 'Подпись соответствует документу';
  $('result-info').textContent = bytes
    ? 'Сохраните подпись и передайте её вместе с исходным файлом. После закрытия вкладки скачать подпись здесь будет нельзя.'
    : 'КриптоПро подтвердил целостность документа и цепочку доверия на момент проверки. Полномочия владельца и аккредитация центра на дату выдачи сертификата не проверялись.';
  $('downloads').hidden = !bytes;
  if (bytes) {
    download('save-signature', URL.createObjectURL(new Blob([bytes], {type:'application/pkcs7-signature'})), doc.name + '.sig');
    if (doc.brief) download('save-brief', URL.createObjectURL(new Blob([doc.bytes], {type:'text/plain;charset=utf-8'})), doc.name);
  }
  $('submit').hidden = true;
  $('certificate-step').hidden = true;
  $('result').hidden = false;
  $('result').focus();
  if(bytes && transfer && transfer.doc===doc)offerReturn(bytes);
}
function submit() {
  if (busy || $('submit').disabled || $('submit').hidden) return;
  const chosen = options.find(item => item.id === select.value);
  if (mode === 'sign' && (!chosen || !confirm.checked)) return;
  run('Подключаемся к КриптоПро…', async api => {
    const content = asBase64(doc.bytes);
    if (mode === 'sign') {
      $('progress').textContent = 'Подтвердите подписание в окне КриптоПро. Затем проверим подпись.';
      const signed = await sign(api, content, chosen);
      result(signed.people, signed.signature);
    } else {
      $('progress').textContent = 'Проверяем подпись и сертификат…';
      result(await verify(api, content, signature));
    }
  }, true);
}

$('sign-mode').onclick = () => switchMode('sign');
$('verify-mode').onclick = () => switchMode('verify');
$('pick').onclick = () => $('document-file').click();
$('pick-signature').onclick = () => $('signature-file').click();
$('document-file').onchange = e => choose(e.target.files);
$('signature-file').onchange = e => choose(e.target.files, true);
$('search').onclick = search;
select.onchange = displaySelection;
confirm.onchange = ready;
$('submit').onclick = submit;
$('remove-signature').onclick = resetSignature;
$('remove').onclick = $('restart').onclick = () => { resetDocument(); $('pick').focus(); };
for (const name of ['dragover','drop']) window.addEventListener(name, e => e.preventDefault());
$('pick').ondragover = () => { if (!busy) $('pick').classList.add('over'); };
$('pick').ondragleave = () => $('pick').classList.remove('over');
$('pick').ondrop = e => { $('pick').classList.remove('over'); choose(e.dataTransfer.files); };
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

async function receiveBrief(id) {
  if (!('BroadcastChannel' in window)) throw new SigningError('Браузер не поддерживает передачу брифа между вкладками.');
  const channel = new BroadcastChannel('sign-brief-' + id);
  let timer;
  try {
    const text = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new SigningError('Не удалось получить бриф. Откройте его заново из чата.')), 5000);
      channel.onmessage = event => {
        if (typeof event.data === 'string' && event.data.length <= 16000) resolve(event.data);
      };
      channel.postMessage('ready');
    });
    await prepare(new File([text], 'Бриф.txt'), true);
    $('action').textContent='Подписать бриф';
  } finally { clearTimeout(timer); channel.close(); }
}

let transfer;
const briefId = location.hash.match(/^#brief=([a-f0-9-]{36})$/)?.[1];
if (location.pathname==='/sign' && !briefId) $('brief-help').hidden=false;
if (briefId) {
  history.replaceState(null, '', location.pathname);
  run('Открываем бриф…', () => receiveBrief(briefId));
} else if (location.hash === '#verify') switchMode('verify');
// The signing tab has connect-src 'none'. Exchange one snapshot in-browser and
// return a detached signature only when the user explicitly chooses to share it.
function offerReturn(bytes){
  const button=document.createElement('button');
  button.type='button';button.className='primary';button.textContent='Передать подпись в сделку';
  $('result-info').textContent='Локальная проверка пройдена. Подпись станет доступна второй стороне только после передачи в сделку.';
  $('downloads').after(button);
  button.onclick=()=>{
    if(!transfer || doc!==transfer.doc)return;
    button.disabled=true;
    transfer.channel.onmessage=({data})=>{
      $('result-info').textContent=data.ok?'Подпись сохранена в сделке. Можно вернуться в чат.':data.error||'Проверьте состояние чата.';
      if(data.ok){button.remove();transfer.channel.close();transfer=null}else button.disabled=false;
    };
    transfer.channel.postMessage({signature:bytes,digest:$('digest').textContent});
    setTimeout(()=>{if(button.isConnected&&button.disabled){button.disabled=false;$('result-info').textContent='Откройте исходную вкладку сделки и проверьте статус.'}},15000);
  };
  $('restart').addEventListener('click',()=>button.remove(),{once:true});
}
const dealChannel=location.hash.match(/^#deal=([a-f0-9-]{36})$/)?.[1];
if(dealChannel){
  history.replaceState(null,'',location.pathname);
  run('Получаем файл из сделки…',async()=>{
    const channel=new BroadcastChannel('deal-sign-'+dealChannel);
    const data=await new Promise((ok,no)=>{
      const timer=setTimeout(()=>{channel.close();no(new SigningError('Откройте документ заново из сделки.'))},20000);
      channel.onmessage=({data})=>{if(data.file instanceof File){clearTimeout(timer);ok(data)}};
      channel.postMessage('ready');
    });
    if(data.signature)switchMode('verify',true);
    await prepare(data.file);
    if(data.signature){
      signature=signatureBytes(data.signature);
      $('signature-name').textContent=data.file.name+'.sig';
      $('pick-signature').hidden=true;$('signature-info').hidden=false;channel.close();
    }else{
      transfer={channel,doc};
    }
  });
}


/* Связка · Поток */
;(()=>{
// A pair of tapered ribbons in a shared plane. Each station changes the
// length, camber and overlap of the two loops. Geometry is only rebuilt
// while moving between stations. Pointer light moves across a cached plate.
function drawLink(canvas){
  const front=canvas.getContext('2d',{alpha:true});
  if(!front)return;
  const plate=document.createElement('canvas'),ink=plate.getContext('2d',{alpha:true,willReadFrequently:true});
  if(!ink)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const {min,max,abs,round,exp,sin,cos,PI}=Math;
  const clamp=(n,lo=0,hi=1)=>max(lo,min(hi,n));
  const mix=(a,b,t)=>a+(b-a)*t;
  const ease=t=>t*t*t*(10+t*(6*t-15));
  const blue=['#091e43','#153f81','#2369cc','#59c4ff','#a2e8ff','#ecfcff','68,175,255'];
  const gold=['#381b11','#773b1c','#ba6b29','#efad56','#ffdb95','#fffcdf','255,174,75'];
  const stations=[[0,0,0,0],[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,1,1]];
  let w=0,h=0,ratio=1,visible=false,raf=0,stamp=0,begin=-1,duration=1280;
  let station=0,pose=stations[0],source=pose,dirty=true,rest=false;
  let pointer=null,light=null,fading=null;
  let flight=null,finalW=0,finalH=0;
  let pts;
  function halo(ctx,x,y,r,color,strength,v=1){
    if(strength<=.001||r<=0)return;
    ctx.save();ctx.translate(x,y);ctx.scale(1,v);
    const g=ctx.createRadialGradient(0,0,0,0,0,r);
    for(const [t,f] of [[0,1],[.14,.8],[.45,.31],[.73,.09],[1,0]])g.addColorStop(t,'rgba('+color+','+strength*f+')');
    ctx.fillStyle=g;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
  }
  function line(ctx,x,y,r,col,a,width=0){
    ctx.globalAlpha=a;ctx.beginPath();ctx.arc(x,y,r,0,2*PI);
    if(width){ctx.lineWidth=width;ctx.strokeStyle=col;ctx.stroke()}
    else {ctx.fillStyle=col;ctx.fill()}
    ctx.globalAlpha=1;
  }
  function pin(x,y,colors,on,finished){
    const c=ink,r=clamp(h*.043,2.4,5)+on*1.7;
    halo(c,x,y,r*6.2,colors[6],.2+.22*on);
    if(on>.02){
      line(c,x,y,r*2.52,colors[3],.38*on,.95);
      line(c,x,y,r*1.94,colors[3],.13*on,.8);
    }
    line(c,x,y,r*1.44,'#07101a',.91);
    line(c,x,y,r*1.39,colors[3],.81,.87);
    const g=c.createRadialGradient(x-.26*r,y-.38*r,.05*r,x,y,1.14*r);
    g.addColorStop(0,'#fff');g.addColorStop(.24,colors[5]);g.addColorStop(.72,colors[3]);g.addColorStop(1,colors[2]);
    line(c,x,y,r,g,1);
    if(finished>.005){
      line(c,x,y,r*1.68,colors[4],finished);
      c.save();c.lineWidth=1.8;c.lineJoin=c.lineCap='round';c.strokeStyle='#321c0b';c.globalAlpha=finished;
      c.beginPath();c.moveTo(x-.83*r,y);c.lineTo(x-.24*r,y+.55*r);c.lineTo(x+.9*r,y-.64*r);c.stroke();c.restore();
    }
  }
  function rail(L,K,H,cold){
    const [intake,match,send]=pose;
    const k=K,wing=L-k*1.17;
    // The entrance is loose, free-flowing silk. A shorter arc holds the
    // current station. The long tail is pulled taut on the far side.
    const tip=.184-.33*intake+.03*send+.039*match;
    const far=cold?send:intake,lead=cold?intake:send;
    const amp=1-.23*match-.42*lead-.36*far;
    const z=1+.1*match-.52*far;
    const loop=1-.63*far;
    const D=clamp((wing/k-.13)*.96,.21,1);
    const p=[
      [-L,0,.001],
      [-L+.32*wing,-.046*amp,.022],[-L+.45*wing,-.485*amp,.167*amp],[-L+.78*wing,-.158*amp,.103*amp],
      [-L+.78*wing+.17*wing,-.038*amp,.083*amp],[-.857*k,.301*loop,.024*z],[-.49*k,.282*loop,.062*z],
      [-.176*k,.266*loop,.083*z],[tip*k,.126*loop,.041*z],[tip*k,-.079*loop,.054*z],
      [tip*k,-.282*loop,.08*z],[(tip-.257)*k,-.385*loop,.119*z],[-(.393+.158*intake)*k,-.284*loop,.112*z],
      [-.78*k,-.192*loop,.059*z],[-.835*k,.152*amp,.012],[-1.170*k,.169*amp,.025],
      [-1.17*k-.50*wing,.404*amp,.112*amp],[-L+wing*.41,-.16*amp,.055*amp],[-L,0,.001]
    ];
    // Keep the opposite side calm. The free ends meet and then close.
    const farY=[0,-.045,.256,.052,-.026,-.175,-.192,-.2,-.13,-.033,.056,.215,.164,.119,.021,-.088,-.312,.082,0];
    const shortY=[0,-.012,-.15,-.081,-.02,.246,.243,.24,.14,-.041,-.219,-.29,-.242,-.139,.125,.11,.095,.025,0];
    for(let i=1;i<18;i++){
      p[i][1]=mix(mix(p[i][1],shortY[i],lead),farY[i],far);
      if(far)p[i][2]=mix(p[i][2],.027+.033*sin(i*.88)**2,far);
    }
    if(D<1)for(const i of [1,2,3,4,14,15,16,17]){
      p[i][1]*=D;
      p[i][2]*=D;
    }
    for(const i of [3,6,9,12,15]){
      const a=p[i-1],c=p[i+1],b=p[i];
      const l0=Math.hypot((a[0]-b[0])/k,a[1]-b[1]),l1=Math.hypot((c[0]-b[0])/k,c[1]-b[1]);
      const dir=Math.atan2(c[1]-a[1],(c[0]-a[0])/k);
      a[0]=b[0]-cos(dir)*l0*k;a[1]=b[1]-sin(dir)*l0;
      c[0]=b[0]+cos(dir)*l1*k;c[1]=b[1]+sin(dir)*l1;
      const dw=(c[2]-a[2])/(l0+l1);
      a[2]=b[2]-dw*l0;c[2]=b[2]+dw*l1;
    }
    const a=46,steps=[a,31,34,32,28,a],v=[];
    for(let seg=0;seg<6;seg++){
      const count=steps[seg],base=seg*3;
      for(let j=seg?1:0;j<=count;j++){
        const t=j/count,b=1-t;
        const coord=i=>b*b*b*p[base][i]+3*b*b*t*p[base+1][i]+3*b*t*t*p[base+2][i]+t*t*t*p[base+3][i];
        let x=coord(0),y=coord(1)*H,rad=coord(2)*H;
        const f=seg+t;
        const turn=.24+.76*abs(cos(f*1.59-1.10+.26*send));
        rad=max(.38,rad*turn*(1-.18*clamp(k/H-.7)));
        v.push([x,y,rad,0,0,f]);
      }
    }
    for(let j=0;j<v.length;j++){
      const b=v[max(0,j-1)],f=v[min(j+1,v.length-1)],point=v[j];
      const dx=f[0]-b[0],dy=f[1]-b[1],inv=point[2]/max(.001,Math.hypot(dx,dy));
      point[3]=-dy*inv;point[4]=dx*inv;
    }
    return {v,split:a+31+34,L,K,H};
  }
  // Precompute a glass strip, including its refracted edge, reflection bands
  // and a hairline diffraction pattern. No textures are downloaded.
  const texH=88,texW=452;
  function material(){
    const cool=new Uint32Array(texH*texW),warm=new Uint32Array(texH*texW);
    const bump=v=>1/(1+v*v);
    for(let u=0;u<texW;u++){
      const s=u/(texW-1)*6;
      const twist=sin(s*2.35-.38);
      const sp=.64*sin(s*2.82-1.25);
      const key=.55+.45*cos(s*5.7+.23);
      const reflect=.51+.49*sin(s*6.45+.91);
      const longitudinal=.56+.38*sin(s*3.85+.22)+.32*reflect;
      const intensity=.45+key*.50+.36*reflect;
      const shift=sin(s*1.43)*6.32;
      for(let k=0;k<texH;k++){
        const q=k/(texH-1)*2-1;
        const edge=abs(q);
        const fresnel=edge*edge*edge*edge*edge;
        const band=bump((q-sp)*3.2);
        const secondary=bump((q+.35+twist*.5)*7.5);
        const line=bump((q-sp)*14)*(.31+.99*reflect);
        const silk=.040*cos(q*35+shift)+.021*cos(q*87+s*4);
        const diffuse=clamp((.12+.32*band+.35*fresnel+.40*secondary+.16*q*twist+silk)*intensity);
        const sky=clamp(band*longitudinal*.78+line*.57+.11*secondary+.13*q*twist);
        const specular=clamp(.65*line*key+.56*bump((edge-.935)*28)*(.42+.77*key)+.18*bump((q-sp+.29)*19)*reflect);
        const a=(1-specular)*(1-sky);
        const b=diffuse*a,d=sky*(1-specular),e=255*specular;
        const alpha=round(255*(.63+.37*clamp(sky+specular+fresnel)))<<24;
        // The reflection is shared by the two metals. Only their tints differ.
        const index=u*texH+k;
        cool[index]=round(8*a+38*b+157*d+e)|round(20*a+116*b+236*d+e)<<8|round(43*a+203*b+255*d+e)<<16|alpha;
        warm[index]=round(40*a+199*b+255*d+e)|round(21*a+118*b+226*d+e)<<8|round(16*a+31*b+162*d+e)<<16|alpha;
      }
    }
    return [cool,warm];
  }
  let glass;
  let surface,pixels;
  function ribbon(arm,palette,start,end){
    const tex=glass[palette===blue?0:1];
    const wide=surface.width,tall=surface.height;
    const sign=palette===blue?1:-1;
    const v=arm.v,dx=pts.cx*ratio-.5,dy=pts.cy*ratio-.5,scale=sign*ratio;
    function project(point,side){
      const span=point[2]*ratio+.55,sideEdge=side*span/(point[2]*ratio);
      return [dx+scale*(point[0]+point[3]*sideEdge),dy+scale*(point[1]+point[4]*sideEdge),point[5]*(texW-1)/6,side>0?texH-1:0,span];
    }
    function tri(a,b,c){
      if(a[1]>b[1]){const e=b;b=a;a=e}
      if(b[1]>c[1]){const e=c;c=b;b=e}
      if(a[1]>b[1]){const e=b;b=a;a=e}
      const edge=(a[4]+b[4]+c[4])/(1.5*(texH-1));
      const ab=b[1]-a[1],ac=c[1]-a[1],bc=c[1]-b[1];
      if(ac<.001)return;
      const y0=max(0,Math.ceil(a[1])),y2=min(tall,Math.ceil(c[1]));
      const gx=(c[0]-a[0])/ac,gu=(c[2]-a[2])/ac,gv=(c[3]-a[3])/ac;
      for(let y=y0;y<y2;y++){
        const h=y-a[1],left=y<b[1];
        const from=left?a:b,to=left?b:c;
        const fac=(y-from[1])/(left?ab:bc);
        const p=a[0]+h*gx,ut=a[2]+h*gu,vt=a[3]+h*gv;
        const q=from[0]+(to[0]-from[0])*fac;
        if(abs(q-p)<.00001)continue;
        const du=(from[2]+(to[2]-from[2])*fac-ut)/(q-p);
        const dv=(from[3]+(to[3]-from[3])*fac-vt)/(q-p);
        const x1=max(0,Math.ceil(min(p,q))),x2=min(wide,Math.ceil(max(p,q)));
        let u=ut+(x1-p)*du+.5,vv=vt+(x1-p)*dv+.5;
        for(let x=x1,offset=y*wide+x1;x<x2;x++,offset++,u+=du,vv+=dv){
          const color=tex[(u|0)*texH+(vv|0)];
          const a=(vv>texH*.5?texH-.5-vv:vv-.5)*edge;
          if(a>=1)pixels[offset]=color;
          else if(a>0){
            const alpha=(color>>>24)*a;
            if((pixels[offset]>>>24)<alpha)pixels[offset]=(color&0xffffff)|(alpha<<24);
          }
        }
      }
    }
    let a=project(v[start],-1),b=project(v[start],1);
    for(let i=start+1;i<=end;i++){
      const c=project(v[i],-1),d=project(v[i],1);
      tri(a,b,c);tri(c,b,d);
      a=c;b=d;
    }
  }
  // Light through a ribbon makes a faint secondary caustic. The hairs and
  // the grains of light are deterministic so a stationary page cannot shimmer.
  function veil(ctx,arm,palette,cold){
    const {v,H,L,K}=arm;
    const c=ctx;
    const [intake,match,send]=pose;
    const small=H<62;
    c.save();c.translate(pts.cx,pts.cy);
    if(!cold)c.rotate(PI);
    const alpha=clamp(H*.0085,.43,1);
    const t=-L+(.36+.2*match)*(L-K*.73);
    const g=c.createLinearGradient(-L,0,-.19*K,0);
    for(const [x,col] of [[0,3],[.22,5],[.5,2],[.76,3],[.8,4]])g.addColorStop(x,palette[col]);
    g.addColorStop(.63,'rgba('+palette[6]+',.58)');
    g.addColorStop(.93,'rgba('+palette[6]+',0)');
    g.addColorStop(1,'rgba('+palette[6]+',0)');
    const n=small?5:13;
    for(let j=0;j<=n;j++){
      const d=j/n;
      const path=new Path2D();
      path.moveTo(-L,0);
      const balloon=clamp((L/K-.6)/1.8,.12,1)*(1-.26*match);
      const yc=H*balloon;
      path.bezierCurveTo(-L+(L-K)*.48,(.06-.22*d)*yc,
        -L+(L-K)*.36,(-.58+.61*d)*yc,-L+(L-K)*.78,(-.165+.28*d)*yc);
      path.bezierCurveTo(-K+.095*(L-K),(.072+.235*d)*yc,-.79*K,(.248-.55*d)*H,-.24*K,(.04-.28*d)*H);
      c.strokeStyle=g;c.lineWidth=(j===0||j===n?.67:.47);c.globalAlpha=(j===0||j===n?.5:.056)*alpha;c.stroke(path);
    }
    const arc=new Path2D();arc.moveTo(-L,0);
    arc.bezierCurveTo(-L*.63,H*.32,-K*.83,-H*.37,-K*.1,.07*H);
    c.lineWidth=.63;c.globalAlpha=.17*alpha;c.strokeStyle=g;c.stroke(arc);
    c.globalAlpha=1;
    const grains=small?19:73;
    const pseudo=j=>{const x=sin((j+(cold?3:67))*748.345)*4082.196;return x-Math.floor(x)};
    for(let j=0;j<grains;j++){
      const p=v[round(pseudo(j+73)*(v.length-1))],f=pseudo(j);
      const x=p[0],y=p[1]+(f-.5)*H*(.07+pseudo(j+8)*.36);
      line(c,x,y,.21+pseudo(j+11)*.61,palette[4],(.13+.68*pseudo(j+73*3))*alpha);
    }
    halo(c,t,-.03*H,min(H*1.52,L*.55),palette[6],.11,.22);
    c.restore();
  }
  function paint(){
    dirty=false;
    glass??=material();
    const [intake,match,send,done]=pose;
    const c=ink;
    c.setTransform(ratio,0,0,ratio,0,0);
    c.lineJoin='round';c.lineCap='round';
    const edge=canvas.classList.contains('flow-wave')?min(48,w*.08):clamp(w*.112,min(60,w*.17),128);
    const H=min(h,(w-2*edge)*.37),half=w*.5-edge;
    const cx=w*.5+half*clamp(.27+half/19/H,.33,.58)*(send-intake);
    const cy=h*.5,L=cx-edge,R=w-edge-cx;
    const K=min(H*(1.13+.39*match+.13*(send+intake)),min(L,R)*.57);
    pts={cx,cy,edge,K};
    if(!surface||surface.width!==plate.width||surface.height!==plate.height){surface=ink.createImageData(plate.width,plate.height);pixels=new Uint32Array(surface.data.buffer)}else pixels.fill(0);
    const left=rail(L,K,H,true),right=rail(R,K,H,false);
    pts.arms=[left,right];
    function layer(b,back){
      const a=b?left:right;
      ribbon(a,b?blue:gold,back?0:a.split,back?a.split:a.v.length-1);
    }
    layer(true,true);layer(false,true);layer(false,false);layer(true,false);
    c.putImageData(surface,0,0);
    c.globalCompositeOperation="destination-over";
    veil(c,left,blue,true);veil(c,right,gold,false);
    halo(c,cx-K*.7,cy,H*1.38,blue[6],.15+.03*intake,.32);
    halo(c,cx+K*.7,cy,H*1.38,gold[6],.13+.05*send,.33);
    c.globalCompositeOperation="source-over";
    c.save();c.globalCompositeOperation='lighter';
    const gleam=1-intake;
    for(const dir of [-1,1]){
      const x=cx+dir*.049*K,y=cy-dir*.225*H;
      halo(c,x,y,K*.146,'190,227,255',.24*gleam,.81);
      halo(c,x,y,K*.31,'198,232,255',.29*gleam,.018);
      halo(c,x,y,K*.047,'247,254,255',.66*gleam,.6);
    }
    c.restore();
    pin(edge,cy,blue,intake,0);pin(w-edge,cy,gold,send,done);
    if(intake>.01){
      halo(c,cx,cy,clamp(.49*H,9,47),blue[6],intake*.54);
      line(c,cx,cy,clamp(H*.05,1.9,4),blue[5],intake);
    }
    // The ambient wash is much wider than the silk. Feather just its outer
    // margins on the cached plate, well beyond the pins.
    const fade=c.createLinearGradient(0,0,w,0),margin=edge*.5/w;
    fade.addColorStop(0,'transparent');fade.addColorStop(margin,'black');
    fade.addColorStop(1-margin,'black');fade.addColorStop(1,'transparent');
    c.save();c.globalCompositeOperation='destination-in';c.fillStyle=fade;
    c.fillRect(0,0,w,h);c.restore();
  }
  // Use the same sampled centrelines as the glass, including the mirrored
  // gold loop and intermediate poses. Arc lengths are needed only on hover.
  function tracks(){
    return pts.tracks??=pts.arms.map(({v},index)=>{
      const sign=index?-1:1;
      let length=0;
      const path=v.map(([x,y,r],i)=>{
        if(i)length+=Math.hypot(x-v[i-1][0],y-v[i-1][1]);
        return {x:pts.cx+sign*x,y:pts.cy+sign*y,r,s:length};
      });
      return {path,length,color:(index?gold:blue)[6]};
    });
  }
  // Both ends of a loop meet at the same pin.
  const distance=(a,b)=>a-b-round(a-b);
  function along(track,u){
    const {path,length}=track,s=u*length;
    let i=1;
    while(i<path.length-1&&path[i].s<s)i++;
    const a=path[i-1],b=path[i],t=clamp((s-a.s)/max(.001,b.s-a.s));
    return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),r:mix(a.r,b.r,t)};
  }
  function nearest(){
    const x=pointer.x*w,y=pointer.y*h;
    let best=Infinity,hit;
    for(const [index,{path,length}] of tracks().entries()){
      for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y;
        const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/max(.0001,dx*dx+dy*dy));
        const d2=(x-a.x-dx*t)**2+(y-a.y-dy*t)**2;
        if(d2>=best)continue;
        const u=mix(a.s,b.s,t)/length;
        // A little hysteresis keeps a reflection on its strand at crossings.
        const nearby=light?.index===index&&abs(distance(light.target,u))*length<62;
        const score=d2+(light&&!nearby?clamp(h*.055,3,9)**2:0);
        if(score>=best)continue;
        best=score;
        hit={index,u,d:Math.sqrt(d2)};
      }
    }
    return hit;
  }
  function advanceLight(dt){
    if(!pointer&&!light&&!fading)return false;
    if(dirty)paint();
    const hit=pointer&&nearest();
    const strength=hit?1-ease(clamp((hit.d-clamp(h*.13,9,24))/clamp(h*.31,24,70))):0;
    if(strength>.001){
      const track=tracks()[hit.index];
      // Crossing to a different strand is a short dissolve. Never cut across
      // empty space or race all the way around a loop to reach its other side.
      let change=light?.index!==hit.index;
      if(!change&&abs(distance(hit.u,light.target))*track.length>95){
        const a=along(track,hit.u),b=along(track,light.target);
        change=abs(distance(hit.u,light.target))*track.length>2*Math.hypot(a.x-b.x,a.y-b.y);
      }
      if(change){
        fading=light;
        light={index:hit.index,u:hit.u,power:0,tail:0};
      }
      light.target=hit.u;
    }
    if(fading){
      fading.power*=exp(-dt/74);
      if(fading.power<.003)fading=null;
    }
    if(!light)return Boolean(fading);
    const track=tracks()[light.index];
    const delta=distance(light.target,light.u);
    // Ease in arc length, not screen coordinates. A shorter, softer reflection
    // trails the moving one, then settles without an idle animation loop.
    light.u+=delta*(1-exp(-dt/91));
    light.u-=Math.floor(light.u);
    light.tail=mix(light.tail,clamp(delta*track.length*.65,-48,48),1-exp(-dt/82));
    light.power=mix(light.power,strength,1-exp(-dt/(strength?65:110)));
    if(abs(light.power-strength)<.002)light.power=strength;
    if(abs(delta)*track.length<.12)light.u=light.target;
    if(abs(light.tail)<.12)light.tail=0;
    if(light.power<=.001&&!strength)light=null;
    return Boolean(fading||light&&(light.power!==strength||light.u!==light.target||light.tail));
  }
  function reflection(spot){
    if(!spot||spot.power<.001)return;
    const track=tracks()[spot.index];
    const {path,length,color}=track;
    const {x,y,r}=along(track,spot.u);
    const reach=clamp(w*.056,22,72);
    const s=spot.u*length;
    // Keep every bloom inside the canvas, including on short screens and
    // around both pins. Only a highlight following the selected ribbon remains.
    const glow=(p,alpha)=>{
      const radius=min(reach,p.x-1,w-p.x-1,p.y-1,h-p.y-1);
      halo(front,p.x,p.y,radius,color,alpha*.29);
      halo(front,p.x,p.y,min(radius,4+p.r*1.25),'234,249,255',alpha*.44);
    };
    front.save();
    front.globalCompositeOperation='lighter';
    if(spot.tail){
      const u=spot.u-spot.tail/length;
      glow(along(track,u-Math.floor(u)),spot.power*abs(spot.tail)/100);
    }
    glow({x,y,r},spot.power);
    const streak=new Path2D();
    for(const p of path){
      if(p.s<s-reach*1.45)continue;
      if(p.s>s+reach*1.45)break;
      streak.lineTo(p.x,p.y);
    }
    const shine=front.createRadialGradient(x,y,0,x,y,reach);
    shine.addColorStop(0,'rgba(239,252,255,.94)');
    shine.addColorStop(.24,'rgba('+color+',.72)');
    shine.addColorStop(.66,'rgba('+color+',.2)');
    shine.addColorStop(1,'rgba('+color+',0)');
    front.strokeStyle=shine;front.lineCap=front.lineJoin='round';
    front.globalAlpha=spot.power*.34;front.lineWidth=clamp(r*1.45,2,14);front.stroke(streak);
    front.globalAlpha=spot.power*.76;front.lineWidth=clamp(r*.24,1,2.4);front.stroke(streak);
    front.restore();
  }
  function composite(t){
    if(dirty)paint();
    front.setTransform(1,0,0,1,0,0);
    front.clearRect(0,0,canvas.width,canvas.height);
    if(flight)front.drawImage(plate,0,0,w*ratio,h*ratio,0,0,canvas.width,canvas.height);
    else front.drawImage(plate,0,0);
    const {edge,cx,cy}=pts;
    front.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    function sheen(x,bloom,lightColor){
      const size=clamp(w*.124,45,185);
      front.save();
      front.globalCompositeOperation='source-atop';
      halo(front,x,cy,size,lightColor,bloom*.8,1.35);
      halo(front,x,cy,size*.33,'248,253,255',bloom*.69,3.8);
      front.restore();
      halo(front,x,cy,min(size*.58,x-1,w-x-1,(cy-1)/.54),lightColor,bloom*.125,.54);
    }
    const progress=ease(t),glow=sin(PI*t);
    if(t<1){
      sheen(mix(edge,cx,progress),glow,blue[6]);
      sheen(mix(w-edge,cx,progress),glow,gold[6]);
    }
    if(!reduced.matches){reflection(fading);reflection(light)}
  }
  function queue(){
    if(!raf&&visible&&w&&h&&!document.hidden)raf=requestAnimationFrame(tick);
  }
  function tick(now){
    raf=0;if(!visible||!w||!h||document.hidden)return;
    const dt=stamp===0?16:clamp(now-stamp,1,48);stamp=now;
    if(begin<0)begin=now;
    // A media-query change can occur between a pointer event and this
    // animation frame. A pending light pass must stop on the very next frame.
    if(reduced.matches)clearLight();
    const t=reduced.matches||rest?1:clamp((now-begin)/duration);
    if(pose!==stations[station]){
      const z=ease(clamp(t*1.12));
      pose=z===1?stations[station]:source.map((a,i)=>mix(a,stations[station][i],z));
      dirty=true;
    }
    // The shell moves with the compositor. Re-project the metal at the
    // interpolated aspect ratio so neither the knot nor the pins get stretched.
    if(flight){
      const z=flight.animation.effect.getComputedTiming().progress;
      if(reduced.matches||z===null||z>=1||flight.animation.playState==='idle'){
        flight=null;size(finalW,finalH);
      }else projectSize(z);
    }
    const moving=advanceLight(dt);
    composite(t);
    rest=t===1;
    if(flight||!rest||moving)queue();
    else stamp=0;
  }
  function projectSize(z){
    w=mix(flight.from.width,finalW,z);h=mix(flight.from.height,finalH,z);
    dirty=true;
  }
  function size(a,b){
    finalW=a;finalH=b;
    const largest=flight?max(a,flight.from.width):a;
    const highest=flight?max(b,flight.from.height):b;
    ratio=min(max(1.75,window.devicePixelRatio||1),2,2800/largest);
    // Allocate once per transition. The final smaller surface is restored
    // when the header has finished moving.
    const rw=round(largest*ratio),rh=round(highest*ratio);
    if(plate.width!==rw)canvas.width=plate.width=rw;
    if(plate.height!==rh)canvas.height=plate.height=rh;
    if(flight)projectSize(flight.animation.effect.getComputedTiming().progress??0);
    else {w=a;h=b}
    dirty=true;
  }
  function resize(){
    const a=canvas.clientWidth,b=canvas.clientHeight;
    if(!a||!b){w=h=finalW=finalH=0;flight=null;clearLight();return}
    if(finalW===a&&finalH===b&&!flight&&ratio===min(max(1.75,window.devicePixelRatio||1),2,2800/a))return;
    if(flight&&finalW===a&&finalH===b)return;
    size(a,b);composite(rest?1:0);queue();
  }
  new ResizeObserver(resize).observe(canvas);
  function clearLight(){pointer=light=fading=null}
  function leave(){pointer=null;queue()}
  new IntersectionObserver(([record])=>{visible=record.isIntersecting;if(!visible)clearLight();queue()}).observe(canvas);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearLight();queue()});
  // Browsers can dispatch the first move before updating a cached media
  // query. Track its position but never start an animation in reduced mode.
  reduced.addEventListener('change',()=>{if(reduced.matches)clearLight();queue()});
  canvas.addEventListener('pointermove',ev=>{
    if(!w||!h||ev.pointerType==='touch')return;
    const rect=canvas.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    pointer={x:(ev.clientX-rect.left)/rect.width,y:(ev.clientY-rect.top)/rect.height};
    if(!reduced.matches)queue();
  },{passive:true});
  canvas.addEventListener('pointerleave',leave);
  canvas.addEventListener('pointercancel',leave);
  window.addEventListener('blur',leave);
  // ResizeObserver supplies the first layout before paint. Avoid forcing
  // a synchronous canvas allocation while the original client boots.
  return (next,animate=true,moving=null)=>{
    if(!stations[next]||next===station)return;
    source=pose;station=next;begin=-1;rest=false;duration=next===4?720:1150;
    if(!animate||reduced.matches||!visible||document.hidden){
      pose=stations[next];dirty=true;rest=true;
      if(flight){flight=null;size(finalW,finalH)}
      if(w&&h)composite(1);
    }else if(moving&&canvas.clientWidth&&canvas.clientHeight){
      flight=moving;
      size(canvas.clientWidth,canvas.clientHeight);
      composite(0);
    }
    queue();
  };
}

const root=document.documentElement;
const by=id=>document.getElementById(id);
const storageKey='svyazka.flow.layout';
const options=[
  ['1','Поток','Задача в центре экрана'],
  ['2','Рабочий стол','Заказы, чат и задание рядом'],
  ['3','Сначала примеры','Начните с готовой ситуации'],
  ['4','Разговор','Текст или голос на первом плане'],
  ['5','Крупный текст','Больше шрифт и кнопки'],
  ['classic','Прежний дизайн','Светлое оформление сайта']
];
const valid=id=>options.some(([key])=>key===id);
const currentQuery=()=>new URL(location.href).searchParams.get('flow');
function initial(){
  const url=currentQuery();
  if(valid(url)) return url;
  try {const saved=localStorage.getItem(storageKey);if(valid(saved)) return saved;} catch {}
  return '1';
}
function node(tag,cls,text=''){
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
function button(cls,text){
  const n=node('button',cls,text);n.type='button';return n;
}
function symbol(name){
  const i=node('i','bi bi-'+name);i.setAttribute('aria-hidden','true');return i;
}
const open=button('flow-open');
open.id='flow-open';
open.title='Сменить дизайн';
const openLabel=node('span','','Дизайн');
open.append(symbol('sliders2'),openLabel);
open.setAttribute('aria-haspopup','dialog');
open.setAttribute('aria-controls','flow-menu');
const controls=document.querySelector('.profile-tools,header .bar,main>header');
if(!controls)return;
controls.append(open);
const menu=node('dialog','flow-menu');
menu.id='flow-menu';
menu.lang='ru';
const menuTitle=node('h2','','Дизайн сайта');
menuTitle.id='flow-menu-title';
menu.setAttribute('aria-labelledby',menuTitle.id);
const close=button('flow-close');
close.setAttribute('aria-label','Закрыть выбор дизайна');
close.append(symbol('x-lg'));
const top=node('div','flow-menu-top');top.append(menuTitle,close);menu.append(top);
const picks=options.map(([id,title,sub],i)=>{
  const item=button('flow-pick');
  item.dataset.choice=id;
  const thumb=node('span','flow-thumb');
  thumb.setAttribute('aria-hidden','true');
  thumb.append(symbol(['water','layout-three-columns','grid','mic','type','sun'][i]));
  const name=node('span','flow-name');name.append(node('b','',title),node('small','',sub));
  item.append(thumb,name,symbol('check2'));
  item.addEventListener('click',()=>{menu.close();choose(id,true)});
  menu.append(item);return item;
});
document.body.append(menu);
open.addEventListener('click',()=>{
  if(menu.open)return;
  menu.showModal();
  picks.find(item=>item.getAttribute('aria-pressed')==='true')?.focus({preventScroll:true});
});
close.addEventListener('click',()=>menu.close());
menu.addEventListener('click',event=>{
  const r=menu.getBoundingClientRect();
  if(event.target===menu && (event.clientX<r.left || event.clientY<r.top || event.clientX>r.right || event.clientY>r.bottom)) menu.close();
});

const theme=document.querySelector('meta[name=theme-color]');
const oldTheme=theme?.content;
let mode,started=false,signal;
function choose(next,remember=false){
  if(!valid(next))return;
  mode=next;
  if(mode==='classic')delete root.dataset.flow;
  else root.dataset.flow=mode;
  const brand=document.querySelector('img.logo-art[data-classic-src]');
  const tabIcon=document.querySelector('link[rel=icon]');
  if(brand&&tabIcon){
    const src=mode==='classic'?brand.dataset.classicSrc:tabIcon.href;
    if(brand.getAttribute('src')!==src)brand.src=src;
  }
  if(theme)theme.content=mode==='classic'?oldTheme:'#080b10';
  for(const item of picks)item.setAttribute('aria-pressed',String(item.dataset.choice===mode));
  open.setAttribute('aria-label','Дизайн сайта · '+options.find(([id])=>id===mode)[1]);
  refresh();
  if(remember){
    try{localStorage.setItem(storageKey,mode)}catch{}
    if(currentQuery()!==null){
      const url=new URL(location.href);url.searchParams.set('flow',mode);
      history.replaceState(history.state,'',url);
    }
  }
  if(wave&&mode!=='classic'&&!started){
    started=true;
    if(window.ResizeObserver&&window.IntersectionObserver){
      signal=drawLink(wave);
      signal?.(Number(root.dataset.flowStep||0),false);
    }
  }
}

// Customer pages keep their existing document, file and demonstration state.
const wave=node('canvas','flow-wave');
wave.setAttribute('aria-hidden','true');
const headline=document.querySelector('h1');
headline.before(wave);
function refresh(){
  document.body.classList.toggle('flow-reading',mode==='5');
}
const results=by('cards');
if(results){
  const label=node('h2','flow-accessible','Подходящие исполнители');
  results.before(label);
}
choose(initial());

})();
