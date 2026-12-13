// Append a self-contained, removable theme to the active Связка client.
// Build only public assets. No credentials, database or production settings here.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('.',import.meta.url));
const [source,output]=process.argv.slice(2);
if(!source||!output) throw Error('node deploy/flow/build.mjs <original-public> <staged-public>');
if(resolve(source)===resolve(output)) throw Error('Use a separate staging directory');
const read=(dir,file)=>readFile(resolve(dir,file),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const marker='/* Связка · Поток */';
const link=await read(here,'link.js');
const menu=await read(here,'menu.js');
const icon='data:image/svg+xml;base64,'+Buffer.from((await read(here,'mark.svg')).replace(/>\s+</g,'><').trim()).toString('base64');
const motion=await read(here,'motion.js');
const controls=await read(here,'controls.css');
const skin=await read(here,'menu.css');
const files={};
for(const section of ['index','deal','sign','ai-market']) {
  const home=section==='index';
  const page=section+'.html';
  const js=(home?'app':section)+'.js';
  const css=(home?'decision':section)+'.css';
  let original=await read(source,js);
  const oldCss=await read(source,css);
  let html=await read(source,page);
  if(original.includes(marker)||oldCss.includes(marker))throw Error('Use an unmodified client as input');
  if(home&&(!html.includes('id="chat-interior"')||!original.includes('DealDesk.client()')))throw Error('Use the client with deals, not the mockups');
  if(home){
    // Keep the original client's language binding for DealDesk, but never pin
    // the chat to a menu choice. Text is detected on the server. Dictation
    // already defaults to lang() when no manual picker is supplied.
    const replaceOnce=(text,pattern,value)=>{
      if(text.match(pattern)?.length!==1)throw Error('Unexpected chat client: '+pattern);
      return text.replace(pattern,()=>value);
    };
    original=replaceOnce(original,/function chatLanguage\(\)\s*\{[\s\S]*?\n\}/g,
      (await read(here,'language.js')).trim());
    original=replaceOnce(original,/function displayChoices\(\) \{/g,
      (await read(here,'replies.js')).trim()+'\nfunction displayChoices() {');
    original=replaceOnce(original,/if\(lang===state\.language\)return state\.choices;/g,
      'if(lang===state.language)return quickReplies(state);');
    original=replaceOnce(original,/map\(option=>\(\{\.\.\.option,label:tr\(option\.id\)/g,
      "map(option=>({...option,label:starterLabel(option.id,lang)");
    original=replaceOnce(original,/function renderSidebar\(\) \{/g,
      (await read(here,'draft.js')).trim()+'\nfunction renderSidebar() {');
    original=replaceOnce(original,/  \$\('brief-next'\)\.hidden=[^\n]*\n  \$\('brief-next'\)\.textContent=[^\n]*/g,
      "  paintDraft(values,progress&&!progress.ready&&progress.next?'Сейчас обсуждаем · '+progress.next.toLowerCase():'');");
    original=replaceOnce(original,/  \$\('brief-fields'\)\.replaceChildren\(\.\.\.values\.map\([\s\S]*?\n  \}\)\);\s*\n/g,'');
    // Both ways of choosing a file must run the same document/audio reader.
    original=replaceOnce(original,/\$\('source-file'\)\.addEventListener\('change', async event => \{\s*const file = event\.target\.files\[0\];\s*if \(!file \|\| busy\) return;\s*event\.target\.value = '';/g,
      (await read(here,'files.js')).trim()+'\nsetupAssistantFiles(async file => {');
    original=replaceOnce(original,/function chooseSpeechLanguage\(start\)\s*\{[\s\S]*?\n\}\s*/g,'');
    original=replaceOnce(original,/,chooseSpeechLanguage,/g,',');
    html=replaceOnce(html,/<dialog id="voice-picker"[^>]*>[\s\S]*?<\/dialog>\s*/g,'');
    html=replaceOnce(html,/<label class="locale-selector">[\s\S]*?<\/label>/g,
      '<span class="locale-selector" hidden><select id="language" hidden autocomplete="off"><option value="auto" selected>Auto</option></select></span>');
    html=replaceOnce(html,/<html lang="ru">/g,'<html lang="ru" data-start>');
  }
  const scope=home?'flow':'pages';
  const behavior=(home?motion+'\n'+await read(here,'dialogs.js')+'\n':'')+await read(here,scope+'.js');
  const style=await read(here,scope+'.css')+(home?'\n'+await read(here,'desk.css')+'\n'+await read(here,'start.css'):'')+'\n'+controls;
  files[js]=original+'\n'+marker+'\n;(()=>{\n'+link+'\n'+menu+'\n'+behavior+'\n})();\n';
  files[css]=oldCss+'\n'+marker+'\n'+skin+'\n'+style+'\n';
  const version='flow-'+sha(files[js]+files[css]).slice(0,10);
  for(const name of [js,css]){
    const re=new RegExp('"/'+name.replace('.', '\\.')+'\\?v=[^"]+"','g');
    if(html.match(re)?.length!==1)throw Error('Unexpected public link to '+name);
    html=html.replace(re,'"/'+name+'?v='+version+'"');
  }
  if(!home){
    if(!html.includes('bootstrap-icons.min.css'))html=html.replace('</head>','  <link rel="stylesheet" href="/icons/bootstrap-icons.min.css">\n</head>');
    html=html.replace('<body>','<body data-section="'+section+'">');
  }
  const favicon=/<link rel="icon"[^>]+>/;
  if(!favicon.test(html))throw Error('Missing tab icon on '+page);
  html=html.replace(favicon,'<link rel="icon" type="image/svg+xml" sizes="any" href="'+icon+'">')
    .replace('class="logo-art" src="/svyazka.svg"', 'class="logo-art" src="'+icon+'" data-classic-src="/svyazka.svg"');
  files[page]=html;
  console.log(section,version);
}
await mkdir(output,{recursive:true});
for(const [name,content] of Object.entries(files)) {
  await writeFile(resolve(output,name),content);
  console.log(name,sha(content).slice(0,12));
}
