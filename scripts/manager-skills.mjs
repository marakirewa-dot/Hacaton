// One-time provisioning. Only project-owned instructions and non-secret settings
// are sent to AI Studio. No live company or client data is part of the package.
// The site uses the same skill bodies inline, without a remote shell on live requests.
import {readFileSync} from 'node:fs';
import {withLocalAI} from '../lib/windows-ai.mjs';
import {skillNames,managerInstructions} from '../lib/manager-prompt.mjs';
import {defaultModel} from '../lib/manager-agent.mjs';

const env=withLocalAI(process.env);
if(!env.YANDEX_FOLDER_ID||!env.YANDEX_API_KEY)throw Error('Нужны настройки Yandex AI Studio.');
const headers=new Headers({'OpenAI-Project':env.YANDEX_FOLDER_ID,'x-data-logging-enabled':'false'});
headers.set('Authorization','Api-Key '+env.YANDEX_API_KEY);
async function skills(path='',body){
  const res=await fetch('https://ai.api.cloud.yandex.net/v1/skills'+path,{
    method:body?'POST':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!res.ok){
    const reason=(await res.json().catch(()=>({})))?.error?.code;
    throw Error('Skills API · '+res.status+' '+(reason||''));
  }
  return res.json();
}
const list=(await skills('?limit=100')).data;
const result={};
const main='svyazka-deal-manager';
// Also publish a self-contained, reusable role for Studio. The server sends
// these same instructions inline to support per-company response schemas.
const role=[
  '---','name: '+main,
  'description: Ведение учебной сделки в Связке от согласованного ТЗ до встречи и демонстрационных подписей. Входом служат одна карточка, ТЗ и общие сообщения участников.',
  '---','',managerInstructions,''
].join('\n');
const config={name:main,model:defaultModel,temperature:0.15,max_output_tokens:600,
  store:false,tools:[],skills:skillNames,
  input:['profile','brief','messages','proposed','stage','current','replyOnly'],
  dialogue:{replyOnly:true,output:{reply:'string'},temperature:0.35},
  output:{service:'profile.services[].id | profile',fit:['supported','check','outside'],next:['clarify','offer','answer'],
    reply:'string',scope:'string',result:'string'}};
for(const name of [...skillNames,main]){
  let record=list.find(r=>r.name===name);
  if(!record){
    const data=new FormData();
    const file=name===main?role:readFileSync(new URL('../ai-studio/manager/skills/'+name+'/SKILL.md',import.meta.url));
    data.append('files',new Blob([file],{type:'text/markdown'}),name+'/SKILL.md');
    if(name===main)data.append('files',new Blob([JSON.stringify(config,null,2)+'\n'],{type:'application/json'}),name+'/configuration.json');
    record=await skills('',data);
  }
  if(record.name!==name||!/^skill_[\w-]+$/.test(record.id)||!record.latest_version)throw Error('Проверьте навык '+name);
  result[name]={id:record.id,version:record.latest_version};
}
console.log(JSON.stringify(result));
