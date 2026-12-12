import {readFileSync} from 'node:fs';
import {documents} from './knowledge.mjs';
import {fold,positiveClauseGroups,withoutPrivatePlaceholders} from './language.mjs';

export const dictionary = JSON.parse(readFileSync(new URL('../data/semantic-dictionary.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const tokens = text=>fold(text).match(/[\p{L}\d]+/gu) || [];
const stop = new Set('нужна нужны нужен нужно мы нам хочу хотим надо для или как при все что это есть очень'.split(' '));
const useful = w=>(w.length>2 || ['ии','ит','1с','не','по'].includes(w)) && !stop.has(w);
const stem = w=>w.length>=6 ? w.replace(/(?<=[а-я]{4})(?:иями|ами|ями|ыми|ого|его|ому|ах|ях|ие|ия|ий|ый|ой|ая|ые|ую|ов|ей|ам|ом|ем|ы|а|и|у|е|я|ю|ь)$/u,'') : w;
const index = new Map();
const diagnostics = new Map(dictionary.diagnostics.map(d=>[d.id,d]));
const entries = new Map(dictionary.services.map(s=>[s.id,s]));

// Each posting identifies one group of a rule. Groups match in any order,
// but must have distinct word positions within a single short clause.
function addRule(id,groups,phrase=false) {
  const size=groups.length;
  const rule={id,size,score:(phrase ? 4 : 2)+Math.min(size,5)};
  groups.forEach((variants,group)=>{
    for (const token of variants) {
      if (!index.has(token)) index.set(token,[]);
      index.get(token).push({rule,group});
    }
  });
}
function addEntry(id,name,searchPhrases,entry) {
  for (const pattern of entry?.patterns || []) {
    addRule(id,pattern.split('+').map(group=>group.split('|').map(fold)));
  }
  for (const phrase of new Set([name,...searchPhrases,...(entry?.phrases || [])])) {
    const words=[...new Set(tokens(phrase).filter(useful).map(stem))];
    if (words.length>=2) addRule(id,words.map(word=>['~'+word]),true);
  }
}
for (const doc of documents) addEntry(doc.serviceId,doc.name,doc.searchPhrases,entries.get(doc.serviceId));
for (const diagnostic of diagnostics.values()) addEntry(diagnostic.id,'',[],diagnostic);

export function scanClauses(clauses) {
  const best=new Map();
  for (const clause of clauses) {
    const words=tokens(clause);
    const last=new Map();
    for (const [pos,word] of words.entries()) {
      const keys=[word,'~'+stem(word)];
      for (let len=2;len<=Math.min(word.length,32);len++) keys.push(word.slice(0,len)+'*');
      for (const key of keys) for (const {rule,group} of index.get(key) || []) {
        const {id,size,score}=rule;
        if ((best.get(id)?.score || 0)>=score) continue;
        if (!last.has(rule)) last.set(rule,Array(size).fill(-Infinity));
        const places=last.get(rule);
        places[group]=pos;
        if (pos-Math.min(...places)>12 || new Set(places).size!==size) continue;
        // «mes» also occurs as a French possessive or Spanish time unit.
        if (id==='m4-mes' && size===1 && words.length>1 &&
            !/цех|производ|выпуск|систем|manufactur|production|produccion|fabrica|fertigung|system|software/.test(clause)) continue;
        best.set(id,{id,score,words:places.map(i=>words[i]),clause});
      }
    }
  }
  const hits=[...best.values()].sort((a,b)=>b.score-a.score);
  return {hits:hits.filter(h=>!diagnostics.has(h.id)),
    diagnostic:diagnostics.get(hits.find(h=>diagnostics.has(h.id))?.id)};
}

export function lookup(query) {
  const text=withoutPrivatePlaceholders(query).replace(/,\s+как\s+/giu,' как ');
  return scanClauses(positiveClauseGroups(text).flat());
}
export const dictionaryHits = query=>lookup(query).hits;
export const diagnosticFor = query=>lookup(query).diagnostic;
