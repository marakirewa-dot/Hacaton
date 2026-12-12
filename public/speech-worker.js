// Load only after opt-in. The worker receives mono PCM, never sends it to the server.
import {env,pipeline} from '/speech-assets/transformers.min.js';
env.allowRemoteModels=false;
env.allowLocalModels=true;
env.localModelPath=self.location.origin+'/speech-assets/';
env.backends.onnx.wasm.wasmPaths=env.localModelPath;
env.backends.onnx.wasm.numThreads=1;
env.backends.onnx.wasm.proxy=false;
let recognizer;
// Multiple model files load concurrently. Report each whole MB only once.
const bytes=new Map();
let reported=0;
function progress({status,file,loaded}) {
  if(status!=='progress'||!loaded)return;
  bytes.set(file,loaded);
  const mb=Math.floor([...bytes.values()].reduce((a,b)=>a+b,0)/1048576);
  if(mb>reported) {
    reported=mb;
    self.postMessage({mb});
  }
}
self.onmessage=async({data:{samples,language}})=>{
  try {
    if (!(samples instanceof Float32Array)||samples.length<3200||samples.length>480000)throw Error('length');
    const names={ru:'russian',en:'english',de:'german',fr:'french',es:'spanish'};
    recognizer??=await pipeline('automatic-speech-recognition','whisper-tiny',{device:'wasm',dtype:'q8',progress_callback:progress});
    self.postMessage({ready:true});
    // A clipped initial consonant or a very quiet recording can lose the subject.
    // Keep 400 ms before the first sound so microphone startup latency does not
    // shift a short phrase by several seconds in the model's input.
    const first=samples.findIndex(x=>Math.abs(x)>.012);
    const audio=samples.subarray(Math.max(0,first-6400));
    const pcm=new Float32Array(audio.length+8000);
    let peak=0;
    for (const x of audio) peak=Math.max(peak,Math.abs(x));
    if(!Number.isFinite(peak)||peak<.008) throw Error('silence');
    const gain=Math.min(8,.85/peak);
    for(let i=0;i<audio.length;i++)pcm[i+3200]=audio[i]*gain;
    const {text}=await recognizer(pcm,{language:names[language],task:'transcribe',max_new_tokens:140});
    self.postMessage({text:text.trim()});
  } catch(e) {self.postMessage({error:String(e.message||'ASR').slice(0,160)});}
};
