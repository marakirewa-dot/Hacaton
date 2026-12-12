import {createHash} from 'node:crypto';

// A row is one chat, not a person. Keep dates and a closed set of channel names only.
const day=86400000;
export function createJourney(db){
  db.exec(`CREATE TABLE IF NOT EXISTS journey (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, started INTEGER NOT NULL,
    chat INTEGER, brief INTEGER, trial INTEGER, lead INTEGER, reply INTEGER, agreed INTEGER, accepted INTEGER
  ); CREATE INDEX IF NOT EXISTS journey_start ON journey(started)`);
  const actions=['chat','brief','trial','lead','reply','agreed','accepted'];
  const touch=db.prepare('INSERT OR IGNORE INTO journey(id,source,started) VALUES(?,?,?)');
  const update=new Map(actions.map(k=>[k,db.prepare('UPDATE journey SET '+k+'=? WHERE id=? AND '+k+' IS NULL')]));
  const hash=id=>createHash('sha256').update('journey/v1/'+id).digest('hex');
  const expire=db.prepare('DELETE FROM journey WHERE started<?');
  let last=0;
  function log(id,action,source){
    const now=Date.now(),key=hash(id);
    if(now-last>day){expire.run(now-45*day);last=now;}
    const kind=['catalog','qr','partner','test'].includes(source)?source:'direct';
    touch.run(key,kind,now);
    update.get(action)?.run(now,key);
  }
  function report(){
    const now=Date.now();
    const counts=actions.map(k=>'count('+k+') AS '+k).join(',');
    const rows=db.prepare(`SELECT source,count(*) AS visits,${counts},
      count(CASE WHEN started<=? THEN 1 END) AS mature,
      count(CASE WHEN started<=? AND agreed<=started+? THEN 1 END) AS pilots,
      count(CASE WHEN started<=? AND trial<=started+? AND (lead IS NULL OR trial<=lead) THEN 1 END) AS tried,
      count(CASE WHEN started<=? AND trial<=lead AND agreed<=started+? THEN 1 END) AS afterTrial
      FROM journey WHERE started>=? AND source!='test' GROUP BY source ORDER BY visits DESC`)
      .all(now-14*day,now-14*day,14*day,now-14*day,14*day,now-14*day,14*day,now-30*day);
    return rows;
  }
  const markTest=id=>db.prepare("UPDATE journey SET source='test' WHERE id=?").run(hash(id));
  return {log,report,markTest};
}
