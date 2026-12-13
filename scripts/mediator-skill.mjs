// Provision the versioned server role in the configured Studio folder. No chats,
// secrets, tools or customer records are included in the package.
import {readFileSync,writeFileSync} from 'node:fs';
import {withLocalAI} from '../lib/windows-ai.mjs';
import {defaultModel,reviewSchema,skill} from '../lib/mediator-agent.mjs';

const env=withLocalAI(process.env);
if(!env.YANDEX_FOLDER_ID||!env.YANDEX_API_KEY)throw Error('Нужны настройки AI Studio.');
const headers={'OpenAI-Project':env.YANDEX_FOLDER_ID,'x-data-logging-enabled':'false',Authorization:'Api-Key '+env.YANDEX_API_KEY};
async function request(path='',body){
  const res=await fetch('https://ai.api.cloud.yandex.net/v1/skills'+path,{
    method:body?'POST':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error('Skills API · '+res.status);
  return res;
}
const file=readFileSync(new URL('../ai-studio/mediator/SKILL.md',import.meta.url));
const config={name:skill,model:defaultModel,temperature:0.1,max_output_tokens:720,store:false,
  tools:[],tasks:['review','draft','risk','explain'],reviewSchema,privateOutput:{answer:'string'}};
const list=(await (await request('?limit=100')).json()).data;
let record=list.find(r=>r.name===skill);
if(!record){
  const data=new FormData();
  data.append('files',new Blob([file],{type:'text/markdown'}),skill+'/SKILL.md');
  data.append('files',new Blob([JSON.stringify(config,null,2)+'\n'],{type:'application/json'}),skill+'/configuration.json');
  record=await (await request('',data)).json();
}
if(record.name!==skill||!/^skill_[\w-]+$/.test(record.id)||!record.latest_version)throw Error('Не удалось проверить навык');
const {id,latest_version:version}=record;
const zip=await (await request('/'+id+'/versions/'+version+'/content')).arrayBuffer();
if(new DataView(zip).getUint16(0)!==0x504b)throw Error('Проверьте содержимое версии.');
if(process.argv[2])writeFileSync(process.argv[2],Buffer.from(zip));
console.log(JSON.stringify({name:skill,id,version,bytes:zip.byteLength}));
