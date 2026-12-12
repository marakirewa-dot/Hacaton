// Run an installed copy outside the checkout. Never execute project code here.
import {execFileSync} from 'node:child_process';
import {existsSync, lstatSync, readFileSync, realpathSync, writeFileSync, appendFileSync, watch} from 'node:fs';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo='marakirewa-dot/Hacaton';
const url='https://github.com/'+repo+'.git';
const release='f8e0b304b08d0ed23a96d31205a557f916ff2e72';
const branch='codex/site-sync';
const snapshots='refs/svyazka/snapshots', published='refs/svyazka/published';
const ignore=/(^|\/)(?:\.git|node_modules|\.local|outputs?|coverage|dist|tmp|private|uploads?|backups?|logs?|speech-assets|legacy|secrets?)(?:\/|$)/i;
const blocked=/(^|[./_-])(?:env|secret[s]?|tokens?|passwords?|credentials?|private[-_]?key|test-partner|kp-local|sessions?|cookies?|customer-data|dump|backup|local)(?=[./_-]|$)/i;
export function eligible(file,tracked){
  if(ignore.test(file)||file.includes('\\')||/[\0-\x1f]/.test(file))return false;
  if(file==='start-local.mjs')return true;
  if(blocked.test(file)||file.split('/').some(s=>s.startsWith('.')))return false;
  if(/^(?:[a-z0-9_-]+\.(?:mjs|js|ts|html|css|md)|Dockerfile|package(?:-lock)?\.json|Start-Assistant\.cmd|REPORT\.txt)$/i.test(file))return true;
  if(/^(?:lib|public|tests|scripts|docs|ai-studio|deploy)\/.+\.(?:mjs|js|ts|jsx|tsx|css|html|md|py|ps1|svg|sql|vue|svelte)$/i.test(file))return true;
  return tracked&&/^(?:data|lib|public|tests|ai-studio|deploy)\/.+\.(?:json|txt|conf|service|png|jpe?g|ico|webp|woff2?)$/i.test(file);
}
export function sensitive(line){
  return /-----BEGIN [\w ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-|AIza|xox[baprs]-|AQVN|y0_)[\w-]{15,}|AKIA[A-Z0-9]{16}|https?:\/\/\S+:[^/\s]+@|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^/ ]+@|#access=[\w-]{20,}|[A-Za-z0-9_-]{48,}/i.test(line)||
    /(?:password|passwd|secret|authorization|access[_-]?token|api[_-]?key|private[_-]?key|mailbox[_-]?key)["']?\s*[:=]\s*["'\x60][^"'\x60\r\n]{6,}["'\x60]/i.test(line);
}

// Never base a new installation on a stale checkout that would roll back
// another machine's published changes. Do not reset a pending offline queue.
export function initializeRefs(g,transaction){
  const local=g('for-each-ref','--format=%(refname)',snapshots,published).trim().split('\n');
  if(local.includes(snapshots)&&local.includes(published))return;
  const remote=new Map(g('ls-remote','--heads',url,'refs/heads/main','refs/heads/'+branch)
    .trim().split('\n').map(line=>line.split('\t').reverse()));
  const start=remote.get('refs/heads/'+branch)||remote.get('refs/heads/main');
  if(!/^[a-f0-9]{40}$/.test(start||''))throw Error('missing remote base');
  const anchor=local.includes(snapshots)?snapshots:'HEAD';
  if(g('rev-parse','--verify',anchor).trim()!==start&&anchor==='HEAD')
    throw Error('first run requires the latest sync branch or main when no sync branch exists');
  g('merge-base','--is-ancestor',start,anchor);
  const missing=[snapshots,published].filter(key=>!local.includes(key));
  transaction(missing.map(key=>'create '+key+' '+start+'\n').join(''));
}

function run(config){
  const {root,git,gh}=JSON.parse(readFileSync(config,'utf8').replace(/^\uFEFF/,''));
  const home=dirname(config),logfile=join(home,'sync.log');
  const env={...process.env,GIT_INDEX_FILE:join(home,'snapshot.index'),GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',GH_PROMPT_DISABLED:'1',GIT_OPTIONAL_LOCKS:'0'};
  const execute=(cmd,args,input)=>execFileSync(cmd,args,{cwd:root,env,input,encoding:'utf8',timeout:65000,maxBuffer:16000000,windowsHide:true,stdio:['pipe','pipe','pipe']});
  const g=(...args)=>execute(git,['-c','core.safecrlf=false','-c','core.quotepath=false','--literal-pathspecs',...args]);
  const ref=(key)=>g('rev-parse','--verify',key).trim();
  const log=(msg)=>{
    if(existsSync(logfile)&&lstatSync(logfile).size>500000)writeFileSync(logfile,'');
    appendFileSync(logfile,new Date().toISOString()+' '+msg+'\n');
    if(process.argv.includes('--once'))console.log(msg);
  };
  const trackedRoot=realpathSync(root);
  function snapshot(){
    if(realpathSync(g('rev-parse','--show-toplevel').trim())!==trackedRoot||g('remote','get-url','--push','origin').trim()!==url)throw Error('wrong repository');
    g('merge-base','--is-ancestor',release,'HEAD');
    const gitDir=g('rev-parse','--absolute-git-dir').trim();
    if(['index.lock','MERGE_HEAD','rebase-apply','rebase-merge','CHERRY_PICK_HEAD'].some(f=>existsSync(join(gitDir,f))))throw Error('Git operation in progress');
    initializeRefs(g,commands=>execute(git,['update-ref','--stdin'],commands));
    const base=ref(snapshots);
    g('read-tree',base);
    const list=(...args)=>g('ls-files','-z','--exclude-standard',...args).split('\0').filter(Boolean);
    const files=[...new Set([...list('--modified','--deleted').filter(f=>eligible(f,true)),...list('--others').filter(f=>eligible(f,false))])].sort();
    if(!files.length)return;
    if(files.length>100)throw Error('too many files');
    for(const f of files){
      const path=join(root,f),info=lstatSync(path,{throwIfNoEntry:false});
      if(info&&(!info.isFile()||info.size>3000000||realpathSync(path)!==path))throw Error('unsupported path or size');
    }
    execute(git,['-c','core.safecrlf=false','--literal-pathspecs','add','-A','--pathspec-from-file=-','--pathspec-file-nul'],files.join('\0')+'\0');
    const tree=g('write-tree').trim();
    if(tree===ref(base+'^{tree}'))return;
    if(g('diff','--name-only','--diff-filter=D',base,tree).trim().split('\n').length>10)throw Error('bulk removal');
    for(const f of files){
      if(/^120000 |^160000 /m.test(g('ls-files','-s','--',f)))throw Error('link or submodule');
      const diff=g('diff','--no-ext-diff','--no-textconv','-U0',base,tree,'--',f);
      if(/^Binary files /m.test(diff)&&!/\.(?:png|jpe?g|ico|webp|woff2?)$/i.test(f))throw Error('binary');
      if(diff.split('\n').some(line=>line.startsWith('+')&&sensitive(line)))throw Error('possible secret in '+f);
    }
    const label=files.slice(0,3).join(', ')+(files.length>3?' и ещё '+(files.length-3):'');
    const id=g('-c','user.name=marakirewa-dot','-c','user.email=345006089+marakirewa-dot@users.noreply.github.com','commit-tree',tree,'-p',base,'-m','Связка — '+label).trim();
    g('update-ref',snapshots,id,base);
    log('snapshot '+id+' '+label);
  }
  function publish(){
    const id=ref(snapshots),prev=ref(published);
    if(id===prev)return;
    g('merge-base','--is-ancestor',prev,id);
    g('push',url,id+':refs/heads/'+branch);
    const pull=(...args)=>execute(gh,['pr',...args,'--repo',repo]).trim();
    let pr=pull('list','--state','open','--head',branch,'--base','main','--json','url','--jq','.[0].url // empty');
    if(!pr){
      const compare=execute(gh,['api','repos/'+repo+'/compare/main...'+id,'--jq','.ahead_by']).trim();
      if(Number(compare)>0)pr=pull('create','--head',branch,'--base','main','--title','Связка — изменения проекта для проверки','--body','Сохранённые изменения исходного кода. Перед объединением проверьте замечания Codex и результаты тестов.');
    }
    g('update-ref',published,id,prev);
    log('published '+id+' '+pr);
  }
  const once=process.argv.includes('--once');
  let lastError='',dirty=0;
  function tick(){
    if(!once&&dirty&&Date.now()-dirty<60000)return;
    dirty=0;
    for(const step of [snapshot,publish]){
      try{step()}catch(e){
        const reason=step.name+' '+(e.cmd?'command failed ('+e.status+')':e.message);
        if(reason!==lastError)log(reason);
        lastError=reason;
        if(once)process.exitCode=1;
        return;
      }
    }
    if(lastError)log('recovered');
    lastError='';
  }
  log('started');
  if(once){tick();return}
  // Windows can stop the scheduled PowerShell action while leaving Node alive.
  if(process.argv.includes('--watch-parent')){
    const parent=process.ppid;
    setInterval(()=>{
      try{process.kill(parent,0)}
      catch(e){if(e.code==='ESRCH'){log('scheduler stopped');process.exit(0)}}
    },1500).unref();
  }
  let timer;
  watch(root,{recursive:true},(_,path)=>{
    if(!path||!eligible(path.replaceAll('\\','/'),true))return;
    if(!dirty)dirty=Date.now();
    clearTimeout(timer);
    timer=setTimeout(()=>{dirty=0;tick()},15000);
  });
  setInterval(tick,60000);
  tick();
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))run(resolve(process.argv[2]));
