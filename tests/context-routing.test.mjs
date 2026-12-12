import test from 'node:test';
import assert from 'node:assert/strict';
import {advise} from '../lib/advisor.mjs';
import {validateExtraction,yandexSettings} from '../lib/yandex.mjs';
import {applyAnswer,findMatches,labels,newInterview} from '../lib/interview.mjs';
import {detectTopics,excludedSystems,excludedTopics} from '../lib/matching.mjs';
const turn=(problem,needs,extra={})=>({
  facts:{...Object.fromEntries(Object.keys(labels).map(k=>[k,''])),problem},
  field:'business',question:'Чем занимается компания?',options:[],reply:'',needs,...extra
});
const sorted=x=>[...x].sort();

test('Двоеточие и тире разделяют заказ и отказ, даже без пробелов',()=>{
  for (const [language,text,requested] of [
    ['en','Patients should book and reschedule appointments online—no website redesign and no voice bot or phone call handling.',['booking']],
    ['de','Wir müssen den Lagerbestand abgleichen—keine mobile App und keine Routenplanung für Kuriere.',['stock']],
    ['fr',"Nous n'avons pas de livreurs : notre besoin est le suivi GPS de la flotte.",['fleet']],
    ['es','Los correos no son el problema ahora: necesitamos una cola de clientes, no protección de datos ni gestión de correos.',['queue']],
    ['ru','Нужна онлайн-запись. Запись по телефону и голосового помощника в проект не включаем.',['booking']],
  ]) {
    for(const model of [null,{facts:{problem:text},needs:requested}]) {
      const state={...newInterview(),language};
      applyAnswer(state,text,model);
      assert.deepEqual(sorted(state.needs),sorted(requested),text);
      for(const match of findMatches(state)){
        for(const c of match.criteria.filter(c=>c.weight===5))assert.ok(requested.includes(c.id),text);
      }
    }
  }
});

test('Отказ от одной почтовой операции не исключает остальные',()=>{
  const workflow='Нужно назначать ответственного за каждое письмо. Поиск по архиву писем и настройка почтового сервера не нужны.';
  assert.deepEqual(detectTopics(workflow),['mailRouting']);
  assert.ok(excludedTopics(workflow).includes('mailServer'));
  assert.ok(excludedTopics(workflow).includes('mail'));
  assert.ok(!excludedSystems(workflow).includes('Электронная почта'));
  assert.deepEqual(detectTopics('Письма попадают в спам. Поиск и распределение писем не требуются.'),['mailServer']);
  assert.deepEqual(detectTopics('Нужно найти письмо в переписке. Почтовый сервер менять не надо.'),['mail']);
  assert.deepEqual(detectTopics('Нужны онлайн-запись и поиск писем. Без почты.'),['booking']);
  assert.deepEqual(detectTopics('Клиенты не дозваниваются. Почта не нужна.'),['voice']);
});

test('Исправная инфраструктура, прошлые идеи и текущие системы не становятся заказами',()=>{
  for(const [text,ids] of [
    ['Восстановить работу АТС. Голосового помощника не подключаем. Wi-Fi работает стабильно.',['pbx']],
    ['Письма не доходят. Нужно настроить почтовый сервер.',['mailServer']],
    ['We first considered a website, but now need inventory management.',['stock']],
    ['Our mailboxes and email delivery work fine. We need to extract invoice fields from PDFs.',['documentData']],
    ['Notre équipe veut centraliser les demandes de clients dans un CRM et répondre aux messages de clients.',['crm','messages']],
    ['Нужно сверять начисления за коммунальные услуги по лицевым счетам.',['housing']],
  ])assert.deepEqual(sorted(detectTopics(text)),sorted(ids),text);
});

test('Оговорка о системе и потерях не отменяет явно запрошенную услугу',()=>{
  for (const [text,expected] of [
    ['Нужна настройка 1С — переход на другую систему не рассматриваем.', ['accounting']],
    ['Настройку 1С не рассматриваем.', []],
    ['Sin una aplicación móvil perdemos pedidos. Necesitamos una aplicación móvil para nuestros clientes.', ['mobile']],
    ['Nous voulons gérer nos stocks sans erreur ni rupture de stock.', ['stock']],
    ['Nous voulons répondre aux appels sans délai ni appels manqués.', ['voice']],
    ['Queremos atender las llamadas de clientes sin demora ni llamadas perdidas.', ['voice']],
    ['Necesitamos gestionar las compras sin errores ni retrasos en los pedidos a proveedores.', ['procurement']],
    ['1С менять не будем и сейчас сверяем остатки вручную.', ['stock']],
    ['Nuestra web funciona bien y perdemos llamadas de clientes todos los días.', ['voice']],
    ['Our website works fine and we miss incoming customer calls every day.', ['voice']],
  ]) assert.deepEqual(detectTopics(text),expected,text);
  const phrase='miss incoming customer calls';
  const parsed=validateExtraction(turn(phrase,[{id:'voice',quote:phrase}]),'Our website works fine and we '+phrase+' every day.','en');
  assert.deepEqual(parsed.needs,['voice']);
});

test('Отказ после тире без собственного предмета относится к предшествующей услуге',()=>{
  for (const text of ['Настройку 1С не рассматриваем.', 'Настройку 1С — не рассматриваем.',
      'Настройку 1С — в проект не включаем.', 'Настройка 1С — нам не нужна.', 'Настройка 1С – не требуется.']) {
    const quote=text.split(' 1С')[0]+' 1С';
    const verified=validateExtraction(turn(quote,[{id:'accounting',quote}]),text);
    assert.deepEqual(verified.needs,[],text);
    assert.ok(excludedTopics(text).includes('accounting'),text);
    for (const model of [null,verified]) {
      const state=newInterview();
      applyAnswer(state,text,model);
      assert.deepEqual(state.needs,[],text);
      assert.deepEqual(findMatches(state),[],text);
    }
  }
  const state=newInterview();
  applyAnswer(state,'Нужна настройка 1С — переход на другую систему не рассматриваем.');
  assert.equal(findMatches(state)[0].id,'m10');
});

test('Ограничения проекта действуют на указанную услугу, а не на все каналы',()=>{
  for (const [text,expected] of [
    ['Нужно видеонаблюдение за входом. Покупку серверов исключаем.', ['video']],
    ['Нужна внутренняя база знаний. Бот в мессенджерах не нужен.', ['knowledge']],
    ['We need delivery management. GPS tracking is outside the scope.', ['delivery']],
    ['We need a CRM to assign a deal owner. Mailbox routing is outside scope.', ['crm']],
    ['Eine Android-App ist geplant. GPS und Gebäudeautomation sind nicht vorgesehen.', ['mobile']],
    ['Wir wollen E-Mails sortieren. Der Mailserver bleibt unverändert.', ['mail']],
    ['Die Felder aus dem PDF sollen ausgelesen werden. Eine Dokumentenfreigabe ist nicht gewünscht.', ['documentData']],
    ['Il faut configurer le serveur de messagerie. Les réponses restent manuelles.', ['mailServer']],
    ['Réservation en ligne. La prise de rendez-vous par téléphone est exclue.', ['booking']],
    ['Queremos un portal web. La aplicación móvil queda fuera.', ['web']],
    ['Necesitamos automatizar el proceso. No buscamos un chatbot.', ['automation']],
  ]) assert.deepEqual(sorted(detectTopics(text)),sorted(expected),text);
});

test('Отложенная работа остаётся контекстом, а будущий срок сам по себе не отменяет заказ',()=>{
  for (const [text,expected] of [
    ['Нужно сверять остатки. Видеонаблюдение отложили до следующего этапа.', ['stock']],
    ['Видеонаблюдение отложили. Теперь нам нужно видеонаблюдение в цехе.', ['video']],
    ['Нужно видеонаблюдение к следующему году.', ['video']],
    ['Нужен учёт товаров. От мобильного приложения пока отказались.', ['stock']],
    ['A website is on hold. We need inventory management.', ['stock']],
    ['We need a website next year.', ['web']],
    ['Die mobile App wurde verschoben. Wir brauchen eine Webseite.', ['web']],
    ['Le site web viendra plus tard. Il faut une application mobile.', ['mobile']],
    ['La aplicación móvil se deja para después. Necesitamos una tienda online.', ['web']],
  ]) assert.deepEqual(sorted(detectTopics(text)),sorted(expected),text);
});

test('Союз разделяет два действия в обе стороны, сохраняя общее сказуемое для списка',()=>{
  for (const [text,expected] of [
    ['Хотим настроить 1С и оставить редизайн логотипа за рамками проекта.', ['accounting']],
    ['We need online booking and a logo redesign is out of scope.', ['booking']],
    ['Wir brauchen eine Online-Buchung und ein neues Logo ist nicht vorgesehen.', ['booking']],
    ['Nous voulons une réservation en ligne et la refonte du logo est exclue du projet.', ['booking']],
    ['Necesitamos gestionar el inventario y el cambio de logotipo queda fuera del proyecto.', ['stock']],
    ['Notre priorité est exclusivement la réservation en ligne.', ['booking']],
    ['Мобильное приложение исключаем из проекта и нам нужна запись клиентов онлайн.', ['booking']],
    ['A website is out of scope and we need voice call automation.', ['voice']],
    ['Eine Website ist nicht vorgesehen und wir brauchen einen Telefonassistenten.', ['voice']],
    ["L'application mobile est exclue du projet et nous avons besoin d'un assistant vocal pour nos appels.", ['voice']],
    ['El sitio web queda fuera del proyecto y necesitamos un asistente de voz para llamadas.', ['voice']],
    ['Website redesign and mobile apps are out of scope.', []],
  ]) assert.deepEqual(sorted(detectTopics(text)),sorted(expected),text);
});

test('Отложенный проект не стирает симптомы проблемы и не снижает оценку за ненужную интеграцию',()=>{
  for (const [text,expected] of [
    ['Теряем звонки и пока отложили разработку сайта.', ['voice']],
    ['Please set up online booking while the logo redesign is on hold.', ['booking']],
    ['We miss incoming calls and the mobile app is on hold.', ['voice']],
    ['We need online booking and the mobile app is on hold.', ['booking']],
    ['Wir verpassen Anrufe und die mobile App wurde verschoben.', ['voice']],
    ["Nous manquons des appels et le projet d’application mobile est reporté à plus tard.", ['voice']],
    ['Perdemos llamadas y la aplicación móvil se deja para después.', ['voice']],
    ['Customer orders are on hold because nobody answers calls.', ['voice']],
    ['Die Liefertermine der Kuriere werden ständig verschoben.', ['delivery']],
    ['Los pedidos quedan aplazados por errores en el inventario del almacén.', ['stock']],
    ['Le traitement des factures reste manuel.', ['documentData']],
    ["La saisie des factures reste manuelle et il faut l'automatiser.", ['documentData']],
    ["L'inventaire du stock reste manuel et provoque des erreurs.", ['stock']],
  ]) assert.deepEqual(sorted(detectTopics(text)),sorted(expected),text);
  const a=newInterview(),b=newInterview();
  applyAnswer(a,'Пропускаем входящие звонки.');
  applyAnswer(b,'Пропускаем входящие звонки. Внедрение 1С отложили.');
  assert.deepEqual(findMatches(a).map(c=>[c.id,c.score]),findMatches(b).map(c=>[c.id,c.score]));
});

test('Валидатор отбрасывает фрагмент отказа и прежнего плана, повторы тем и вариантов',()=>{
  const msg='We first considered a website, but now need online booking—no voice bot or phone call handling.';
  const requests=[['voice','phone call handling'],['web','website'],['booking','online booking'],['booking','online booking']].map(([id,quote])=>({id,quote}));
  const parsed=validateExtraction(turn('online booking',requests,{options:['  Yes ','yes!','No','Other']}),msg,'en');
  assert.deepEqual(parsed.needs,['booking']);
  assert.deepEqual(parsed.options,['Yes','No','Other']);
  const state=newInterview(), text='Нужен исходящий обзвон';
  const data=turn(text,[],{reply:'Понимаю. Чем занимается компания?'});
  applyAnswer(state,text,validateExtraction(data,text,'ru'));
  assert.equal(state.messages.filter(v=>v.role==='assistant'&&v.text.includes('?')).length,1);
});

test('План учитывает направление звонка и тип заказа без передачи исходных сообщений инструменту',async()=>{
  const names=['brief-interview','service-routing','acrkk-match','pilot-brief'];
  const config=yandexSettings({YANDEX_FOLDER_ID:'mock',YANDEX_API_KEY:'fake',
    YANDEX_SKILLS:JSON.stringify(Object.fromEntries(names.map((name,i)=>[name,{id:'skill_'+i,version:'3'}])))});
  for (const [task,positive,negative] of [
    ['Нужен исходящий обзвон клиентов',/исходящ/i,/запис[ьи]|свободным временем/],
    ['Нужно контрактное производство электроники',/изготовит/i,/голосов|обзвон/],
  ]) {
    const state=newInterview();
    applyAnswer(state,task+'. Тестовый маркер XXRedactedXX.');
    let body;
    const perform=async settings=>advise(settings,state,'XXRedactedXX',true,async(_,options)=>{
      body=JSON.parse(options.body);return Response.json({status:'incomplete'});
    });
    const result=await perform(config);
    assert.equal(result.mode,'fallback');
    assert.match(result.text,positive);
    assert.doesNotMatch(result.text,negative);
    assert.match(JSON.parse(body.input).examples[0],positive);
    assert.doesNotMatch(body.input,/XXRedactedXX/);
    assert.deepEqual(body.tools[0].environment.skills,[{type:'skill_reference',skill_id:'skill_3',version:'3'}]);
    await perform({...config,skills:[]});
    assert.equal(body.tools,undefined);
  }
});
