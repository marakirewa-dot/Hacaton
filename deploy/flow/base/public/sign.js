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

