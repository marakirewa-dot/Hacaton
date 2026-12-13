// Customer pages keep their existing document, file and demonstration state.
const wave=node('canvas','flow-wave');
wave.setAttribute('aria-hidden','true');
const headline=document.querySelector('h1');
headline.before(wave);
function refresh(){
  document.body.classList.toggle('flow-reading',mode==='5');
}
const results=by('cards');
if(results){
  const label=node('h2','flow-accessible','Подходящие исполнители');
  results.before(label);
}
choose(initial());
