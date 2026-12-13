import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const flow=join(root,'deploy','flow');
const base=join(flow,'base','public');
const sha=async (dir,name)=>createHash('sha256').update(await readFile(join(dir,name))).digest('hex');

test('Поток · из исходников воспроизводятся все файлы интерфейса и их версии',async t=>{
  const temp=resolve(tmpdir());
  const output=await mkdtemp(join(temp,'svyazka-flow-'));
  t.after(async()=>{
    assert.equal(dirname(output),temp);
    await rm(output,{recursive:true,force:true});
  });
  const manifest=JSON.parse(await readFile(join(flow,'manifest.json'),'utf8'));
  execFileSync(process.execPath,[join(flow,'build.mjs'),base,output],{windowsHide:true});
  const names=Object.keys(manifest).sort();
  assert.equal(names.length,12);
  assert.deepEqual((await readdir(output)).sort(),names);
  for(const name of names){
    const {before,after,path}=manifest[name];
    if(name.endsWith('.html')){
      assert.equal(path,name==='index.html'?'/':'/'+name.slice(0,-5));
    }else{
      const section=name.split('.')[0];
      const page=['decision','app'].includes(section)?'index':section;
      const html=await readFile(join(output,page+'.html'),'utf8');
      assert.ok(path.startsWith('/'+name+'?v=flow-')&&html.includes('"'+path+'"'),path);
    }
    assert.equal(await sha(base,name),before,'Исходный файл '+name);
    assert.equal(await sha(output,name),after,'Сборка '+name);
    assert.equal(await sha(join(root,'public'),name),after,'Опубликованный файл '+name);
  }
});
