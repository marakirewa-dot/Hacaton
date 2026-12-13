const root=document.documentElement;
const by=id=>document.getElementById(id);
const storageKey='svyazka.flow.layout';
const options=[
  ['1','Поток','Задача в центре экрана'],
  ['2','Рабочий стол','Заказы, чат и задание рядом'],
  ['3','Сначала примеры','Начните с готовой ситуации'],
  ['4','Разговор','Текст или голос на первом плане'],
  ['5','Крупный текст','Больше шрифт и кнопки'],
  ['classic','Прежний дизайн','Светлое оформление сайта']
];
const valid=id=>options.some(([key])=>key===id);
const currentQuery=()=>new URL(location.href).searchParams.get('flow');
function initial(){
  const url=currentQuery();
  if(valid(url)) return url;
  try {const saved=localStorage.getItem(storageKey);if(valid(saved)) return saved;} catch {}
  return '1';
}
function node(tag,cls,text=''){
  const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
}
function button(cls,text){
  const n=node('button',cls,text);n.type='button';return n;
}
function symbol(name){
  const i=node('i','bi bi-'+name);i.setAttribute('aria-hidden','true');return i;
}
const open=button('flow-open');
open.id='flow-open';
open.title='Сменить дизайн';
const openLabel=node('span','','Дизайн');
open.append(symbol('sliders2'),openLabel);
open.setAttribute('aria-haspopup','dialog');
open.setAttribute('aria-controls','flow-menu');
const controls=document.querySelector('.profile-tools,header .bar,main>header');
if(!controls)return;
controls.append(open);
const menu=node('dialog','flow-menu');
menu.id='flow-menu';
menu.lang='ru';
const menuTitle=node('h2','','Дизайн сайта');
menuTitle.id='flow-menu-title';
menu.setAttribute('aria-labelledby',menuTitle.id);
const close=button('flow-close');
close.setAttribute('aria-label','Закрыть выбор дизайна');
close.append(symbol('x-lg'));
const top=node('div','flow-menu-top');top.append(menuTitle,close);menu.append(top);
const picks=options.map(([id,title,sub],i)=>{
  const item=button('flow-pick');
  item.dataset.choice=id;
  const thumb=node('span','flow-thumb');
  thumb.setAttribute('aria-hidden','true');
  thumb.append(symbol(['water','layout-three-columns','grid','mic','type','sun'][i]));
  const name=node('span','flow-name');name.append(node('b','',title),node('small','',sub));
  item.append(thumb,name,symbol('check2'));
  item.addEventListener('click',()=>{menu.close();choose(id,true)});
  menu.append(item);return item;
});
document.body.append(menu);
open.addEventListener('click',()=>{
  if(menu.open)return;
  menu.showModal();
  picks.find(item=>item.getAttribute('aria-pressed')==='true')?.focus({preventScroll:true});
});
close.addEventListener('click',()=>menu.close());
menu.addEventListener('click',event=>{
  const r=menu.getBoundingClientRect();
  if(event.target===menu && (event.clientX<r.left || event.clientY<r.top || event.clientX>r.right || event.clientY>r.bottom)) menu.close();
});

const theme=document.querySelector('meta[name=theme-color]');
const oldTheme=theme?.content;
let mode,started=false,signal;
function choose(next,remember=false){
  if(!valid(next))return;
  mode=next;
  if(mode==='classic')delete root.dataset.flow;
  else root.dataset.flow=mode;
  const brand=document.querySelector('img.logo-art[data-classic-src]');
  const tabIcon=document.querySelector('link[rel=icon]');
  if(brand&&tabIcon){
    const src=mode==='classic'?brand.dataset.classicSrc:tabIcon.href;
    if(brand.getAttribute('src')!==src)brand.src=src;
  }
  if(theme)theme.content=mode==='classic'?oldTheme:'#080b10';
  for(const item of picks)item.setAttribute('aria-pressed',String(item.dataset.choice===mode));
  open.setAttribute('aria-label','Дизайн сайта · '+options.find(([id])=>id===mode)[1]);
  refresh();
  if(remember){
    try{localStorage.setItem(storageKey,mode)}catch{}
    if(currentQuery()!==null){
      const url=new URL(location.href);url.searchParams.set('flow',mode);
      history.replaceState(history.state,'',url);
    }
  }
  if(wave&&mode!=='classic'&&!started){
    started=true;
    if(window.ResizeObserver&&window.IntersectionObserver){
      signal=drawLink(wave);
      signal?.(Number(root.dataset.flowStep||0),false);
    }
  }
}
