function translation(t,key) {
  const value=t(key);
  return value===key ? '' : value;
}

// Keep the verified evidence and company identity. The same display formatter
// runs for an API snapshot and when a visitor switches the language in place.
export function localizeMatch(match, language, t) {
  if (language==='ru') {
    if (!match.russianCopy) return match;
    const {criteria:original, ...copy}=match.russianCopy;
    return {...match,...copy,summary:undefined,
      criteria:match.criteria.map((c,i)=>({...c,...original[i]}))};
  }
  const russianCopy=match.russianCopy || {
    fitLabel:match.fitLabel, plainSummary:match.plainSummary, whyList:match.whyList, verifyPoints:match.verifyPoints,
    criteria:match.criteria.map(({label,system,partialLabel,detail})=>({label,system,partialLabel,detail})),
  };
  const criteria=match.criteria.map((c,index)=>{
    const system=c.systemKey ? t(c.systemKey) : c.system;
    const outbound=c.id==='voice' && russianCopy.criteria[index]?.label==='Исходящий обзвон';
    const label=system ? t('workWith').replace('{name}',system) :
      c.industryKey ? t('industryExperience').replace('{industry}',t(c.industryKey)) :
      c.feature ? t(c.feature) : c.id ? t(outbound?'voiceOutbound':c.id) : c.label;
    const partialLabel=c.partial ? translation(t,'related-'+c.id) || label : undefined;
    const useKnownDetail=c.detail && !(c.id==='mail' && c.met && !c.source?.offerUrl);
    const detail=useKnownDetail ? translation(t,c.detailKey || 'detail-'+c.id+(c.partial?'-partial':'')) || t('relatedSummary') : undefined;
    return {...c,system,label,partialLabel,detail};
  });
  const directions=criteria.filter(c=>c.id);
  const confirmed=directions.filter(c=>c.met);
  const related=directions.filter(c=>c.partial);
  const whyList=[...confirmed.map(c=>c.label),...related.map(c=>t('relatedDirection').replace('{task}',c.partialLabel))];
  const verifyPoints=[];
  const missingSystems=criteria.filter(c=>c.system && !c.met).map(c=>c.system);
  if (missingSystems.length) verifyPoints.push(t('verifySystems').replace('{names}',missingSystems.join(', ')));
  if (criteria.some(c=>c.feature==='alwaysOn' && !c.met)) verifyPoints.push(t('verifyAlwaysOn'));
  for (const c of [...directions.filter(c=>!c.met),...confirmed]) {
    const check=translation(t,c.questionKey || 'verify'+c.id);
    if (check) verifyPoints.push(check);
    else if (!c.met) verifyPoints.push(t('verifyDirection').replace('{task}',c.label));
  }
  if (!verifyPoints.length) verifyPoints.push(t('verifyExample'));
  const detail=[...confirmed,...related].find(c=>c.detail)?.detail;
  const plainSummary=detail || (confirmed.length ?
    t('confirmedSummary').replace('{tasks}',confirmed.map(c=>c.label).join(' / ')) :
    t('relatedSummary'));
  return {...match,russianCopy,criteria,summary:whyList.join(' / '),whyList,verifyPoints,
    plainSummary,fitLabel:t('fit'+match.fitLevel)};
}
