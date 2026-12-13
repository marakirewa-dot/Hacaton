// Reconcile the brief by heading. A server refresh with the same facts
// leaves the existing rows, reading position and text selection intact.
const paintDraft=(()=>{
  const list=$('brief-fields'),next=$('brief-next');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Map();
  let chat,scrollFrame;
  // Follow the growing content only within the independently scrolling pane.
  // Stop immediately if the reader takes over or the order changes.
  function followEnd(){
    let position=list.scrollTop;
    function tick(){
      if(reduced.matches||Math.abs(list.scrollTop-position)>2)return;
      list.scrollTop=list.scrollHeight;
      position=list.scrollTop;
      if(active.size)scrollFrame=requestAnimationFrame(tick);
    }
    scrollFrame=requestAnimationFrame(tick);
  }
  const stop=element=>active.get(element)?.cancel();
  reduced.addEventListener('change',()=>{
    if(reduced.matches)for(const animation of active.values())animation.cancel();
  });
  return (values,topic)=>{
    const same=chat===state.chatId;
    // The initial panel already has an entrance animation.
    const motion=same&&list.childElementCount&&!reduced.matches&&list.animate&&!document.hidden&&list.getClientRects().length;
    if(!same){
      cancelAnimationFrame(scrollFrame);
      for(const animation of active.values())animation.cancel();
      list.replaceChildren();
      list.scrollTop=0;
      chat=state.chatId;
    }
    const old=new Set(list.children);
    const rows=values.map(([label,value])=>{
      const row=[...old].find(node=>node.firstElementChild.textContent===label);
      old.delete(row);
      return {row:row||el('div'),label,value,fresh:!row,changed:!row||row.lastElementChild.textContent!==value};
    });
    const changes=rows.filter(item=>item.changed);
    const follow=motion&&changes.some(item=>item.fresh)&&list.scrollHeight-list.scrollTop-list.clientHeight<=3&&
      getComputedStyle(list).overflowY==='auto';
    if(next.textContent!==topic||next.hidden!==!topic)changes.push({row:next,fresh:next.hidden});
    for(const item of changes){
      item.height=motion&&!item.fresh?item.row.offsetHeight:0;
      stop(item.row);
    }
    if(next.textContent!==topic)next.textContent=topic;
    next.hidden=!topic;
    for(const row of old){stop(row);row.remove()}
    rows.forEach(({row,label,value,fresh,changed},index)=>{
      if(fresh)row.append(el('dt','',label),el('dd','',value));
      else if(changed)row.lastElementChild.textContent=value;
      if(row!==list.children[index])list.insertBefore(row,list.children[index]||null);
    });
    if(!motion)return;
    for(const item of changes)item.to=item.row.offsetHeight;
    if(follow&&list.scrollHeight>list.clientHeight){
      cancelAnimationFrame(scrollFrame);
      followEnd();
    }
    let order=0;
    for(const {row,height,to,fresh} of changes){
      if(!to)continue;
      const from={height:height+'px',opacity:fresh?0:.45,overflow:'hidden'};
      if(fresh)Object.assign(from,{marginTop:'0px',paddingTop:'0px',transform:'translateY(5px)'});
      const animation=row.animate([from,{height:to+'px',opacity:1,overflow:'hidden',transform:'none'}],
        {duration:fresh?340:265,delay:fresh?Math.min(order++*38,95):0,easing:'cubic-bezier(.2,.72,.24,1)',fill:'backwards'});
      active.set(row,animation);
      const cleanup=()=>{if(active.get(row)===animation)active.delete(row)};
      animation.onfinish=animation.oncancel=cleanup;
    }
  };
})();
