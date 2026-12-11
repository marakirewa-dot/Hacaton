import test from 'node:test';
import assert from 'node:assert/strict';
import {members, companySite, publicProfile, topics, rankCompanies} from '../lib/matching.mjs';

const directory=/ackk-landing\.(layero|vercel)\.app|digitalkuban\.ru|ssbs\.ru|reg\.ru\/domain\/shop/i;

test('Каждый переход из каталога открывает сайт участника или отсутствует',()=>{
  const missing=[];
  for (const member of members) {
    const card=publicProfile(member);
    if (!member.website_url) missing.push(member.name);
    assert.equal(card.profileUrl,member.website_url,member.name);
    assert.equal(card.hasWebsite,Boolean(card.profileUrl));
    assert.doesNotMatch(JSON.stringify(card),directory);
  }
  assert.deepEqual(missing,['ВИНАВТО','Электротайм','SSBS']);
  const pki=members.find(member=>member.id==='m9');
  assert.equal(publicProfile(pki).profileUrl,'https://electro-port.ru/');
  assert.ok(pki.profile_sources.includes('https://electro-port.ru/publichnaya-oferta/'));
});

test('Все направления подбора исключают общие страницы ассоциации и припаркованные домены',()=>{
  for (const {id} of topics) {
    const matches=rankCompanies({},[id]);
    for (const card of matches) {
      const company=members.find(c=>c.id===card.id);
      assert.equal(card.profileUrl,company.website_url);
      assert.doesNotMatch(JSON.stringify(card),directory,card.name+' / '+id);
      for (const {source} of card.criteria) {
        if (source?.companyHome) assert.equal(source.url,card.profileUrl);
      }
    }
  }
  const fleet=rankCompanies({},['fleet'])[0];
  assert.equal(fleet.name,'ВИНАВТО');
  assert.equal(fleet.profileUrl,null);
  assert.equal(fleet.criteria[0].source.url,null);
  const learning=rankCompanies({},['learning'])[0];
  assert.equal(learning.criteria[0].source.url,'https://krd.top-academy.ru/');
  assert.equal(learning.criteria[0].source.companyHome,true);
});

test('Устаревшие адреса из панели не подменяют сайты участников',()=>{
  for (const value of [null,'','javascript:void(0)','https://example.org@ssbs.ru/',
    'https://www.ssbs.ru./','https://www.reg.ru/domain/shop/lot/ssbs.ru',
    'https://ACKK-landing.layero.app/#members','https://ackk-landing.vercel.app/#members',
    'https://www.digitalkuban.ru/members?from=link']) {
    assert.equal(companySite(value),null);
    assert.equal(publicProfile({...members[0],website_url:value}).profileUrl,null);
  }
  assert.equal(companySite('https://office.example.org/path'), 'https://office.example.org/path');
});
