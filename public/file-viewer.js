// All renderers use a single scrolling surface. Never insert document HTML.
const node=(tag,cls='',text='')=>{
  const el=document.createElement(tag);el.className=cls;el.textContent=text;return el;
};
function button(name,icon,click,label=''){
  const b=node('button','reader-btn');b.type='button';b.title=name;
  b.setAttribute('aria-label',name);
  if(icon){const i=node('i','bi bi-'+icon);i.ariaHidden='true';b.append(i)}
  if(label)b.append(node('span','',label));
  b.onclick=click;return b;
}
function note(host,text){
  const msg=node('p','reader-status',text);msg.setAttribute('role','status');
  host.replaceChildren(msg);return msg;
}
function zoom(ui,resize,fit='Сбросить масштаб'){
  let level=1;
  const out=button(fit,'',()=>set(1),'100%');
  const less=button('Уменьшить','dash-lg',()=>set(level-.15));
  const more=button('Увеличить','plus-lg',()=>set(level+.15));
  function set(n){
    level=Math.min(3,Math.max(.55,Math.round(n*100)/100));
    out.textContent=Math.round(100*level)+'%';less.disabled=level<=.55;more.disabled=level>=3;
    resize(level);
  }
  const group=node('div','reader-zoom');group.append(less,out,more);
  ui.tools.append(group);
  return Object.assign(()=>level,{reset:()=>set(1)});
}
function decode(data){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(data)}
  catch{return new TextDecoder('windows-1251').decode(data)}
}
function textViewer(ui,data){
  const text=decode(data);
  const article=node('article','reader-paper');
  const pre=node('pre','reader-text',text);
  if(['xml','json'].includes(ui.ext)||/^\s*(?:@echo|#!|import |function )/i.test(text))pre.classList.add('reader-code');
  article.append(pre);ui.stage.replaceChildren(article);
  const length=node('span','reader-stat',text.length.toLocaleString('ru-RU')+' симв.');
  const copy=button('Копировать весь текст','copy',async()=>{
    try{
      await navigator.clipboard.writeText(text);
      copy.lastChild.textContent='Скопировано';
      setTimeout(()=>copy.lastChild.textContent='Копировать',1800);
    }catch{
      const range=document.createRange();range.selectNodeContents(pre);
      const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
      copy.lastChild.textContent='Текст выделен';
    }
  },'Копировать');
  ui.tools.append(length);
  zoom(ui,n=>{
    const ratio=ui.stage.scrollTop/ui.stage.scrollHeight;
    pre.style.fontSize=18*n+'px';ui.stage.scrollTop=ui.stage.scrollHeight*ratio;
  });
  ui.tools.append(copy);
}
async function imageViewer(ui,bytes){
  const image=node('img','reader-image');image.alt=ui.name;
  const url=await new Promise((ok,no)=>{
    const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;
    reader.readAsDataURL(new Blob([bytes],{type:'image/'+(ui.ext==='jpg'?'jpeg':ui.ext)}));
  });
  image.src=url;await image.decode();
  if(!ui.m.open)return;
  const box=node('div','reader-photo');box.append(image);ui.stage.replaceChildren(box);
  ui.tools.append(node('span','reader-stat',image.naturalWidth+' × '+image.naturalHeight));
  const resize=n=>{
    const scale=Math.min(1,(ui.stage.clientWidth-24)/image.naturalWidth,(ui.stage.clientHeight-24)/image.naturalHeight);
    image.style.width=Math.max(1,Math.round(scale*image.naturalWidth*n))+'px';
  };
  const level=zoom(ui,resize,'По размеру окна');
  const observer=new ResizeObserver(()=>resize(level()));observer.observe(ui.stage);
  ui.onClose(()=>observer.disconnect());resize(1);
}

async function pdfViewer(ui,data){
  const {stage,tools,m}=ui;
  const pdf=await import('/pdf.min.mjs');
  if(!m.open)return;
  pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const job=pdf.getDocument({data:new Uint8Array(data),isEvalSupported:false,useWasm:false,
    enableXfa:false,standardFontDataUrl:'/pdf-fonts/',cMapUrl:'/pdf-cmaps/',cMapPacked:true});
  ui.onClose(()=>job.destroy().catch(()=>{}));
  const doc=await job.promise;
  if(!m.open)return;
  const first=await doc.getPage(1);
  const natural=first.getViewport({scale:1});
  const strip=node('div','reader-pages');
  const pages=[],visible=new Set();
  let current=0,lastWidth=0,frame;
  const nav=node('div','reader-nav');
  const pos=node('input');pos.type='number';pos.min=1;pos.max=doc.numPages;pos.value=1;
  pos.setAttribute('aria-label','Номер страницы');
  const back=button('Предыдущая страница','chevron-up',()=>go(current-1));
  const next=button('Следующая страница','chevron-down',()=>go(current+1));
  nav.append(back,pos,node('span','reader-count','из '+doc.numPages),next);
  tools.append(nav);
  const level=zoom(ui,()=>layout(true),'Вернуть исходный масштаб');
  const fit=button('По ширине','arrows-expand-vertical',()=>{
    wide=!wide||level()!==1;
    fit.setAttribute('aria-pressed',String(wide));level.reset();stage.scrollLeft=0;
  },'По ширине');
  let wide=false,flow=false;
  const textMode=button('Режим чтения текста','body-text',()=>{
    const index=current;
    flow=!flow;strip.classList.toggle('reader-reflow',flow);
    textMode.setAttribute('aria-pressed',String(flow));fit.disabled=flow;
    for(const item of pages)clear(item);
    layout(true);go(index);
  },'Текст');
  tools.append(fit,textMode);
  function go(index){
    const i=Math.max(0,Math.min(pages.length-1,Math.floor(index)||0));
    stage.scrollTop=pages[i].box.offsetTop-12;setCurrent(i);
  }
  pos.onchange=()=>go(+pos.value-1);
  pos.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();pos.blur();go(+pos.value-1)}};
  function setCurrent(index){
    current=index;
    if(document.activeElement!==pos)pos.value=current+1;
    back.disabled=current===0;next.disabled=current===pages.length-1;
  }
  function measure(item){
    if(flow){
      item.box.style.width='';item.box.style.height='';
      item.box.style.fontSize=18*level()+'px';
      if(item.plain)item.box.replaceChildren(item.plain);
      return;
    }
    const v=item.view;
    const scale=Math.min((stage.clientWidth-(stage.clientWidth<600?16:56))/v.width,
      wide?Infinity:Math.max(1.33,Math.min(1.75,1000/v.width)))*level();
    item.scale=Math.max(.02,scale);
    item.box.style.width=(v.width*item.scale)+'px';item.box.style.height=(v.height*item.scale)+'px';
  }
  function clear(item){
    item.token++;item.render?.cancel();item.layer?.cancel();item.render=null;item.layer=null;
    const old=item.box.querySelector('canvas');
    if(old)old.width=old.height=0;
    item.box.replaceChildren();
    item.pdf?.cleanup();
  }
  async function paint(item){
    const token=++item.token;
    const valid=()=>token===item.token&&m.open;
    try{
      if(flow&&item.plain){item.box.replaceChildren(item.plain);return}
      const page=await doc.getPage(item.i+1);
      if(!valid())return;
      item.pdf=page;item.view=page.getViewport({scale:1});measure(item);
      if(flow){
        const content=await page.getTextContent();
        if(!valid())return;
        const text=content.items.map(t=>(t.str||'')+(t.hasEOL?'\n':'')).join('').trim();
        item.plain=node('pre','reader-text',text||'На странице нет текстового слоя. Вернитесь к виду страницы, чтобы посмотреть изображение.');
        item.box.replaceChildren(item.plain);page.cleanup();return;
      }
      const viewport=page.getViewport({scale:item.scale});
      const ratio=Math.min(Math.max(1.5,devicePixelRatio),Math.sqrt(6000000/(viewport.width*viewport.height)),8100/Math.max(viewport.width,viewport.height));
      const canvas=node('canvas');canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);
      const ctx=canvas.getContext('2d',{alpha:false});
      item.render=page.render({canvasContext:ctx,viewport,transform:[ratio,0,0,ratio,0,0],annotationMode:pdf.AnnotationMode.DISABLE});
      await item.render.promise;
      if(!valid())return;
      item.box.replaceChildren(canvas);
      const layer=node('div','reader-textlayer');
      layer.style.setProperty('--total-scale-factor',String(viewport.scale*(viewport.userUnit||1)));
      item.box.append(layer);
      item.layer=new pdf.TextLayer({textContentSource:page.streamTextContent(),container:layer,viewport});
      await item.layer.render();
    }catch{
      if(valid()&&!item.box.querySelector('canvas'))note(item.box,'Не удалось показать страницу '+(item.i+1)+'. Скачайте оригинал для проверки.');
    }
  }
  function layout(force=false){
    if(!m.open||(!force&&lastWidth===stage.clientWidth))return;
    lastWidth=stage.clientWidth;
    const here=pages[current].box,ratio=(stage.scrollTop-here.offsetTop)/Math.max(1,here.offsetHeight);
    for(const item of pages)measure(item);
    stage.scrollTop=here.offsetTop+Math.round(ratio*here.offsetHeight);
    for(const item of visible){clear(item);paint(item)}
  }
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries){
      const item=pages[+e.target.dataset.page-1];
      if(e.isIntersecting){visible.add(item);paint(item)}
      else if(visible.delete(item)&&!flow)clear(item);
    }
  },{root:stage,rootMargin:'320px 0px'});
  for(let i=0;i<doc.numPages;i++){
    const box=node('section','reader-page');
    box.dataset.page=i+1;box.setAttribute('aria-label','Страница '+(i+1));
    const item={i,box,view:natural,token:0};
    pages.push(item);strip.append(box);measure(item);
  }
  stage.replaceChildren(strip);setCurrent(0);lastWidth=stage.clientWidth;
  for(const item of pages)observer.observe(item.box);
  const resizer=new ResizeObserver(()=>layout());resizer.observe(stage);
  stage.onscroll=()=>{
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      if(!m.open||!stage.clientHeight)return;
      const at=stage.scrollTop+Math.min(stage.clientHeight*.35,100);
      let lo=0,hi=pages.length;
      while(lo+1<hi){
        const mid=(lo+hi)>>1;
        if(pages[mid].box.offsetTop<=at)lo=mid;else hi=mid;
      }
      if(stage.scrollTop>0&&stage.scrollTop+stage.clientHeight>=stage.scrollHeight-2)lo=pages.length-1;
      setCurrent(lo);
    });
  };
  ui.onClose(()=>{
    observer.disconnect();resizer.disconnect();cancelAnimationFrame(frame);
    for(const item of visible)clear(item);
  });
}

function workbook(ui,bytes){
  const worker=new Worker('/workbook-worker.js?v=1',{type:'module'});
  const {tools,stage}=ui;
  let index=0,firstRow=0,firstCol=0,font=1,request=0;
  const tabs=node('div','reader-tabs'),controls=node('div','reader-nav');
  const fail=()=>{
    worker.terminate();clearTimeout(timer);
    note(stage,'Таблица не открылась. Проверьте, не защищена ли она паролем, или скачайте оригинал.');
  };
  const timer=setTimeout(fail,25000);
  ui.onClose(()=>{clearTimeout(timer);worker.terminate()});
  worker.onerror=fail;
  const render=()=>{
    worker.postMessage({index,firstRow,firstCol,request:++request});
    for(const [i,b] of [...tabs.children].entries())b.setAttribute('aria-pressed',String(index===i));
  };
  worker.onmessage=({data})=>{
    if(data.error)return fail();
    if(data.sheets){
      clearTimeout(timer);
      tools.append(controls);zoom(ui,n=>{font=n;stage.style.fontSize=14*n+'px'});
      for(const [i,title] of data.sheets.entries()){
        tabs.append(button(title,'',()=>{index=i;firstRow=firstCol=0;render()},title));
      }
      ui.m.append(tabs);
      render();return;
    }
    if(data.request!==request)return;
    const {cols,rows,labels,rowCount,colCount}=data;
    controls.replaceChildren();
    function jump(label,start,size,total,change){
      const count=Math.ceil(total/size);
      if(count===1)return;
      const sel=node('select');sel.setAttribute('aria-label',label);
      for(let i=0;i<count;i++){
        const first=i*size,last=Math.min(total,first+size);
        sel.add(new Option(label+' '+(first+1)+'–'+last,first,false,first===start));
      }
      sel.onchange=()=>{change(+sel.value);render()};
      controls.append(sel);
    }
    jump('Строки',firstRow,rows,rowCount,n=>firstRow=n);
    jump('Столбцы',firstCol,cols,colCount,n=>firstCol=n);
    if(!controls.childElementCount)controls.append(node('span','reader-stat',rowCount+' × '+colCount));
    const table=node('table','reader-grid');table.setAttribute('aria-label',tabs.children[index].textContent);
    const header=table.createTHead().insertRow();
    header.append(node('th'));
    for(const label of labels)header.append(node('th','',label));
    const body=table.createTBody();
    for(const [offset,cells] of data.cells.entries()){
      const tr=body.insertRow();tr.append(node('th','',firstRow+offset+1));
      for(const cell of cells){
        const td=tr.insertCell();
        if(!cell)continue;
        td.textContent=cell.value;
        if(cell.numeric)td.className='reader-number';
        if(cell.formula)td.title='='+cell.formula;
      }
    }
    stage.classList.add('reader-sheet');stage.style.fontSize=14*font+'px';
    stage.replaceChildren(table);stage.scrollTo(0,0);
  };
  worker.postMessage({bytes,ext:ui.ext},[bytes]);
}

export async function openViewer(ui){
  const {m,stage,read,convert,tools}=ui;
  ui.ext=ui.name.split('.').pop().toLowerCase();
  ui.onClose=fn=>m.addEventListener('close',fn,{once:true});
  const office=['docx','doc','odt','rtf','pptx','ppt','odp'].includes(ui.ext);
  async function start(){
    try{
      if(office)note(stage,'Готовим страницы для чтения…');
      const data=await (office?convert():read());
      if(!m.open)return;
      if(office||ui.ext==='pdf')await pdfViewer(ui,data);
      else if(['png','jpg','jpeg','webp'].includes(ui.ext))await imageViewer(ui,data);
      else if(['xls','xlsx','ods','csv','tsv'].includes(ui.ext))workbook(ui,data);
      else textViewer(ui,data);
    }catch(err){
      if(!m.open)return;
      tools.replaceChildren();
      const message=err.status?err.message:err.name==='PasswordException'?'Файл защищён паролем. Откройте скачанный оригинал.':'Не удалось прочитать файл. Попробуйте снова или скачайте оригинал.';
      note(stage,message);
    }
  }
  if(office&&ui.draft){
    const intro=note(stage,'Для просмотра «Связка» создаст временную копию на своём сервере. Документ останется в черновике и не попадёт собеседнику.');
    intro.append(button('Открыть документ','file-earmark-text',start,'Открыть документ'));
  }else await start();
}
