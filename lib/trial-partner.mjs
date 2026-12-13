import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {digest,fail} from './deal-files.mjs';
import {validAddress} from './site-mail.mjs';
import {canMatch,showMatches} from './interview.mjs';

// Kept next to the database, outside the web root and deployment archive.
export function readTrialPartner(dbPath){
  if(dbPath===':memory:')return null;
  const path=resolve(dirname(dbPath),'test-partner.json');
  return existsSync(path)?JSON.parse(readFileSync(path,'utf8')):null;
}
export function trialPartner(config,projectOnly=false){
  if(config&&(!validAddress(config.address)||/^(sales|info)@rtyujbvb\.ru$/i.test(config.address)||
    typeof config.name!=='string'||!config.name.trim()||config.name.length>90||/[\r\n]/.test(config.name)||
    !/^[a-f0-9]{64}$/.test(config.digest)))throw new Error('Проверьте параметры тестовой компании.');
  const id='private-test';
  const version=config&&digest(JSON.stringify([config.digest,config.name,config.address]));
  const contains=text=>!!config&&typeof text==='string'&&
    (text.match(/[A-Za-z0-9_-]{20,}/g)||[]).some(word=>digest(word)===config.digest);
  function checkText(...values){
    if(values.some(contains))fail(422,'Код тестовой компании можно отправить только отдельным сообщением помощнику.');
  }
  function command(state,body,linked,hasDraft){
    if(body.action==='leaveTest'){
      if(!state.privateTest||linked)fail(409,'Заявка уже изменилась.');
      delete state.privateTest;
      return true;
    }
    if(body.action==='edit')checkText(...Object.values(body.brief||{}));
    if(!contains(body.text)){
      if(state.selectionPrompt==='code'&&typeof body.text==='string'&&/^[\w-]{20,}$/u.test(body.text.trim()))
        fail(422,'Код не подошёл. Проверьте код или вернитесь к подбору.');
      return false;
    }
    const token=body.text.trim().replace(/^[«"'“\s]+|[»"'”\s.,!]+$/g,'');
    if(projectOnly)fail(409,'Тестовые адреса отключены на время демонстрации. Выберите компанию из каталога.');
    if(!['say','consult'].includes(body.action)||digest(token)!==config.digest)checkText(body.text);
    if(linked||hasDraft())fail(409,'В этом чате уже есть заявка. Начните новый заказ для теста.');
    if(state.stage!=='results'){
      if(!canMatch(state))fail(422,'Сначала опишите задачу. Отправьте код, когда помощник предложит подобрать компанию.');
      showMatches(state,false,{announce:false});
    }
    state.privateTest={version,ticket:randomUUID(),name:config.name};
    delete state.selectionPrompt;
    return true;
  }
  function preview(state){
    const row=state.privateTest;
    if(!row)return null;
    return {id,name:row.name,test:true,partnerVersion:row.ticket,unavailable:projectOnly||row.version!==version};
  }
  function recipient(match,body){
    if(match.unavailable||body.partnerVersion!==match.partnerVersion||body.partnerConsent!==true)
      fail(409,'Проверьте тестовую компанию и подтвердите отправку ТЗ ещё раз.');
    return config.address;
  }
  return {command,preview,recipient,checkText,selectionName:config?.name};
}
