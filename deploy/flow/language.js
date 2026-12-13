// The conversation determines the language after the first message. At the
// start of a new one, use the first supported language in browser order.
function chatLanguage(){
  if(state?.messages.length && languages.includes(state.language))return state.language;
  if(state?.localRehearsal)return 'ru';
  for(const tag of [...(navigator.languages || []),navigator.language]){
    const code=tag?.toLowerCase().split(/[-_]/,1)[0];
    if(languages.includes(code))return code;
  }
  return 'ru';
}
