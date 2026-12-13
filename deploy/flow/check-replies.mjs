// Run against the same isolated router and facts used by the browser app.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const lib=name=>import(pathToFileURL(resolve(process.argv[2]||'.','lib',name+'.mjs')));
const {newInterview,publicInterview}=await lib('interview');
const {intakeTurn}=await lib('router');
const {specification}=await lib('specification');
const {analyze}=await lib('solutions');
const quickReplies=new Function(readFileSync(new URL('replies.js',import.meta.url),'utf8')+';return quickReplies;')();
const seed=publicInterview(newInterview());
const examples=[...seed.choices,...seed.starterExamples,{text:'Неделями разыскиваем потерянные письма на почте'}];
const units=['позиций за раз','звонков в день','заказов в день','сообщений в день','документов в месяц',
  'раз в день','писем в день'];
assert.equal(examples.length,units.length);
let questions=0,answers=0;
for(const [index,item] of examples.entries()){
  const s={...newInterview(),guided:true,language:'ru'};
  let text=item.text,checked=false;
  for(let i=0;i<10;i++){
    await intakeTurn({},s,text);
    const slot=s.dossier?.pending;
    if(s.stage!=='intake'||slot==='review')break;
    const session=publicInterview(s);
    session.specification=specification(s,s.brief,analyze(s),session);
    const choices=quickReplies(session);
    if(session.choices.length===1&&session.choices[0].text==='Пока не знаю'){
      const question=session.messages.at(-1).text;
      assert(choices.length>=3&&choices.length<=4,question);
      assert.equal(choices.at(-1),session.choices[0]);
      assert.equal(new Set(choices.map(c=>c.text)).size,choices.length);
      for(const choice of choices.slice(0,-1)){
        assert.equal(choice.label,choice.text);
        const copy=structuredClone(s);
        await intakeTurn({},copy,choice.text);
        assert.notEqual(copy.dossier.pending,slot,question+' '+choice.text);
        assert(copy.dossier.facts[slot],choice.text);
        if(slot==='volume')assert.equal(copy.dossier.facts[slot],choice.text);
        answers++;
      }
      if(slot==='volume'){
        assert(choices[1].text.includes(units[index]),choices[1].text);
        checked=true;
      }
      questions++;
    }else assert.equal(choices,session.choices);
    if(!choices.length)break;
    text=choices[0].text;
  }
  assert(checked,item.text);
}
console.log('OK ·',examples.length,'conversations,',questions,'questions,',answers,'answers recorded');
