'use strict';
function setupDictation({mic,options,offline,lang,t,feedback,insert,available,chooseSpeechLanguage=start=>start()}) {
  const regions={ru:'ru-RU',en:'en-US',fr:'fr-FR',de:'de-DE',es:'es-ES'};
  const Native=window.SpeechRecognition||window.webkitSpeechRecognition;
  let current=null,worker=null,workerTimer=null,agreed=false;
  const canRecord=()=>Boolean(available()&&window.MediaRecorder&&navigator.mediaDevices?.getUserMedia&&window.Worker);
  function refresh() {
    mic.hidden=!Native&&!canRecord();
    mic.setAttribute('aria-label',t('mic')+' · '+regions[lang()]);
    mic.setAttribute('data-language',lang().toUpperCase());
    mic.title=t('mic')+' · '+regions[lang()];
    offline.textContent=t('offline');
    options.hidden=true;
  }
  function finish(task) {
    clearTimeout(task.timeout);
    task.stream?.getTracks().forEach(track=>track.stop());
    if(current!==task) return;
    current=null;
    mic.setAttribute('aria-pressed','false');
    mic.classList.remove('working');
    mic.title=t('mic')+' · '+regions[lang()];
  }
  function terminate() {
    clearTimeout(workerTimer);
    worker?.terminate();worker=null;
  }
  function abort() {
    const task=current;
    if(!task)return;
    const pending=task.pending;
    finish(task);
    if(pending)terminate();
    task.native?.abort();
    if(task.recorder?.state==='recording') task.recorder.stop();
    feedback();
  }
  function fail(task,permission=false,key='unsupported') {
    if(task!==current)return;
    finish(task);
    feedback(t(permission?'permission':key),true);
    if(task.native && !permission && canRecord())options.hidden=false;
  }
  function recognized(task,text) {
    if(task!==current)return;
    if (!text?.trim())return fail(task);
    finish(task);insert(text.trim(),task.lang);
  }
  function startTask() {
    options.hidden=true;
    current={lang:lang()};
    mic.setAttribute('aria-pressed','true');
    feedback(t('listen'));
    return current;
  }
  function useBrowser() {
    const task=startTask();
    try {
      const speech=task.native=new Native();
      speech.lang=regions[task.lang];
      speech.interimResults=true;
      speech.maxAlternatives=1;
      speech.continuous=false;
      // Results are cumulative. Replace the previous draft instead of appending the same words.
      speech.onresult=event=>{
        if(current!==task)return;
        task.text=Array.from(event.results,r=>r[0]?.transcript?.trim()).filter(Boolean).join(' ');
        if(task.text)feedback(task.text);
      };
      speech.onend=()=>recognized(task,task.text);
      speech.onerror=event=>fail(task,['not-allowed','service-not-allowed','audio-capture'].includes(event.error));
      task.timeout=setTimeout(()=>{if(task===current){speech.stop();task.timeout=setTimeout(()=>recognized(task,task.text),1800);}},27000);
      speech.start();
    } catch {fail(task);}
  }
  function consent() {
    if(agreed)return Promise.resolve(true);
    const dialog=document.getElementById('speech-consent');
    dialog.returnValue='cancel';
    dialog.lang=lang();
    dialog.querySelector('#speech-title').textContent=t('offline');
    dialog.querySelector('#speech-note').textContent=t('download');
    dialog.querySelector('#speech-cancel').textContent=t('close');
    dialog.querySelector('#speech-accept').textContent=t('continue');
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>{agreed=dialog.returnValue==='start';resolve(agreed);},{once:true});
      dialog.showModal();
    });
  }
  async function transcribe(task,blob) {
    if(task!==current)return;
    clearTimeout(task.timeout);
    task.pending=true;feedback(t('loading'));mic.classList.add('working');
    try {
      if(blob.size>6*1024*1024||!blob.size)return fail(task,false,'audioLimit');
      const Context=window.OfflineAudioContext||window.webkitOfflineAudioContext;
      const decoded=await new Context(1,1,16000).decodeAudioData(await blob.arrayBuffer());
      if(task!==current)return;
      if(decoded.duration>30||decoded.duration<.25)return fail(task,false,'audioLimit');
      const samples=decoded.getChannelData(0).slice();
      if(!samples.some(v=>Math.abs(v)>.008))throw Error('silence');
      clearTimeout(workerTimer);
      if(!worker)feedback(t('startingSpeech'));
      worker??=new Worker('/speech-worker.js?v=7',{type:'module'});
      worker.onmessage=({data})=>{
        if(task!==current)return;
        if(data.ready){feedback(t('loading'));return;}
        if(data.error){terminate();fail(task);return;}
        workerTimer=setTimeout(terminate,90000);
        recognized(task,data.text);
      };
      worker.onerror=()=>{terminate();fail(task);};
      task.timeout=setTimeout(()=>{terminate();fail(task);},120000);
      worker.postMessage({language:task.lang,samples},[samples.buffer]);
    } catch {fail(task);}
  }
  async function useLocal() {
    if(!canRecord()||!await consent()||mic.disabled)return;
    const task=startTask();
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      task.stream=stream;
      if(current!==task){finish(task);return;}
      const rec=task.recorder=new MediaRecorder(stream);
      const parts=[];
      rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      rec.onerror=()=>fail(task);
      rec.onstop=()=>{
        stream.getTracks().forEach(track=>track.stop());
        if(current===task)transcribe(task,new Blob(parts,{type:rec.mimeType}));
      };
      rec.start();
      task.timeout=setTimeout(()=>{if(rec.state==='recording')rec.stop();},27000);
    } catch(e) {fail(task,e.name==='NotAllowedError');}
  }
  mic.addEventListener('click',()=>{
    if(!current)return chooseSpeechLanguage(Native?useBrowser:useLocal);
    if(current.native)current.native.stop();
    else if(current.recorder?.state==='recording') current.recorder.stop();
    else abort();
  });
  offline.addEventListener('click',()=>{if(!current&&!mic.disabled)useLocal();});
  window.addEventListener('pagehide',()=>{abort();terminate();});
  return {abort,refresh,file(blob){
    if(!available())return feedback(t('unsupported'),true);
    if(blob.size>6*1024*1024||!blob.size)return feedback(t('audioLimit'),true);
    return chooseSpeechLanguage(async()=>{
      if(!await consent()||mic.disabled)return;
      abort();transcribe(startTask(),blob);
    });
  }};
}
