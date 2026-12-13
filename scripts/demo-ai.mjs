import {readFileSync,existsSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {join} from 'node:path';
import {withLocalAI} from '../lib/windows-ai.mjs';

// Only model settings can enter the sandbox. Never import mail, database or admin options.
export function demoAI() {
  const local=new URL('../.env',import.meta.url);
  const vars=existsSync(local)?parseEnv(readFileSync(local,'utf8')):{};
  const get=name=>process.env[name]?.trim()||vars[name]?.trim();
  if(get('AI_OFFLINE')==='1')return {AI_OFFLINE:'1'};
  const names=['YANDEX_API_KEY','YANDEX_FOLDER_ID','YANDEX_MODEL','YANDEX_MANAGER_MODEL','YANDEX_MEDIATOR_MODEL','YANDEX_SKILLS'];
  const env=Object.fromEntries(names.filter(get).map(name=>[name,get(name)]));
  const file=process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'KodVnedreniya','svyazka-demo.json');
  const ai=withLocalAI(env,file&&existsSync(file)?file:undefined);
  return ai.YANDEX_API_KEY&&ai.YANDEX_FOLDER_ID?{...ai,AI_OFFLINE:'0'}:{AI_OFFLINE:'1'};
}
