'use strict';
function setupDictation({mic,options,offline,field,lang,t,feedback,insert,available,chooseSpeechLanguage=start=>start()}) {
  const regions={ru:'ru-RU',en:'en-US',fr:'fr-FR',de:'de-DE',es:'es-ES'};
  const Native=window.SpeechRecognition||window.webkitSpeechRecognition;
  const Context=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  const canTranscribe=()=>Boolean(available()&&Context&&window.Worker);
  const canRecord=()=>Boolean(canTranscribe()&&window.MediaRecorder&&navigator.mediaDevices?.getUserMedia);
  let current=null,worker=null,workerTimer=null,agreed=false,preferLocal=false;

  function refresh() {
    mic.hidden=!Native&&!canRecord();
    mic.setAttribute('data-language',lang().toUpperCase());
    mic.setAttribute('aria-pressed',String(Boolean(current)));
    mic.title=current?t(current.pending?'cancelSpeech':'stop'):t('mic')+' · '+regions[lang()];
    mic.setAttribute('aria-label',mic.title);
    offline.textContent=t('offline');
    options.hidden=true;
  }
  function release(task) {
    if(task.meter)clearInterval(task.meter);
    task.context?.close().catch(()=>{});
    task.context=null;
    task.stream?.getTracks().forEach(track=>track.stop());
    task.stream=null;
  }
  function finish(task) {
    current=null;
    clearTimeout(task.timeout);
    clearTimeout(task.grace);
    if(task.recorder?.state==='recording') task.recorder.stop();
    release(task);
    task.native?.abort();
    if(task.dialog?.open)task.dialog.close('cancel');
    if(task.preview!==undefined && field.value===task.preview) {
      field.value=task.before;
      field.dispatchEvent(new Event('input'));
    }
    mic.classList.remove('working');
    refresh();
  }
  function terminate() {
    clearTimeout(workerTimer);
    worker?.terminate();worker=null;
  }
  function abort() {
    if(!current)return;
    if(current.pending)terminate();
    finish(current);
    feedback();
  }
  function fail(task,key='unsupported') {
    if(task!==current)return;
    finish(task);
    feedback(t(key),true);
    if(task.browser && key==='unsupported' && canRecord()) options.hidden=false;
  }
  function recognized(task,text) {
    if(task!==current)return;
    if(!text?.trim())return fail(task);
    finish(task);
    insert(text.trim(),task.lang);
  }
  function startTask() {
    current={lang:lang()};
    refresh();
    return current;
  }

  // Native results replace one another. Keep the original draft separate until commit.
  function preview(task,text) {
    if(!field)return feedback(text);
    task.before??=field.value;
    task.preview=[task.before.trim(),text].filter(Boolean).join('\n').slice(0,field.maxLength);
    field.value=task.preview;
    field.scrollTop=field.scrollHeight;
    field.dispatchEvent(new Event('input'));
  }
  field?.addEventListener('input',()=>{
    if(current?.preview!==undefined && field.value!==current.preview) abort();
  });

  // Web Speech can be present without a working service. Keep the same utterance
  // in memory until a transcript arrives or the user chooses local processing.
  function useBrowser(task,track) {
    task.browser=true;
    try {
      const speech=task.native=new Native();
      speech.lang=regions[task.lang];
      speech.interimResults=true;
      speech.maxAlternatives=1;
      speech.continuous=false;
      speech.onresult=event=>{
        if(current!==task||task.native!==speech)return;
        const results=Array.from(event.results);
        const text=results.map(r=>r[0]?.transcript?.trim()).filter(Boolean).join(' ');
        if(!text)return;
        task.text=text;
        if(results.every(r=>r.isFinal))return recognized(task,text);
        preview(task,text);
      };
      speech.onend=()=>browserDone(task);
      speech.onerror=event=>browserDone(task,event.error);
      if(track)speech.start(track);
      else speech.start();
    } catch {browserDone(task);}
  }
  function browserDone(task,error) {
    if(current!==task||task.pending)return;
    task.native=null;
    if(task.text)return recognized(task,task.text);
    if(!task.recorder) {
      if(error==='not-allowed')return fail(task,'permission');
      return fail(task,error==='audio-capture'?'noMic':'unsupported');
    }
    // Early network errors must not cut off the recording. Wait for pause or Stop.
    if(task.blob)transcribe(task,task.blob);
  }
  function stop(task) {
    if(current!==task||task.stopping)return;
    task.stopping=true;
    clearTimeout(task.timeout);
    feedback(t('finishingSpeech'));
    task.timeout=setTimeout(()=>fail(task),5000);
    if(task.recorder?.state==='recording')task.recorder.stop();
    if(task.native) {
      const speech=task.native;
      task.grace=setTimeout(()=>{
        if(current!==task||task.native!==speech)return;
        browserDone(task);
        speech.abort();
      },1600);
      try {speech.stop();} catch {browserDone(task);}
    }
    release(task);
  }
  function watchPause(task,stream) {
    // The timer and manual Stop remain available when Web Audio is suspended.
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    try {
      const context=task.context=new Audio();
      const analyser=context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples=new Float32Array(analyser.fftSize);
      let loud=0,quiet=0;
      task.meter=setInterval(()=>{
        if(context.state!=='running')return;
        analyser.getFloatTimeDomainData(samples);
        let power=0;
        for(const v of samples)power+=v*v;
        if(power/samples.length>.012**2) {loud++;quiet=0;}
        else if(loud>=3 && ++quiet>=20)stop(task);
      },100);
    } catch { /* Optional pause detection. */ }
  }
  async function listen(localOnly) {
    if(current||mic.disabled)return;
    const task=startTask();
    if(localOnly && !(await consent(task)))return;
    if(task!==current)return;
    if(canRecord()) {
      feedback(t('openingMic'));
      try {
        const stream=await navigator.mediaDevices.getUserMedia({audio:true});
        if(current!==task){stream.getTracks().forEach(track=>track.stop());return;}
        task.stream=stream;
        const rec=new MediaRecorder(stream);
        const parts=[];
        rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
        rec.onerror=()=>fail(task,'noMic');
        rec.onstop=()=>{
          if(current!==task)return;
          if(!task.stopping)stop(task);
          task.blob=new Blob(parts,{type:rec.mimeType});
          if(!task.native)transcribe(task,task.blob);
        };
        rec.start();
        task.recorder=rec;
        watchPause(task,stream);
      } catch(e) {
        release(task);
        if(e.name==='NotAllowedError'||e.name==='SecurityError')return fail(task,'permission');
        if(localOnly||e.name==='NotFoundError')return fail(task,'noMic');
      }
    }
    if(current!==task)return;
    feedback(t('listen'));
    task.timeout=setTimeout(()=>stop(task),27000);
    if(!localOnly)useBrowser(task,task.stream?.getAudioTracks()[0]);
  }
  function consent(task) {
    if(agreed)return Promise.resolve(true);
    const dialog=task.dialog=document.getElementById('speech-consent');
    dialog.returnValue='cancel';
    dialog.lang=task.lang;
    dialog.querySelector('#speech-title').textContent=t('offline');
    dialog.querySelector('#speech-note').textContent=t(task.browser?'fallbackDownload':'download');
    dialog.querySelector('#speech-cancel').textContent=t('close');
    dialog.querySelector('#speech-accept').textContent=t('continue');
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>{
        if(current!==task)return resolve(false);
        agreed=dialog.returnValue==='start';
        if(!agreed)abort();
        resolve(agreed);
      },{once:true});
      dialog.showModal();
    });
  }
  async function transcribe(task,blob) {
    if(task!==current||task.pending)return;
    clearTimeout(task.timeout);
    task.pending=true;
    refresh();
    mic.classList.add('working');
    feedback(t('loading'));
    try {
      if(blob.size>6*1024*1024||!blob.size)return fail(task,'audioLimit');
      const decoded=await new Context(1,1,16000).decodeAudioData(await blob.arrayBuffer());
      if(task!==current)return;
      if(decoded.duration>30||decoded.duration<.25)return fail(task,'audioLimit');
      const samples=decoded.getChannelData(0).slice();
      if(!samples.some(v=>Math.abs(v)>.008))return fail(task,'silence');
      if(!(await consent(task))||task!==current)return;
      clearTimeout(workerTimer);
      if(!worker)feedback(t('startingSpeech'));
      worker??=new Worker('/speech-worker.js?v=8',{type:'module'});
      const failed=()=>{
        if(current!==task)return;
        terminate();
        fail(task,'modelError');
      };
      worker.onmessage=({data})=>{
        if(task!==current)return;
        if(data.mb){feedback(t('modelProgress').replace('{mb}',data.mb));return;}
        if(data.ready){feedback(t('loading'));return;}
        if(data.error)return failed();
        if(task.browser&&data.text)preferLocal=true;
        worker.onmessage=worker.onerror=null;
        workerTimer=setTimeout(terminate,90000);
        recognized(task,data.text);
      };
      worker.onerror=failed;
      task.timeout=setTimeout(failed,180000);
      worker.postMessage({language:task.lang,samples},[samples.buffer]);
    } catch {fail(task);}
  }
  mic.addEventListener('click',()=>{
    if(!current)return chooseSpeechLanguage(()=>listen(!Native||(preferLocal&&canRecord())));
    if(current.pending||(!current.recorder&&!current.native))return abort();
    stop(current);
  });
  offline.addEventListener('click',()=>listen(true));
  window.addEventListener('pagehide',()=>{abort();terminate();});
  return {abort,refresh,file(blob){
    if(blob.size>6*1024*1024||!blob.size)return feedback(t('audioLimit'),true);
    if(!canTranscribe())return feedback(t('unsupported'),true);
    abort();
    return chooseSpeechLanguage(()=>{if(!mic.disabled)transcribe(startTask(),blob);});
  }};
}
