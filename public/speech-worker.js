// Load only after opt-in. The worker receives mono PCM, never sends it to the server.
import {env,pipeline} from '/speech-assets/transformers.min.js';
env.allowRemoteModels=false;
env.allowLocalModels=true;
env.localModelPath=self.location.origin+'/speech-assets/';
env.backends.onnx.wasm.wasmPaths=env.localModelPath;
env.backends.onnx.wasm.numThreads=1;
env.backends.onnx.wasm.proxy=false;
let recognizer;
self.onmessage=async({data:{samples,language}})=>{
  try {
    if (!(samples instanceof Float32Array)||samples.length<3200||samples.length>480000)throw Error('length');
    const names={ru:'russian',en:'english',de:'german',fr:'french',es:'spanish'};
    recognizer??=await pipeline('automatic-speech-recognition','whisper-tiny',{device:'wasm',dtype:'q8'});
    self.postMessage({ready:true});
    // A clipped initial consonant or a very quiet recording can lose the subject.
    const pcm=new Float32Array(samples.length+8000);
    let peak=0;
    for (const x of samples) peak=Math.max(peak,Math.abs(x));
    if(!Number.isFinite(peak)||peak<.008) throw Error('silence');
    const gain=Math.min(8,.85/peak);
    for(let i=0;i<samples.length;i++)pcm[i+3200]=samples[i]*gain;
    const {text}=await recognizer(pcm,{language:names[language],task:'transcribe',max_new_tokens:140});
    self.postMessage({text:text.trim()});
  } catch(e) {self.postMessage({error:String(e.message||'ASR').slice(0,160)});}
};
