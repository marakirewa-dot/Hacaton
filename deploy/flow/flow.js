// This block has no network calls. The original form, the order list, the
// manager channel and their listeners stay mounted even while switching layouts.
const page=by('chat-page');
const interior=by('chat-interior');
if(!page||!interior||!by('welcome')||!by('send')) return;
const copy={
  ru:['Найти исполнителя','Отправить','Сказать голосом','Остановить','Дизайн'],
  en:['Find a provider','Send','Dictate','Stop','Design'],
  de:['Anbieter finden','Senden','Diktieren','Stopp','Design'],
  es:['Buscar proveedor','Enviar','Dictar','Detener','Diseño'],
  fr:['Trouver un prestataire','Envoyer','Dicter','Arrêter','Design']
};
const introductions={
  ru:'Опишите задачу. Помощник подберёт исполнителя для вашего бизнеса.',
  en:'Describe your task. The assistant will help you find a provider for your business.',
  de:'Beschreiben Sie Ihre Aufgabe. Der Assistent findet einen passenden Anbieter für Ihr Unternehmen.',
  fr:'Décrivez votre besoin. L’assistant trouvera un prestataire pour votre entreprise.',
  es:'Describa su tarea. El asistente le ayudará a encontrar un proveedor para su empresa.'
};
const toolbar={
  ru:['Перейти к содержанию','Уведомления','Личный кабинет','Сменить дизайн','Дизайн сайта','Закрыть выбор дизайна'],
  en:['Skip to content','Notifications','My account','Change design','Site design','Close design menu'],
  de:['Zum Inhalt','Benachrichtigungen','Mein Konto','Design ändern','Website-Design','Designmenü schließen'],
  fr:['Aller au contenu','Notifications','Mon compte','Changer de thème','Thème du site','Fermer le menu des thèmes'],
  es:['Ir al contenido','Notificaciones','Mi cuenta','Cambiar diseño','Diseño del sitio','Cerrar el menú de diseño']
};
const themes={
  ru:options.map(([,title,description])=>[title,description]),
  en:[['Flow','Start with your task'],['Desktop','Orders, chat and brief side by side'],['Examples first','Choose a similar situation'],
    ['Conversation','Focus on typing or dictation'],['Large text','Larger text and buttons'],['Classic','Light theme']],
  de:[['Fokus','Ihre Aufgabe im Mittelpunkt'],['Schreibtisch','Aufträge, Chat und Aufgabenbeschreibung nebeneinander'],['Beispiele zuerst','Mit einer ähnlichen Situation beginnen'],
    ['Gespräch','Schreiben oder diktieren'],['Großschrift','Größere Schrift und Schaltflächen'],['Klassisch','Helles Design']],
  fr:[['Essentiel','Votre tâche au centre'],['Bureau','Commandes, chat et cahier des charges côte à côte'],['Exemples d’abord','Choisissez une situation similaire'],
    ['Conversation','Écrivez ou dictez votre demande'],['Grand texte','Texte et boutons agrandis'],['Classique','Thème clair']],
  es:[['Enfoque','Su tarea en el centro'],['Escritorio','Pedidos, chat y requisitos en paralelo'],['Ejemplos primero','Elija una situación similar'],
    ['Conversación','Escriba o dicte su solicitud'],['Texto grande','Texto y botones más grandes'],['Clásico','Tema claro']]
};
// The directory and the account dialogs use their own Russian copy. Keep the
// document language in sync with the current page for assistive technology.
for(const id of ['notifications','account-dialog','brief-reader'])by(id)?.setAttribute('lang','ru');
let toolbarLanguage;
function localizeToolbar(lang){
  root.lang=page.hidden?'ru':lang;
  if(state?.site)document.title=by('page-title').textContent+' · '+state.site.brandTitle;
  const [skip,notice,account,change,title,dismiss]=toolbar[lang];
  const i=options.findIndex(([id])=>id===mode);
  open.setAttribute('aria-label',title+' · '+themes[lang][i][0]);
  if(toolbarLanguage===lang)return;
  toolbarLanguage=lang;
  controls.lang=menu.lang=lang;
  document.querySelector('.skip').textContent=skip;
  for(const [el,label] of [[by('notice-open'),notice],[by('account-trigger'),account]]){
    el.title=label;el.setAttribute('aria-label',label);
  }
  open.title=change;
  openLabel.textContent=copy[lang][4];
  menuTitle.textContent=title;
  close.setAttribute('aria-label',dismiss);
  picks.forEach((item,index)=>{
    const [name,description]=themes[lang][index];
    item.querySelector('b').textContent=name;
    item.querySelector('small').textContent=description;
  });
}
const figure=node('div','flow-wave');
figure.setAttribute('aria-hidden','true');
const wave=node('canvas','flow-weave');
const from=node('span','link-from');
const to=node('span','link-to');
figure.append(wave,from,to);
const hero=document.querySelector('.hero');
hero.before(figure);
const welcome=by('welcome');
const question=node('h1','flow-question');
question.id='flow-question';
welcome.append(question);
const lead=node('p','flow-lead');
by('hero-text').after(lead);
const sendText=node('span','flow-label'), micText=node('span','flow-label'), stopText=node('span','flow-label flow-stop');
by('send').prepend(sendText);
by('dictate').append(micText,stopText);
by('choices-wrap').setAttribute('role','group');
by('choices-wrap').setAttribute('aria-labelledby','choices-label');
// The same chat, review and results elements now share one scroll port. The
// underlying client can keep using scrollIntoView for a result or an error.
const results=by('results'),handoff=by('handoff');
const thread=node('div','flow-thread');
thread.id='flow-thread';
while(interior.firstElementChild&&interior.firstElementChild!==results)
  thread.append(interior.firstElementChild);
interior.prepend(thread);
const range=node('div','flow-range');
range.setAttribute('role','group');
const toChat=button('flow-segment'),toResult=button('flow-segment');
const chatName=node('span',''),resultName=node('span','');
toChat.append(symbol('chat-left-text'),chatName);
toResult.append(symbol('collection'),resultName);
toChat.setAttribute('aria-controls',thread.id);
range.append(toChat,toResult);
page.querySelector('.locale-selector').before(range);
const phrases={
  ru:['Заказчик','Исполнитель','Чат','Подбор','Заявка','Перейти к разделу'],
  en:['Client','Provider','Chat','Matches','Request','Go to section'],
  de:['Auftraggeber','Anbieter','Chat','Auswahl','Anfrage','Zum Abschnitt'],
  es:['Cliente','Proveedor','Chat','Resultados','Solicitud','Ir a la sección'],
  fr:['Client','Prestataire','Chat','Sélection','Demande','Voir la section']
};
const target=()=>handoff.childElementCount?handoff:results;
const framed=matchMedia('(min-width:861px) and (min-height:500px)');
let showing=false,lastPanel;
function syncRange(){
  if(!root.classList.contains('flow-work')||!framed.matches||range.hidden)return;
  const away=interior.scrollTop>Math.max(1,thread.offsetHeight*.47);
  if(showing===away&&toChat.hasAttribute('aria-pressed'))return;
  showing=away;
  toChat.setAttribute('aria-pressed',String(!away));
  toResult.setAttribute('aria-pressed',String(away));
}
function visit(panel){
  if(panel!==thread&&!panel.childElementCount)return;
  const top=panel.getBoundingClientRect().top-interior.getBoundingClientRect().top+interior.scrollTop;
  interior.scrollTop=Math.max(0,top);
  syncRange();
}
toChat.addEventListener('click',()=>movement.navigate(thread));
toResult.addEventListener('click',()=>movement.navigate(target()));
interior.addEventListener('scroll',syncRange,{passive:true});
// Keep the full explanation beside the estimates. The classic design uses
// the original expanded markup, including the original heading and paragraphs.
function showAnalysis(){
  const section=results.querySelector('.task-analysis');
  if(!section)return;
  const details=section.querySelector('.flow-analysis');
  if(mode==='classic'){
    if(details){
      const summary=details.querySelector('summary');
      summary.replaceWith(summary.querySelector('h4'));
      section.replaceChildren(...details.childNodes);
    }
    return;
  }
  if(details)return;
  const title=section.querySelector('h4');
  if(!title)return;
  const fold=node('details','flow-analysis'),summary=node('summary','');
  summary.append(title,symbol('chevron-down'));
  fold.append(summary,...section.childNodes);
  section.append(fold);
}
function showSections(){
  showAnalysis();
  const labels=phrases[page.lang]||phrases.ru;
  const panel=target();
  range.hidden=!panel.childElementCount;
  if(range.hidden){lastPanel=null;return}
  toResult.setAttribute('aria-controls',panel.id);
  range.setAttribute('aria-label',labels[5]);
  chatName.textContent=labels[2];resultName.textContent=labels[panel===results?3:4];
  // A review opened from a result must be readable from its first line, even
  // if the previous company card was near the end of a long recommendation list.
  if(lastPanel!==panel&&framed.matches&&root.classList.contains('flow-work')&&
      (panel===handoff||lastPanel===handoff))visit(panel);
  lastPanel=panel;
  syncRange();
}
const lists=new MutationObserver(showSections);
lists.observe(results,{childList:true});
lists.observe(handoff,{childList:true});
framed.addEventListener('change',()=>{if(framed.matches&&showing)visit(target());else syncRange()});
// Size the chat from its actual location on phones. A long result or a
// document stays in the normal scroll flow, directly after the composer.
const message=by('message');
let priorHint;
function narrowHint(){
  const short=mode!=='classic'&&root.classList.contains('flow-work')&&innerWidth<=650&&innerHeight<=745&&page.lang==='ru';
  if(message.placeholder!=='Ваш ответ…')priorHint=message.placeholder;
  if(short&&typeof tr==='function'&&[tr('type'),tr('follow')].includes(message.placeholder))message.placeholder='Ваш ответ…';
  else if(!short&&priorHint&&message.placeholder==='Ваш ответ…')message.placeholder=priorHint;
}
new MutationObserver(narrowHint).observe(message,{attributes:true,attributeFilter:['placeholder']});
function sizeMobileThread(){
  narrowHint();
  if(framed.matches||!root.classList.contains('flow-work')||innerWidth>860||innerHeight<560){
    thread.style.removeProperty('--chat-offset');return;
  }
  const top=Math.max(0,Math.ceil(thread.getBoundingClientRect().top+scrollY));
  const value=top+'px';
  if(thread.style.getPropertyValue('--chat-offset')!==value)thread.style.setProperty('--chat-offset',value);
}
if(window.ResizeObserver){
  // Re-measuring the chat changes its own height. Coalesce layout writes
  // outside the observer notification pass, especially on mobile WebKit.
  let resizeFrame=0;
  const mobileSize=new ResizeObserver(()=>{
    if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{
      resizeFrame=0;sizeMobileThread();
    });
  });
  for(const block of [document.querySelector('.topbar'),figure,hero,page.querySelector('.route'),page.querySelector('.panel-head'),interior])
    if(block)mobileSize.observe(block);
}
window.addEventListener('resize',sizeMobileThread,{passive:true});
const movement=flowMotion();
function refresh(){
  const waiting=movement.pending();
  const landing=!waiting&&!page.hidden&&!page.classList.contains('dk-active')&&!by('composer').hidden&&!welcome.hidden;
  // Also cover the classic theme. Keep individual links (including signing)
  // under the application's own availability rules.
  root.toggleAttribute('data-start',landing);
  const lang=copy[page.lang]?page.lang:'ru';
  localizeToolbar(lang);
  const words=copy[lang];
  const active=mode!=='classic';
  const names=phrases[lang]||phrases.ru;
  from.textContent=names[0];to.textContent=names[1];
  const original=by('welcome').querySelector('h3').textContent;
  const predefined=lang==='ru'&&original==='Что хочется упростить в работе?';
  const labels=['','Что хотите упростить?','С чего начнём?','Что у вас происходит?','Расскажите о задаче','С чем вам помочь?'];
  const head=active&&landing&&mode!=='2';
  // Reuse the existing welcome region. Restore it to the conversation when it
  // is needed there, including before showing the light client.
  if(head&&welcome.parentNode!==hero)hero.prepend(welcome);
  else if(!head&&welcome.parentNode===hero)by('log').prepend(welcome);
  hero.setAttribute('aria-labelledby',head?question.id:'page-title');
  question.textContent=predefined?labels[mode]||original:original;
  question.lang=lang;
  const custom=typeof state!=='undefined'&&state?.site?.brandSub&&typeof heroDefaults!=='undefined'&&state.site.brandSub!==heroDefaults.brandSub;
  const defaultLead=state?.site?.brandMeta===heroDefaults.brandMeta;
  const prompts={
    3:'Выберите похожую ситуацию или напишите о своей задаче. Помощник подберёт исполнителя.',
    4:'Напишите или продиктуйте, с чем нужна помощь. Помощник уточнит детали и найдёт исполнителя.',
    5:'Напишите или скажите, что нужно сделать. Я помогу найти исполнителя.'
  };
  lead.textContent=state?.localRehearsal&&landing
    ? state.cloudReady ? 'Yandex AI Studio · Сообщения обрабатываются в облаке. Письма и оплата отключены.'
    : 'Локальное демо без писем и оплаты. Выберите «Теряем заявки» и следуйте золотой рамке.'
    : (lang==='ru'&&prompts[mode])||introductions[lang];
  root.classList.toggle('flow-plain',landing&&defaultLead);
  root.classList.toggle('flow-custom',Boolean(active&&head&&custom));
  root.classList.toggle('flow-meta',Boolean(active&&!landing&&!page.hidden&&(custom||
    (typeof state!=='undefined'&&state?.site?.brandMeta&&state.site.brandMeta!==heroDefaults.brandMeta))));
  root.classList.toggle('flow-start',active&&landing);
  root.classList.toggle('flow-catalog',active&&page.hidden);
  root.classList.toggle('flow-work',active&&!page.hidden&&!landing);
  showSections();
  root.classList.toggle('flow-compact',active&&landing&&['1','4','5'].includes(mode));
  sendText.textContent=words[landing?0:1];
  micText.textContent=words[2];stopText.textContent=words[3];
  // The actual form and dispatch semantics are controlled by app.js.
  const label=active?sendText.textContent:(typeof tr==='function'&&tr('send')!=='send'?tr('send'):'Отправить сообщение');
  by('send').title=label;by('send').setAttribute('aria-label',label);
  sizeMobileThread();
  movement.sync();
}
const observer=new MutationObserver(refresh);
observer.observe(interior,{attributes:true,attributeFilter:['class']});
observer.observe(page,{attributes:true,attributeFilter:['class','hidden','lang']});
observer.observe(by('steps'),{subtree:true,attributes:true,attributeFilter:['aria-current','class']});
for(const id of ['composer','welcome','typing'])observer.observe(by(id),{attributes:true,attributeFilter:['hidden']});
observer.observe(by('choices'),{childList:true});
observer.observe(welcome.querySelector('h3'),{childList:true});
// The rail is created by DealDesk after boot. An empty order is just a
// placeholder. Retain the trash link after archiving the last real order,
// without leaking the previous account's layout through logout.
const railWatch=new MutationObserver(()=>{
  const rail=by('dk-rail');
  if(!rail)return;
  railWatch.disconnect();
  // An empty active list can also mean every order was archived. Leave a
  // way back through account history after a reload. Reuse the current
  // account's trash action instead of loading or storing any archive data.
  const trash=button('text-link flow-trash');
  trash.append(symbol('trash3'),' Корзина заказов');
  by('history-more').after(trash);
  let owner,hadOrders=false,openingTrash=false;
  trash.addEventListener('click',()=>{
    const action=rail.querySelector('.project-foot button');
    if(!action)return;
    by('account-dialog').close();
    openingTrash=true;
    action.click();
  });
  const updateHistory=()=>{
    const account=state?.account?.email;
    if(owner!==account){owner=account;hadOrders=openingTrash=false}
    const listed=Boolean(rail.querySelector('.project-item'));
    const inTrash=Boolean(rail.querySelector('.project-foot .bi-arrow-left'));
    const empty=Boolean(rail.querySelector('.project-empty'))&&!listed;
    trash.hidden=!empty;
    if(listed)hadOrders=true;
    page.classList.toggle('flow-history',listed||inTrash);
    page.classList.toggle('flow-archive',hadOrders&&empty);
    if(openingTrash&&inTrash)rail.querySelector('.project-main,.project-foot button')?.focus();
    openingTrash=false;
  };
  new MutationObserver(updateHistory).observe(rail,{childList:true});
  updateHistory();
});
railWatch.observe(page,{childList:true});
choose(initial());
