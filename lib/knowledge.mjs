import {readFileSync} from 'node:fs';

const knowledge = JSON.parse(readFileSync(new URL('../data/services-knowledge.json',import.meta.url),'utf8'));
const published = new Set(['published_offer','published_case']);
const members = new Set(knowledge.companies
  .filter(c=>['landing_member','directory_member'].includes(c.listing_category))
  .map(c=>c.company_id));
const sources = new Map(knowledge.sources.map(source=>[source.id,source]));

// Search phrases describe the customer's problem. Only published capabilities
// with provider evidence are used as facts about a supplier.
function serviceDocument(service) {
  const {id,company_id:companyId,verification,capabilities,name} = service;
  const refs = verification.source_ids.map(ref=>sources.get(ref));
  const provider = refs.find(ref=>ref?.company_ids.includes(companyId));
  if (!provider || refs.some(ref=>!ref || ref.access==='prior_catalog' ||
      (ref.company_ids.length && !ref.company_ids.includes(companyId)) ||
      (ref.scope==='group' && verification.evidence_scope!=='group')) ||
      !capabilities.length || capabilities.some(c=>!c.text || !c.source_ids.length ||
        c.source_ids.some(ref=>!verification.source_ids.includes(ref)))) {
    throw new Error('Проверьте источники услуги '+id);
  }
  const link = new URL(provider.url);
  if (link.protocol!=='https:' || link.username || link.password) throw new Error('Недопустимый адрес услуги '+id);
  const summary = capabilities.map(cap=>cap.text).join('. ')+'.';
  return {
    serviceId:id, companyId, name, summary, text:name+'. '+summary, url:link.href,
    topicIds:service.topic_ids, searchPhrases:service.search_phrases, questions:service.clarifying_questions,
    limitations:service.limitations, aiStatus:service.ai.status, verification:verification.status,
    evidenceScope:verification.evidence_scope,
  };
}

export const documents = knowledge.services
  .filter(s=>members.has(s.company_id) && published.has(s.verification.status))
  .map(serviceDocument);
