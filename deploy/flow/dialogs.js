// Only user dismissals are delayed. Signatures, login, and transitions to a
// different form keep using the native, synchronous close() path.
function setupDismissals(){
  const selector='dialog:is(#account-dialog,#notifications,.dk-agreement)';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const closing=new WeakMap();
  function dismiss(dialog){
    if(!dialog.open||closing.has(dialog))return;
    if(reduced.matches||!dialog.animate){dialog.close();return}
    const style=getComputedStyle(dialog);
    const transform=dialog.id==='account-dialog'?'translateX(26px)':'translateY(12px) scale(.983)';
    const exit=dialog.animate([
      {opacity:style.opacity,transform:style.transform},
      {opacity:0,transform}
    ],{duration:175,easing:'cubic-bezier(.4,0,.8,.5)',fill:'forwards'});
    closing.set(dialog,exit);
    dialog.setAttribute('data-closing','');
    const finish=()=>{
      if(closing.get(dialog)!==exit)return;
      closing.delete(dialog);
      dialog.removeAttribute('data-closing');
      exit.cancel();
      if(dialog.open)dialog.close();
    };
    exit.finished.then(finish,finish);
  }
  // The account form has its own cancel guard while a request is pending.
  // Register after it, so Escape and backdrop clicks respect that guard.
  function cancel(event){
    if(event.defaultPrevented)return;
    event.preventDefault();
    dismiss(event.target);
  }
  for(const id of ['account-dialog','notifications'])by(id).addEventListener('cancel',cancel);
  document.addEventListener('cancel',event=>{
    if(event.target.matches?.('dialog.dk-agreement'))cancel(event);
  },true);
  const outside=(dialog,event)=>{
    const r=dialog.getBoundingClientRect();
    return event.clientX<r.left||event.clientX>=r.right||event.clientY<r.top||event.clientY>=r.bottom;
  };
  let pressedInside=null;
  document.addEventListener('pointerdown',event=>{
    const dialog=event.target.closest(selector);
    pressedInside=dialog&&!outside(dialog,event)?dialog:null;
  },true);
  document.addEventListener('click',event=>{
    const dialog=event.target.closest(selector);
    if(!dialog?.open)return;
    const backdrop=event.target===dialog&&outside(dialog,event);
    const closeButton=event.target.closest('.close-dialog,.dk-agreement>.dk-between>.dk-link');
    if(!backdrop&&!closeButton&&!closing.has(dialog))return;
    event.preventDefault();
    event.stopPropagation();
    // Releasing a selection outside the document is not a backdrop click.
    if(backdrop&&pressedInside===dialog)return;
    dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
  },true);
}
setupDismissals();
