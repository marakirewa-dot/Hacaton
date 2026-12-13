// The manager's chat has its own attachment tray. The assistant only reads
// one file locally and puts the result in the editable draft.
function setupAssistantFiles(readFile){
  const input=$('source-file'),page=$('chat-page'),composer=$('composer');
  const shell=composer.querySelector('.input-shell');
  const labels={
    ru:['Отпустите файл, чтобы добавить в черновик','Добавляйте по одному файлу.','Выберите непустой файл до 6 МБ.'],
    en:['Drop a file to add it to your draft','Add one file at a time.','Choose a non-empty file up to 6 MB.'],
    de:['Datei zum Entwurf hinzufügen','Bitte nur eine Datei ablegen.','Wählen Sie eine nicht leere Datei bis 6 MB.'],
    fr:['Déposez un fichier pour l’ajouter au brouillon','Ajoutez un fichier à la fois.','Choisissez un fichier non vide de 6 Mo maximum.'],
    es:['Suelte el archivo para añadirlo al borrador','Añada un archivo a la vez.','Elija un archivo no vacío de hasta 6 MB.']
  };
  const copy=()=>labels[chatLanguage()]||labels.ru;
  const ready=()=>!page.hidden&&!composer.hidden&&!$('attach').disabled&&!document.querySelector('dialog[open]');
  function add(files){
    if(!ready()||!files.length)return;
    if(files.length!==1)return feedback(copy()[1],true);
    const file=files[0];
    if(!file.size||file.size>6*1024*1024)return feedback(copy()[2],true);
    readFile(file);
  }
  input.addEventListener('change',()=>{
    const files=[...input.files];
    input.value='';
    add(files);
  });
  let idle;
  function clear(){
    clearTimeout(idle);
    shell.removeAttribute('data-file-drop');
  }
  function drag(event){
    const transfer=event.dataTransfer;
    if(!transfer?.types.includes('Files')||event.defaultPrevented)return;
    // Prevent the browser from replacing the chat tab with a local document,
    // including while a request is pending or a dialog is open.
    event.preventDefault();
    const allowed=ready()&&!page.querySelector('.conversation .dk-picker');
    if(event.type==='drop'){
      clear();
      if(allowed)add(transfer.files);
      return;
    }
    transfer.dropEffect=allowed?'copy':'none';
    if(!allowed)return clear();
    if(!shell.hasAttribute('data-file-drop'))shell.dataset.fileDrop=copy()[0];
    // An OS drag cancelled outside the tab may stop without dragleave/dragend.
    clearTimeout(idle);
    idle=setTimeout(clear,1200);
  }
  for(const name of ['dragenter','dragover','drop'])document.addEventListener(name,drag);
  document.addEventListener('dragleave',event=>{if(!event.relatedTarget)clear()});
  document.addEventListener('dragend',clear);
  window.addEventListener('blur',clear);
  window.addEventListener('pagehide',clear);
}
