// Observe the application's existing controls. The original submit handlers,
// selection, network timing, focus and explicit consent stay with the client.
function flowMotion(){
  const calm=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Set(),ghosts=new Set();
  const view=page.querySelector('.conversation');
  const log=by('log'),typing=by('typing'),messages=by('messages');
  const preview=node('p','bubble user flow-intent');
  preview.setAttribute('aria-hidden','true');
  preview.hidden=true;
  typing.before(preview);
  const easing='cubic-bezier(.19,.83,.21,1)';
  const enter='cubic-bezier(.22,.74,.18,1)';
  const play=()=>mode!=='classic'&&!calm.matches&&!document.hidden&&typeof Element.prototype.animate==='function';
  const box=el=>el?.getBoundingClientRect();
  const px=n=>n+'px';
  let previous=null,origin=null,ghost=null,intent='',previousReply=null,deskArt=null;
  function animate(el,frames,duration,delay=0,curve=easing,done){
    if(!el||!play()){done?.();return null}
    const animation=el.animate(frames,{duration,easing:curve,delay,fill:'backwards'});
    active.add(animation);
    const clear=()=>{active.delete(animation);done?.()};
    animation.finished.then(clear,clear);
    return animation;
  }
  function stop(){
    for(const animation of active)animation.cancel();
    active.clear();
    for(const el of ghosts)el.remove();
    ghosts.clear();ghost=null;
  }
  function lift(el,y=18,delay=0,time=500,x=0){
    return animate(el,[{opacity:0,transform:'translate3d('+px(x)+','+px(y)+',0)'},{opacity:1,transform:'none'}],time,delay);
  }
  function fixed(layer,bounds){
    layer.setAttribute('aria-hidden','true');layer.inert=true;
    Object.assign(layer.style,{position:'fixed',left:px(bounds.left),top:px(bounds.top),
      width:px(bounds.width),height:px(bounds.height),margin:'0',pointerEvents:'none'});
    return layer;
  }
  function leave(layer,frames,duration){
    if(!layer||!play())return;
    ghosts.add(layer);document.body.append(layer);
    animate(layer,frames,duration,0,'cubic-bezier(.31,0,.33,1)',()=>{
      ghosts.delete(layer);layer.remove();
    });
  }
  // Record only what's actually visible. Clip to the desktop scroll port or
  // the phone screen. Do not copy IDs, editable data or live controls.
  function snapshot(el){
    if(!el||!play())return null;
    const screen=box(interior);
    const top=Math.max(!framed.matches&&box(figure).top<=1?box(figure).height:0,screen.top),bottom=Math.min(innerHeight,screen.bottom);
    if(bottom-top<50||!screen.width)return null;
    const wrapper=fixed(node('div','flow-exit'),{left:screen.left,top,width:screen.width,height:bottom-top});
    const slices=el===thread?[...log.querySelectorAll('.bubble:not([hidden])'),by('match-ready'),by('choices-wrap')]:
                   el===handoff?[...el.querySelectorAll('.handoff>h3,.dk-note,.handoff>.back,.handoff>.dk-link')]:
                   Array.from(el.children);
    for(const piece of slices){
      if(!piece||piece.hidden)continue;
      const rect=box(piece);
      if(!rect.height||rect.bottom<top||rect.top>bottom||rect.height>innerHeight*3)continue;
      const clone=piece.cloneNode(true);
      clone.removeAttribute('id');
      for(const field of clone.querySelectorAll('[id],[name],[for],[aria-live],input,textarea,select,button,img')){
        field.removeAttribute('id');field.removeAttribute('name');
        field.removeAttribute('for');field.removeAttribute('aria-live');
        if(field.matches('textarea,input,select,img'))field.remove();
      }
      Object.assign(clone.style,{position:'absolute',margin:'0',overflow:'hidden',left:px(rect.left-screen.left),
        top:px(rect.top-top),width:px(rect.width),maxWidth:'none',height:px(rect.height),maxHeight:'none'});
      wrapper.append(clone);
    }
    return wrapper;
  }
  function exitTitle(){
    const el=hero.querySelector('.flow-question'),r=box(el);
    if(!r?.width)return null;
    const style=getComputedStyle(el);
    const title=fixed(node('div','flow-exit-title',el.textContent),r);
    for(const key of ['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','textAlign','color','textWrap'])
      title.style[key]=style[key];
    return title;
  }
  function captureStart(value){
    intent=value;
    if(!play()||!root.classList.contains('flow-start'))return;
    origin={time:performance.now(),art:box(figure),input:box(page.querySelector('.input-shell')),heading:exitTitle(),
      value:message.value.trim()===value?value:'',field:box(message),scroll:message.scrollTop};
  }
  by('composer').addEventListener('submit',()=>{
    if(!welcome.hidden)captureStart(message.value.trim());
  },true);
  document.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled||mode==='classic')return;
    if(!welcome.hidden&&button.matches('.starter,.project-main'))captureStart(button.textContent.trim());
    if(button.id==='confirm-new'||button.matches('.project-create,#dk-nav button:last-child')){
      origin={time:performance.now(),art:box(figure)};
    }
    if(!play()||!root.classList.contains('flow-work'))return;
    if(button.closest('#results .result .actions,#handoff>.handoff>.back,#handoff>.handoff>.dk-link')||
       button.matches('#handoff .back,#handoff .handoff>.dk-link')||
       (button.closest('#choices')&&results.childElementCount)){
      const frozen=snapshot(handoff.childElementCount?handoff:showing?results:thread);
      const captured={element:frozen};
      ghost=captured;
      // Selection is synchronous. Other button actions must leave no stale picture.
      requestAnimationFrame(()=>{if(ghost===captured)ghost=null});
    }
  },true);
  function pending(){
    const awaiting=mode!=='classic'&&!page.hidden&&!typing.hidden&&!welcome.hidden&&!by('composer').hidden;
    root.classList.toggle('flow-awaiting',awaiting);
    if(awaiting&&!preview.textContent)preview.textContent=intent||message.value.trim();
    if(!awaiting&&preview.textContent)preview.textContent='';
    if(!awaiting)intent='';
    preview.hidden=!awaiting||!preview.textContent;
    return awaiting;
  }
  function moveArt(before,duration){
    if(!before||!before.width||!before.height)return;
    const r=box(figure);
    if(!r.width||!r.height)return;
    const x=before.left-r.left,y=before.top-r.top;
    const sx=before.width/r.width,sy=before.height/r.height;
    if(Math.abs(x)+Math.abs(y)+Math.abs(r.height-before.height)<3)return;
    return animate(figure,[
      {transformOrigin:'0 0',transform:'translate3d('+px(x)+','+px(y)+',0) scale('+sx+','+sy+')'},
      {transformOrigin:'0 0',transform:'none'}
    ],duration,0,'cubic-bezier(.32,.08,.15,1)');
  }
  function openDesk(before){
    const bounds=box(view),mobile=!framed.matches;
    let clip='inset(22% 3% 12% round 14px)';
    if(before?.heading)leave(before.heading,[
      {opacity:1,transform:'none'},{opacity:0,transform:'translateY(-37px) scale(.965)'}
    ],230);
    if(before?.input?.width){
      const start=before.input;
      const shape=fixed(node('div','flow-flight'),start);
      if(before.value&&before.field.height){
        const copy=node('div','',before.value);
        Object.assign(copy.style,{position:'absolute',top:px(before.field.top-start.top+2),left:px(before.field.left-start.left+1),
          height:px(before.field.height),width:px(before.field.width),fontSize:getComputedStyle(message).fontSize,overflow:'hidden'});
        shape.append(copy);
      }
      const inset=(n,limit)=>px(Math.max(0,Math.min(n,limit)));
      const top=inset(start.top-bounds.top,bounds.height*.65);
      const bottom=inset(bounds.bottom-start.bottom,bounds.height*.28);
      const side=inset((bounds.width-start.width)*.5,bounds.width*.21);
      clip='inset('+top+' '+side+' '+bottom+' '+side+' round 13px)';
      const destination=box(preview.hidden?log:preview);
      const x=destination.left-start.left+(destination.width-start.width)/2;
      const y=Math.min(-15,destination.top-start.top);
      leave(shape,[{opacity:1,transform:'none'},
        {opacity:.67,offset:.49},{opacity:0,transform:'translate('+px(x)+','+px(y)+') scale(.94)'}
      ],365);
      if(shape.firstChild){
        shape.firstChild.scrollTop=before.scroll;
        animate(shape.firstChild,[{opacity:1},{opacity:0}],182,0,'ease-in-out',()=>{shape.firstChild?.remove()});
      }
    }
    animate(view,[{opacity:.13,clipPath:clip},
      {opacity:1,clipPath:'inset(0px 0px 0px 0px round 12px)'}],587,57,'cubic-bezier(.27,.76,.17,1)');
    lift(page.querySelector('.panel-head'),9,195,410);
    lift(by('dk-rail'),12,155,520,mobile?0:-22);
    lift(page.querySelector('.side'),12,205,520,mobile?0:22);
    lift(log,21,212,498);
    lift(by('composer'),14,214,476);
    [...by('steps').children].forEach((el,i)=>lift(el,8,244+i*47,452));
  }
  function startAgain(){
    lift(hero,16,75,535);
    lift(by('composer'),24,121,526);
    lift(by('choices-wrap'),17,174,496);
    lift(by('dk-rail'),14,205,505);
    lift(page.querySelector('.route'),15,224,502);
  }
  function exchange(old,forward,form=false){
    if(!play())return;
    const d=forward?1:-1;
    const mobile=!framed.matches;
    const x=mobile?0:d*(form?52:32);
    const y=mobile?(form?31:0):form?10:4;
    leave(old,[
      {opacity:1,transform:'none'},
      {opacity:0,transform:'translate3d('+px(-.7*x)+','+px(-.73*y)+',0) scale(.981)'}
    ],form?275:218);
    // The client scrolls the target block into view in the next frame.
    // Keep that anchor stable, including while browsing on a phone.
    const panel=mobile?(form?handoff.firstElementChild:target()):interior;
    const delay=old?91:0;
    animate(panel,[
      {opacity:0,transform:'translate3d('+px(x)+','+px(y)+',0) scale(.986)',transformOrigin:'50% 0'},
      {opacity:1,transform:'none',transformOrigin:'50% 0'}
    ],form?570:455,delay,enter);
    if(form){
      const box=handoff.querySelector('.handoff');
      lift(box?.querySelector('h3'),9,delay+62,410);
      lift(box?.querySelector('.dk-note'),11,delay+88,455);
      lift(box?.querySelector('form'),16,delay+122,505);
    }
  }
  function navigate(next){
    if(!play()||!framed.matches||showing===(next!==thread)){visit(next);return}
    const old=snapshot(showing?target():thread);
    stop();visit(next);exchange(old,next!==thread,false);
  }
  function sync(){
    const theme=mode,ready=typeof state!=='undefined'&&!!state;
    const work=root.classList.contains('flow-work');
    const on=by('steps').querySelector('[aria-current=step]');
    const step=work?Math.max(1,[...by('steps').children].indexOf(on)+1):0;
    const sent=work&&step===3&&(page.classList.contains('dk-active')||on?.classList.contains('done'));
    const stage=sent?4:step;
    const desk=!page.hidden&&mode!=='classic';
    const current={stage,desk,theme,ready,waiting:root.classList.contains('flow-awaiting')};
    const before=previous;previous=current;
    if(desk)root.dataset.flowStep=String(stage);
    else delete root.dataset.flowStep;
    const motion=play()&&before?.desk&&desk&&theme===before.theme&&ready&&before.ready;
    const nextReply=messages.lastElementChild;
    const reply=previousReply;previousReply=nextReply?.textContent;
    if(!motion){
      if(active.size)stop();
      origin=null;
      signal?.(stage,false);
      return;
    }
    if(stage===before.stage){
      if(before.waiting&&!current.waiting){
        if(!active.size)lift(messages,9,0,290);
        lift(by('choices-wrap'),10,45,346);
      }else if(!active.size&&nextReply?.classList.contains('assistant')&&reply!==previousReply){
        lift(nextReply,9,0,314);
      }
      return;
    }
    const old=ghost?.element;
    stop();
    const entry=origin&&performance.now()-origin.time<5000?origin:!stage&&deskArt?{art:deskArt}:null;
    const flight=(!before.stage||!stage)?moveArt(entry?.art,755):null;
    signal?.(stage,true,flight&&{animation:flight,from:entry.art});
    if(!before.stage&&stage){
      openDesk(entry);
    }else if(!stage)startAgain();
    else if(stage===4){
      lift(view,18,40,530);lift(by('dk-order'),14,122,465);
    }else if(stage===3)exchange(old,true,true);
    else if(stage===2)exchange(old,before.stage<2);
    else lift(thread,15,20,407);
    if(before.stage&&stage){
      animate(on?.querySelector('.step-no'),[
        {transform:'scale(.75)',boxShadow:'0 0 0 0 #92ddff00'},
        {transform:'scale(1.09)',boxShadow:'0 0 0 6px #92ddff22',offset:.6},
        {transform:'none',boxShadow:'0 0 0 10px #92ddff00'}
      ],470,365);
    }
    if(!before.stage&&stage)deskArt=box(figure);
    if(flight)flight.finished.then(()=>{if(stage)deskArt=box(figure)},()=>{});
    origin=null;
  }
  calm.addEventListener('change',()=>{if(calm.matches)stop()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  return {pending,sync,navigate};
}
