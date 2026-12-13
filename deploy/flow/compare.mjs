// Standalone, offline comparison of real screens. No network until a site link is clicked.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=resolve(process.argv[2]||'output/flow');
const modes=[
  ['1','Поток','Задача в центре экрана, голосовой ввод и шесть примеров.'],
  ['2','Рабочий стол','История заказов, переписка и задание видны рядом на большом экране.'],
  ['3','Сначала примеры','Можно сразу выбрать одну из шести знакомых ситуаций.'],
  ['4','Разговор','На большом экране вопрос слева, поле для текста и голосовой ввод справа.'],
  ['5','Крупный текст','Увеличены текст, кнопки и расстояния между действиями.'],
  ['classic','Прежний дизайн','Светлая версия для сравнения с новым оформлением.']
];
for(const screen of modes)for(const width of [1440,390]){
  const shot=await readFile(resolve(root,'screens',screen[0]+'-'+width+'.webp'));
  screen.push('data:image/webp;base64,'+shot.toString('base64'));
}
const html=`<!doctype html>
<html lang="ru"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Связка · Сравнение вариантов «Потока»</title>
<style>
*{box-sizing:border-box}
body{margin:0 auto;background:#0a0e14;color:#f5f8ff;font:16px/1.45 'Segoe UI',Arial,sans-serif;max-width:2100px;padding:clamp(14px,3vw,54px);color-scheme:dark}
h1,h2,p{margin:0}h1{font-size:clamp(26px,3vw,49px);font-weight:550;letter-spacing:-.04em;line-height:1.13}
header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:22px;border-bottom:1px solid #303946;padding-bottom:24px;margin-bottom:22px}
header p{margin-top:9px;color:#b5c4d6;max-width:62em}
button,a,select{cursor:pointer;min-height:44px;font:inherit;line-height:1.25;color:inherit;display:inline-flex;align-items:center;border:1px solid #465666;background:#111923;border-radius:10px;padding:9px 16px}
button[aria-pressed=true],a{background:#e5f4ff;color:#0a1725;border-color:transparent;text-decoration:none}
button:focus-visible,a:focus-visible,select:focus-visible{outline:2px solid #a6ddff;outline-offset:3px}
a:hover,button:hover{box-shadow:0 0 0 2px #84b3db}
nav{display:flex;gap:8px;flex-wrap:wrap}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:26px}
section>div{display:flex;align-items:center;flex-wrap:wrap;gap:10px;justify-content:space-between}
select{font-size:18px;font-weight:550;max-width:100%}
section p{color:#bdcada;margin:12px 0 16px;min-height:3em}
img{display:block;width:100%;height:auto;margin:auto;border-radius:12px;border:1px solid #303946}
.mobile img{width:min(390px,100%)}.mobile main{max-width:1100px;margin:auto}
@media(max-width:850px){main{grid-template-columns:minmax(0,1fr);gap:30px}section p{min-height:0}select{font-size:16px}button,a,select{padding:9px 11px}}
</style></head>
<body><header><div><h1>Связка · Пять вариантов «Потока»</h1>
<p>Снимки сайта от 13 декабря 2026 года. Выберите два варианта для сравнения.</p></div>
<nav aria-label="Размер экрана"><button aria-pressed="true">Компьютер</button><button aria-pressed="false">Телефон</button></nav>
</header><main></main>
<script>
const modes=${JSON.stringify(modes)};
const host=document.querySelector('main');
const tabs=[...document.querySelectorAll('nav button')];
let screenIndex=0;
const repaint=[0,5].map((first,i)=>{
  const panel=document.createElement('section');
  panel.innerHTML='<div><select></select><a target="_blank" rel="noopener">На сайт ↗</a></div><p aria-live="polite"></p><img>';
  const list=panel.querySelector('select');
  list.setAttribute('aria-label','Вариант '+(i+1));
  modes.forEach(([key,name],j)=>list.add(new Option(key==='classic'?name:key+' · '+name,j)));
  list.selectedIndex=first;
  host.append(panel);
  function paint(){
    const m=modes[list.selectedIndex];
    panel.querySelector('a').href='https://rtyujbvb.ru/?flow='+m[0];
    panel.querySelector('p').textContent=m[2];
    const shot=panel.querySelector('img');
    shot.src=m[3+screenIndex];shot.alt=m[1]+' · '+tabs[screenIndex].textContent;
  }
  list.onchange=paint;paint();return paint;
});
tabs.forEach((b,i)=>b.onclick=()=>{
  screenIndex=i;document.body.classList.toggle('mobile',i===1);
  tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===b)));repaint.forEach(p=>p());
});
</script></body></html>`;
await writeFile(resolve(root,'compare.html'),html);
