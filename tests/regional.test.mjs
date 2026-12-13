import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newInterview,publicInterview,findMatches,refreshEmptySelection} from '../lib/interview.mjs';
import {intakeTurn} from '../lib/router.mjs';
import {registration,provider,providerIds,activities,directoryInfo,publishedServices} from '../lib/providers.mjs';
import {catalogPage} from '../lib/directory.mjs';
import {documents} from '../lib/knowledge.mjs';
import {managerProfile} from '../lib/manager-agent.mjs';
import {solutionForProvider} from '../lib/regional-matching.mjs';
import {turn,responses} from './analyst-fixture.mjs';
import {scenarios,shortcuts} from './region-scenarios.mjs';
import {setupManager} from './manager-fixture.mjs';
import {randomUUID} from 'node:crypto';

const settings={key:'fixture',folder:'fixture',model:'deepseek-v4.1-flash'};
const begin=()=>({...newInterview(),guided:true,language:'ru'});
const run=(s,text,...data)=>intakeTurn(settings,s,text,responses(...data));
const review='Собрать ТЗ',approve='Да, подберите исполнителя';
const response=(message,overrides)=>turn(message,{intent:'physical_service',scope:'custom',next:'review',question:'',...overrides});
function verify(s,expect,label){
  const v=publicInterview(s), top=v.matches[0], row=registration(top?.id);
  assert.equal(v.stage,'results',label+' / '+(s.pendingQuestion||''));
  assert.ok(top,label+' / список пуст');
  assert.ok(expect.split(',').some(k=>top.id===k||row?.inn===k||row?.code===k||top.matchService===k),
    label+' / ожидалось '+expect+', получено '+[top.id,top.matchService,row?.code].filter(Boolean).join(' '));
  assert.equal(new Set(v.matches.map(m=>m.id)).size,v.matches.length);
  for(const match of v.matches){
    assert.ok(provider(match.id));
    if(match.matchService){
      const service=solutionForProvider(match);
      assert.equal(service?.serviceId,match.matchService);
      assert.match(service.source,/^https:\/\//);
      assert.equal(match.coverage,'partial');
      assert.equal(match.score,null);
      assert.ok(match.verifyPoints[0]);
    }
  }
  return top;
}
for(const mode of ['structured','unavailable','offline']){
  test('Региональный подбор, '+mode+' — '+scenarios.length+' задач с проверкой первой компании',async()=>{
    const failures=[];
    for(const [index,[expect,msg]]of scenarios.entries()){
      const s=begin();
      const fetcher=responses(...(mode==='structured'?[response(msg,{intent:index<37?'project':'physical_service',
        scope:msg.includes('скорую')?'critical':'custom'})]:[]));
      const step=text=>intakeTurn(mode==='offline'?{}:settings,s,text,fetcher);
      await step(msg);
      if(!s.dossier?.ready&&s.stage==='intake')await step(review);
      if(s.dossier?.ready&&s.stage==='intake'){
        assert.equal(publicInterview(s).matches.length,0);
        await step(approve);
      }
      try{verify(s,expect,msg);}
      catch(error){failures.push(error.message);}
    }
    assert.equal(failures.length,0,failures.join('\n'));
  });
}
test('Все ветки быстрых ответов уточняют исполнителя, включая номер и нажатие',async()=>{
  for(const [query,options]of Object.entries(shortcuts))for(const [index,expect] of options.entries()){
    const s=begin();
    await run(s,query);
    const answers=s.choices.map(o=>o.text);
    assert.ok(answers.length>=3,query);
    await run(s,index===0?'Первый вариант':index===1?'2':answers[index]);
    if(!s.dossier?.ready)await run(s,review);
    assert.ok(s.dossier?.ready,query+' / '+answers[index]);
    assert.ok(s.brief.goal?.toLowerCase().includes(answers[index].toLowerCase()),query+' / '+s.brief.goal);
    await run(s,approve);
    verify(s,expect,query+' / '+answers[index]);
  }
});
test('Быстрый выбор готовит ТЗ без вызова модели, развёрнутый вариант можно запросить отдельно',async()=>{
  for(const [question,answer,expected]of [['Склад','Построить склад','pks-build'],['Ремонт','1','gost-renovation']]){
    const s=begin(), cloud=responses();
    const step=text=>intakeTurn(settings,s,text,cloud);
    await step(question);
    await step(answer);
    assert.ok(s.dossier.ready);
    assert.equal(s.dossier.concise,true);
    assert.equal(cloud.calls.length,0);
    assert.equal(publicInterview(s).matches.length,0);
    await step('Пересобрать ТЗ');
    assert.equal(cloud.calls[0]?.format,'project_brief');
    assert.ok(!s.dossier.concise);
    assert.ok(s.dossier.ready,'Локальное ТЗ доступно при таймауте генерации');
    await step(approve);
    verify(s,expected,question);
  }
});
test('Кровля и разовая проверка контрагента не получают ложного подтверждения',async()=>{
  for(const [msg,expected]of [['Устранить течь крыши','uni-roof'],['Нужно проверить контрагента по ИНН','bit-check']]){
    const s=begin();
    await run(s,msg,response(msg));
    if(!s.dossier.ready)await run(s,review);
    await run(s,approve);
    assert.equal(verify(s,expected,msg).matchMethod,'competence');
  }
});
test('Каждый код региональной базы доступен по явному запросу и даёт корректный профиль',()=>{
  const keys=Object.keys(activities);
  assert.equal(keys.length,directoryInfo().activityCount);
  for(const code of keys){
    const s=begin();
    const text='Нужна компания с ОКВЭД '+code;
    s.brief={goal:text,problem:text};
    s.dossier={kind:'general',ready:true,analyst:{scope:'custom'},facts:{...s.brief}};
    const matches=findMatches(s);
    assert.ok(matches.length,code);
    for(const item of matches)assert.equal(registration(item.id)?.code,code,code+' / '+item.id);
  }
});

test('Каждая опубликованная услуга возвращает своего исполнителя при запросе по названию',()=>{
  const services=[...providerIds().flatMap(id=>publishedServices(id)),...documents];
  assert.ok(services.length>=280);
  for(const item of services){
    const s=begin(), goal='Нужно '+(item.title||item.name);
    s.dossier={kind:'general',ready:true,analyst:{scope:'custom'},facts:{goal,problem:goal}};
    s.brief.goal=goal;
    s.stage='results';
    const hits=findMatches(s);
    assert.ok(hits.some(c=>c.id===item.companyId&&c.matchService===item.serviceId),goal);
    assert.equal(new Set(hits.map(c=>c.id)).size,hits.length);
    s.refusedCompanies=[item.companyId];
    assert.ok(!findMatches(s).some(c=>c.id===item.companyId),goal+' / отказ');
  }
});
test('Справочник без пустых карточек, дублей ИНН и подмены членства',()=>{
  const info=directoryInfo();
  const ids=providerIds();
  assert.ok(info.regionalCount>1600);
  assert.equal(info.memberCount,22);
  assert.equal(info.companyCount,ids.length);
  assert.equal(info.companyCount,info.addedCount+info.memberCount);
  const known=new Set();
  for(const id of ids){
    const row=registration(id);
    if(!row)continue;
    assert.ok(row.activity);
    assert.ok(row.scale);
    assert.ok(row.scaleSource.startsWith('https://'));
    assert.doesNotMatch(row.scale,/(?:малое|микро)предприят/iu);
    if(row.inn){
      assert.ok(!known.has(row.inn));
      assert.ok(row.registryUrl.endsWith(row.inn));
      known.add(row.inn);
    }else{
      assert.equal(row.origin,'office');
      assert.ok(row.localSource);
      assert.ok(publishedServices(id).length>0);
    }
    for(const item of publishedServices(id)){
      assert.equal(item.companyId,id);
      assert.ok(item.source.startsWith('https://'));
    }
  }
  assert.equal(known.size,info.regionalCount);
  const page=q=>catalogPage(new URLSearchParams(q));
  assert.equal(page('scope=association').total,info.memberCount);
  assert.equal(page('scope=registry').total+info.officeCount,info.addedCount);
  assert.equal(page('q=2310051721').companies[0].id,'kr-2310051721');
  assert.equal(page('q=маникюр&scope=association').total,0);
  const items=[];
  for(let offset=0;offset<ids.length;offset+=60)items.push(...page('limit=500&offset='+offset).companies.map(c=>c.id));
  assert.equal(items.length,ids.length);
  assert.deepEqual(new Set(items),new Set(ids));
});
test('Предложенный ИИ код требует цитаты, существующего вида деятельности и проверки заказчиком',async()=>{
  const request='Нужно проредить всходы и окучить грядки';
  for(const [code,quote]of [['01.61',request],['99.89',request],['01.61','изготовить станок'],['__proto__',request]]){
    const s=begin();
    await run(s,request,response(request,{activity:{code,quote}}));
    const valid=code==='01.61'&&quote===request;
    assert.equal(/ОКВЭД 01\.61/.test(s.messages.at(-1).text),valid);
    assert.equal(findMatches(s).length,0);
    await run(s,approve);
    if(valid)verify(s,'01.61',request);
    else assert.equal(s.dossier.analyst.activity,undefined);
  }
  const s=begin(),task='Надо построить склад в Краснодаре для крупного производства';
  await run(s,task,response(task,{activity:{code:'45.20.1',quote:task}}));
  await run(s,approve);
  verify(s,'pks-build',task);
});
test('Старое пустое сообщение обновляется только после согласования, отказ не сбрасывается',async()=>{
  const s=begin(),task='Ищу подрядчика, который построит склад под ключ';
  await run(s,task,response(task));
  await run(s,approve);
  const old='В каталоге нет подтверждённого совпадения по этой задаче.';
  s.messages.at(-1).text=old;
  const before=structuredClone(s.brief);
  refreshEmptySelection(s);
  assert.match(s.messages.at(-1).text,/промкапстрой/iu);
  assert.deepEqual(s.brief,before);
  s.refusedCompanies=[findMatches(s)[0].id];
  s.messages.at(-1).text=old;
  refreshEmptySelection(s);
  assert.equal(s.messages.at(-1).text,old);
  assert.ok(findMatches(s).every(m=>!s.refusedCompanies.includes(m.id)));
});
test('Нельзя объявлять исполнение подтверждённым исключительно по регистрации',()=>{
  const id='kr-2311302992';
  const profile=managerProfile(id,'Нужен ремонт офиса');
  assert.equal(profile.fit,'check');
  assert.equal(profile.services[0].id,'okved-'+id);
  assert.match(profile.services[0].fact,/реестре/u);
});

test('Противоречащий ответу вопрос о камерах и браслете заменяется вместе с вариантами',async()=>{
  const text='Хочу, чтобы система при падении человека вызывала скорую. Данные с браслета, камеры нельзя.';
  const s=begin();
  await run(s,text,turn(text,{scope:'critical',question:'Как система узнает о падении человека, если нельзя использовать браслет и камеру?',
    options:['Датчики давления на полу или коврики','Кнопка вызова помощи у человека','Видеонаблюдение']}));
  assert.match(s.pendingQuestion,/Как должен идти вызов/);
  assert.doesNotMatch(s.choices.map(o=>o.text).join(' '),/давлен|камер|видео/iu);
  await run(s,review);
  await run(s,approve);
  verify(s,'mts-iot',text);
  assert.ok(!findMatches(s).some(m=>m.matchService?.includes('video')));
});
test('Вариант этапа работ учитывается даже при сбое распознавания второго ответа',async()=>{
  const s=begin(),text='Нужно построить склад в Краснодаре';
  await run(s,text);
  const option=s.choices[0].text;
  assert.match(option,/архитектурный проект/);
  await run(s,option,turn(option,{intent:'unrelated',relation:'aside',evidence:[],options:[]}));
  if(!s.dossier.ready)await run(s,review);
  await run(s,approve);
  verify(s,'71.11.1,71.12.1',text);
});
test('После отказа от CRM-интегратора остаётся другой исполнитель с учётом запретов',async()=>{
  const s=begin(),text='Теряем заказы в переписке';
  await run(s,text,response(text,{intent:'project',scope:'orders'}));
  await run(s,approve);
  verify(s,'m15',text);
  s.refusedCompanies=['m15'];
  verify(s,'bit-crm',text);
  s.refusedSystems=['Битрикс24','1С'];
  verify(s,'dk-alpa,office-softline',text);
  assert.ok(findMatches(s).every(m=>!['m15','office-bit','m10'].includes(m.id)));
});
test('Повторная загрузка, прямой выбор по ИНН и отказ не отправляют ТЗ',async t=>{
  const {browser,sent}=await setupManager(t);
  const c=browser();
  let s=await c('session');
  const step=async(text,action='say',data={})=>(s=await c('turn',{action,text,...data,dialogue:'guided',
    language:'auto',chatId:s.chatId,requestId:randomUUID(),revision:s.revision}));
  await step('Склад');
  await step('Построить склад');
  await step(approve);
  assert.equal(s.matches[0]?.matchService,'pks-build');
  assert.match(s.specification.copy,/согласов/iu);
  assert.doesNotMatch(s.specification.copy,/тестовых данных|пробную реализацию/iu);
  await step('Эта компания не подходит, покажите другую','consult');
  const after=await c('session');
  assert.ok(after.matches.length>0&&after.matches.every(m=>m.id!=='kr-2308236323'));
  await step('Выбираю компанию ИНН 2310051721','consult');
  assert.equal(s.matches[0]?.id,'kr-2310051721');
  assert.equal(s.preferredCompany,'kr-2310051721');
  assert.deepEqual(s.receipts,[]);
  assert.equal(sent.length,0);
});

test('Выбор направления сохраняет согласованное ТЗ, не отменяет отказ и не отправляет контакты',async t=>{
  const {browser,sent}=await setupManager(t);
  const c=browser();
  let s=await c('session');
  const step=async(text,action='say',data={})=>(s=await c('turn',{action,text,...data,dialogue:'guided',
    language:'auto',chatId:s.chatId,requestId:randomUUID(),revision:s.revision}));
  const choose=directionId=>step('','direction',{directionId});
  assert.equal(s.directionSearch,undefined);
  await step('Нужно оборудовать сенсорную комнату');
  await step(review);
  assert.equal(s.directionSearch,undefined);
  await step(approve);
  assert.ok(s.directionSearch);
  const original=s.specification.copy;
  await choose('service:gost-renovation');
  assert.equal(s.directionSearch.current.id,'service:gost-renovation');
  assert.equal(s.matches[0]?.matchService,'gost-renovation');
  assert.equal(s.matches[0]?.coverage,'partial');
  assert.equal((await c('session')).specification.copy,original);
  await step('Эта компания не подходит, покажите другую','consult');
  await choose('service:gost-renovation');
  assert.ok(!s.matches.some(m=>m.id==='kr-2309173940'));
  await choose('activity:71.11.1');
  assert.ok(s.matches.length>0&&s.matches.every(x=>x.region?.code==='71.11.1'));
  assert.equal(s.specification.copy,original);
  await choose('auto');
  assert.equal(s.directionSearch.current,undefined);
  assert.equal(s.specification.copy,original);
  assert.deepEqual(s.receipts,[]);
  assert.equal(sent.length,0);
});
test('В списке направлений есть только действующие категории с исполнителями',async()=>{
  const {canPickDirection,directionMatches}=await import('../lib/regional-matching.mjs');
  const {pickDirection}=await import('../lib/interview.mjs');
  const {directions}=catalogPage(new URLSearchParams('view=directions'));
  assert.ok(directions.length>700);
  assert.equal(directions.length,new Set(directions.map(d=>d.id)).size);
  const s=begin();
  assert.ok(!pickDirection(s,directions[0].id));
  s.stage='results';
  s.dossier={kind:'general',ready:true,analyst:{scope:'custom'},facts:{goal:'Оборудовать сенсорную комнату'}};
  assert.ok(canPickDirection(s));
  assert.ok(!pickDirection(s,'__proto__'));
  assert.ok(!pickDirection(s,'service:unknown'));
  for(const d of directions){
    assert.ok(d.title&&d.sector);
    assert.ok(directionMatches(s,d.id).length>0,d.title);
  }
  s.dossier.analyst.scope='critical';
  assert.ok(!pickDirection(s,directions[0].id));
  s.dossier.analyst.scope='custom';
  s.dossier.facts.rules='Камеры нельзя';
  assert.equal(directionMatches(s,'service:m17-video').length,0);
  s.refusedSystems=['1С'];
  assert.equal(directionMatches(s,'service:bit-erp').length,0);
});

test('Каталог различает ИНН и ОКВЭД, не смешивает историю и фильтры между запросами',()=>{
  const page=(query,history)=>catalogPage(new URLSearchParams(query),history);
  const first=page('q=ИНН+2310051721&limit=1');
  assert.equal(first.total,1);
  const id=first.companies[0].id;
  const code=registration(id).code;
  const byCode=page('q=ОКВЭД+'+code);
  assert.ok(byCode.total>0);
  assert.ok(byCode.companies.every(c=>registration(c.id)?.code===code));
  assert.equal(page('q='+code).total,byCode.total);
  assert.equal(page('q=2310051721&scope=association').total,0);
  assert.equal(page('q=0000000000').total,0);
  first.counts.registry=0;
  first.sectors.splice(0);
  first.info.companyCount=0;
  const withProof=page('q=2310051721',{[id]:[{sample:1}]});
  assert.ok(withProof.counts.registry&&withProof.sectors.length>0&&withProof.info.companyCount>0);
  assert.deepEqual(withProof.companies[0].proofs,[{sample:1}]);
  assert.deepEqual(page('q=2310051721',{}).companies[0].proofs,[]);
});

test('Сжатие публичного каталога сохраняет содержимое и учитывает отказ от gzip',async t=>{
  const {server}=await setupManager(t);
  const base='http://127.0.0.1:'+server.address().port;
  const get=(path,encoding)=>fetch(base+'/api/'+path,{headers:{'accept-encoding':encoding}});
  for(const path of ['catalog?view=directions','catalog?limit=30']){
    const plain=await get(path,'identity');
    assert.equal(plain.status,200);
    assert.equal(plain.headers.get('content-encoding'),null);
    const raw=await plain.text();
    const zipped=await get(path,'br, GZIP;q=0.9');
    assert.equal(zipped.headers.get('content-encoding'),'gzip');
    assert.equal(zipped.headers.get('vary'),'Accept-Encoding');
    assert.ok(Number(zipped.headers.get('content-length'))<Buffer.byteLength(raw)/2);
    assert.equal(await zipped.text(),raw);
    for(const encoding of ['gzip;q=0, *;q=1','br','*;q=0.000']){
      const r=await get(path,encoding);
      assert.equal(r.headers.get('content-encoding'),null);
      assert.equal(await r.text(),raw);
    }
  }
  const session=await get('session','gzip');
  assert.equal(session.headers.get('content-encoding'),null);
  assert.equal(session.headers.get('cache-control'),'no-store');
  assert.equal((await session.json()).messages.length,0);
});

test('Приветствие и отдельная просьба найти подрядчика не меняют первую компанию по задаче',async()=>{
  for(const [expect,original] of scenarios){
    const s=begin();
    const text='Добрый день. '+original.replace(/[.?!]+$/u,'')+'. Бюджет пока не определили. Нужен подрядчик.';
    await run(s,text,response(text));
    if(!s.dossier?.ready)await run(s,review);
    assert.ok(s.dossier?.ready,text);
    assert.deepEqual(publicInterview(s).matches,[]);
    assert.doesNotMatch(s.brief.problem,/^нужен подрядчик[.!]?$/iu,text);
    await run(s,approve);
    verify(s,expect,text);
  }
});

test('Город уточняет поиск, не удаляя назначение поездки и вид работ',async()=>{
  for(const [text,expect] of [
    ['Тур в Сочи','mantera-travel'],
    ['Окна. Краснодар. Кто может помочь?',scenarios.find(([,q])=>q==='Окна')[0]],
    ['CRM в Сочи','m15'],
    ['Строительство склада. Нужен подрядчик в Краснодаре.','pks-build'],
    ['Токарные работы. Краснодар. Кто может помочь?','ez-metal'],
    ['Арендовать автобус. Краснодар. Кто может помочь?','49.39.33'],
    ['Поставка растительного масла. Краснодар. Кто может помочь?','export-2311046562'],
    ['Нужен генеральный подрядчик.','71.12.2'],
    ['Нужен подрядчик для уборки офиса','cristanval-office'],
    ['Здравствуйте! Внедрить систему складского учёта WMS. Подберите компанию.','m10,office-bit'],
  ]){
    const s=begin();
    const say=message=>intakeTurn({},s,message);
    await say(text);
    if(!s.dossier?.ready)await say(review);
    assert.ok(s.dossier?.ready,text);
    await say(approve);
    verify(s,expect,text);
    if(text.includes('автобус'))assert.ok(publicInterview(s).matches.every(m=>registration(m.id)?.code!=='49.31.21'));
  }
  for(const text of ['Нужен подрядчик','Добрый день. Нужна компания','Ищу подрядчика в Краснодаре']){
    const s=begin();
    await run(s,text);
    assert.ok(!s.dossier?.ready);
    assert.deepEqual(publicInterview(s).matches,[]);
    assert.ok(s.choices.length>=3,text);
  }
});
