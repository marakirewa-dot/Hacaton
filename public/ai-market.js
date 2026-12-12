'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const link = (text, href, cls) => {
    const node = el('a', text, cls);
    if (!/^https:\/\//.test(href)) return el('span',text);
    node.href = href; node.target = '_blank'; node.rel = 'noopener noreferrer';
    return node;
  };
  const btn = (text, action) => {
    const b = el('button', text); b.type = 'button'; b.onclick = action; return b;
  };
  const list = rows => {
    const ul = el('ul');
    for (const text of rows) ul.append(el('li', text));
    return ul;
  };
  const norm = s => String(s).toLowerCase().replaceAll('ё','е');
  const group = (a,title) => {
    const g = el('optgroup'); g.label = title; a.append(g); return g;
  };
  function init(data) {
    const {companies, geo, topics, kinds, meta, pricing, scenarios, hypotheses} = data;
    const date = meta.as_of.split('-').reverse().join('.');
    const regional = companies.filter(c => c.geo !== 'russia').length;
    const options = (id, entries) => {
      for (const [v,label] of Object.entries(entries)) $(id).add(new Option(label,v));
    };
    for (const [n,title] of [[meta.counts.by_area.local,'в крае'],[regional-meta.counts.by_area.local,'с проектом или услугой в крае'],[companies.length-regional,'по России, регион уточнить']]) {
      const row = el('span'); row.append(el('b',n),' '+title); $('counts').append(row);
    }
    const views = document.querySelectorAll('nav button');
    function show(id, focus=true) {
      for (const b of views) {
        const active = b.dataset.view === id;
        $(b.dataset.view).hidden = !active;
        b.setAttribute('aria-pressed',String(active));
        if (active && focus) b.focus({preventScroll:true});
      }
      if (focus) document.querySelector('nav').scrollIntoView({block:'start'});
    }
    for (const b of views) b.onclick = () => show(b.dataset.view);
    options('area',{region:'Край и проекты в регионе',local:'Только местные',case:'Есть проект в крае',service:'Есть региональная услуга',russia:'Остальные по России',all:'Вся Россия'});
    options('topic',{'':'Любая задача',...topics});
    options('format',{'':'Все форматы',...kinds});
    const from = location.hash.slice(1);
    if (Object.hasOwn(topics,from)) $('topic').value=from;
    const search = new Map(companies.map(c => [c.id,norm([c.name,c.city,c.entity,c.inn,c.ogrn,c.offer,c.contact,...c.topics.map(k=>topics[k]),...c.examples.map(v=>v.title)].join(' '))]));
    function card(c) {
      const a=el('article');
      const p=el('div',undefined,'pills');
      p.append(el('span',c.geo==='russia' ? geo.russia : c.city),el('span',kinds[c.kind]));
      a.append(p,el('h3',c.name),el('small',c.entity+' · ИНН '+c.inn),el('p',c.offer));
      const rates=pricing.filter(r=>r.company===c.id);
      if (rates.length) {
        const line=el('details'); line.append(el('summary','Условия и цены · '+rates.length));
        for (const r of rates) line.append(price(r));
        a.append(line);
      }
      a.append(el('p',c.question,'ask'));
      const actions=el('div',undefined,'actions');
      actions.append(link('Услуга ↗',c.offer_url,'primary'),link('Контакты ↗',c.contact_url));
      const channel=el('p',undefined,'hint');
      if(/^[\w.-]+@[\w.-]+\.[a-z]+$/i.test(c.contact) || /^8 [\d -]+$/.test(c.contact)){
        const direct=el('a',c.contact);
        direct.href=c.contact.includes('@')?'mailto:'+c.contact:'tel:+7'+c.contact.replace(/\D/g,'').slice(1);
        channel.append(direct);
      }else channel.textContent=c.contact;
      a.append(actions,channel);
      const info=el('details');
      info.append(el('summary','Источники и проверка'),el('p',c.entity+' · '+(c.entity_type==='ИП'?'ОГРНИП ':'ОГРН ')+c.ogrn));
      const links=el('div',undefined,'links');
      c.legal_sources.forEach((url,i)=>links.append(link(i?'Связь с брендом':'Реквизиты',url)));
      links.append(link('Регистрация · '+c.registry,c.registry_url));
      info.append(links,el('p','Проверка '+date+'. '+(c.registry==='ФНС'?'Для повторной проверки введите ИНН в поиске ФНС. ':'')+c.note));
      info.append(el('small','Источник услуги — '+c.verification.service+'. Канал связи опубликован. Ответ и готовность принять заказ не проверялись.'));
      if(c.examples.length){
        info.append(el('b','Публикации по проектам'));
        for (const row of c.examples) {
          const line=el('p'); line.append(link(row.title,row.url)); info.append(line);
        }
      }
      a.append(info);
      return a;
    }
    function render() {
      const area=$('area').value, topic=$('topic').value, format=$('format').value;
      const terms=norm($('query').value).trim().split(/\s+/).filter(Boolean);
      const all=companies.filter(c=>(!topic||c.topics.includes(topic))&&(!format||c.kind===format)&&terms.every(t=>search.get(c.id).includes(t)));
      const found=all.filter(c=>area==='all'||area===c.geo||(area==='region'&&c.geo!=='russia'));
      $('found').textContent='Найдено '+found.length+' из '+companies.length;
      $('guide').textContent='Данные на '+date+'. Проверены регистрация, описание услуги и опубликованный канал связи. Приём заказов и стоимость уточняйте у исполнителя.';
      $('cards').replaceChildren(...found.map(card));
      if (!found.length) $('cards').append(el('p','В выбранной группе точных совпадений нет. Измените задачу или упростите поиск.'));
      if (all.length>found.length) {
        const more=btn('Показать по всей России · '+all.length,()=>{$('area').value='all';render();});
        more.className='plain'; $('guide').append(document.createElement('br'),more);
      }
    }
    ['area','format','topic','query'].forEach(id=>$(id).addEventListener('input',render));
    $('clear').onclick=()=>{
      $('area').value='region'; $('topic').value=''; $('format').value=''; $('query').value=''; render();
    };
    function price(r) {
      const p=el('div',undefined,'prices');
      p.append(link(r.item,r.url),el('div',r.price+' · '+r.duration),el('small',r.check));
      return p;
    }
    $('pricing').append(el('h2','Опубликованные условия'),el('p','Стоимость прототипа, месячной подписки и полного запуска различается. Уточните разовую настройку, лицензии, связь, поддержку и проверку ошибок. Нажмите на услугу для сверки с прайсом.'));
    const prices=el('div',undefined,'grid');
    for(const c of companies){
      const rates=pricing.filter(r=>r.company===c.id);
      if (!rates.length) continue;
      const a=el('article'); a.append(el('h3',c.name),el('small',c.entity),...rates.map(price)); prices.append(a);
    }
    $('pricing').append(prices);
    for(const [subset,title] of [[scenarios,'Практические ситуации'],[hypotheses,'Гипотезы для обсуждения']]) {
      const g=group($('problem'),title);
      for(const row of subset) g.append(new Option(row.name,row.id));
    }
    function diagnose() {
      const s=[...scenarios,...hypotheses].find(v=>v.id===$('problem').value);
      const host=$('diagnosis'), a=el('article',undefined,'reading');
      host.replaceChildren(a);
      function entry(heading,body){
        a.append(el('b',heading),Array.isArray(body)?list(body):el('p',body));
      }
      if (s.evidence_level==='hypothesis') {
        a.append(el('span','Гипотеза · '+s.industry,'tag'),el('h3',s.problem));
        entry('Как описывают задачу',s.user_phrasings);
        entry('Проверьте причину',s.root_cause_checks);
        entry('Первый шаг без ИИ',s.non_ai_alternatives);
        entry('Когда стоит проверить ИИ',s.applicability_conditions);
        entry('Когда лучше остановиться',s.not_applicable_when);
        entry('Вариант для небольшой компании',s.solutions_by_business_size.small);
        entry('Для средней компании',s.solutions_by_business_size.medium);
        entry('Для крупной компании',s.solutions_by_business_size.large);
        entry('Что измерить',s.pilot_metrics);
        a.append(el('p','Готовое решение для этой ситуации не подтверждено. Соберите примеры и проверьте задачу с профильным специалистом.','ask'));
        return;
      }
      a.append(el('span',s.sector,'tag'),el('h3','«'+s.example+'»'));
      entry('Первый вопрос',s.question); entry('Что сделать самостоятельно',s.first_step);
      entry('Что проверить на пробном запуске',s.ai_trial);
      entry('Как измерить эффект',s.metric); entry('Где нужен контроль',s.guard);
      entry('Оценка для планирования',s.complexity+' задача. Проба — '+s.trial_time+'. До запуска с учётом пробы — '+s.rollout_time+'. Условие — материалы и доступы готовы.');
      const request=el('textarea');
      request.id='request-draft'; request.rows=6;
      request.value='Здравствуйте! '+s.goal+'\n\nЕсть ли у вас похожий проект? Сможете показать результат на обезличенном примере? Уточните, пожалуйста, сроки пилота, цену запуска и регулярные расходы. С каким юрлицом или ИП заключается договор?';
      const label=el('label','Черновик обращения · можно изменить');
      label.htmlFor=request.id;
      const status=el('small');status.setAttribute('role','status');
      const copy=btn('Скопировать запрос',async()=>{
        try {
          await navigator.clipboard.writeText(request.value);
          status.textContent='Скопировано. Отправьте текст самостоятельно после выбора получателя.';
        } catch {
          request.focus();request.select();
          status.textContent='Выделили текст. Скопируйте его с помощью меню или Ctrl+C.';
        }
      });
      request.oninput=()=>{status.textContent='';};
      a.append(label,request,copy,status);
      a.append(el('p',s.caveat,'ask'));
      if(s.candidates.length) {
        a.append(el('b','С кем обсудить отдельные этапы'),el('small','Примеры по близким услугам. Проверьте свой сценарий на демонстрации.'));
        for(const id of s.candidates) {
          const c=companies.find(c=>c.id===id);
          const p=el('p');
          p.append(link(c.name,c.offer_url),' · '+(c.geo==='russia'?geo.russia:c.city),el('small',c.offer),el('small',c.entity+' · ИНН '+c.inn),link('Связаться ↗',c.contact_url),' · '+c.contact);
          a.append(p);
        }
      }
    }
    $('problem').onchange=diagnose;
    const values=[['Операций за месяц',800],['Подходит для автоматизации, %',60],['Экономия минут на операцию',4],['Стоимость часа, ₽',600],['Доля времени с полезной отдачей, %',50],['Дополнительная маржа, ₽/мес.',0],['Регулярные расходы, ₽/мес.',6000],['Внедрение, ₽',60000],['Ущерб от ошибок, ₽/мес.',0]];
    const inputs=values.map(([title,v],i)=>{
      const label=el('label',title);
      const field=el('input'); field.type='number'; field.value=v; field.min=0; field.max=[1,4].includes(i)?100:1e10; field.step='any';field.required=true;
      label.append(field); $('fields').append(label); field.addEventListener('input',calc); return field;
    });
    function calc(){
      if(inputs.some(f=>!f.validity.valid)){ $('math').textContent='Заполните все поля. Доли укажите в диапазоне от 0 до 100, остальные значения от нуля.'; return; }
      const [n,ratio,min,hour,real,margin,run,price,loss]=inputs.map(f=>f.valueAsNumber);
      const h=n*ratio/100*min/60, net=h*hour*real/100+margin-run-loss;
      const num=v=>v.toLocaleString('ru-RU',{maximumFractionDigits:1});
      const box=$('math');box.replaceChildren(el('h3','Расчёт за месяц'));
      for(const [label,v] of [['Высвобождается',num(h)+' ч'],['Эффект за вычетом расходов',num(net)+' ₽'],['Простая окупаемость',net>0?(price===0?'Без начальных затрат':num(price/net)+' мес.'):'Затраты не окупаются'],['Итог за первый год',num(12*net-price)+' ₽']])
        box.append(el('span',label,'mathlabel'),el('strong',v));
      box.append(el('p','Учитывайте только время, которое можно использовать с пользой. Если уже посчитали дополнительную маржу от этих же часов, укажите полезную отдачу 0%. Разгон и сезонность в расчёт не входят.','hint'));
    }
    const audit=el('article',undefined,'reading');
    const ns=meta.counts.by_registry['ФНС'];
    audit.append(el('h2','Что проверено на '+date),el('p',meta.scope),el('p',meta.method),
      el('b','Как подтверждали регистрацию'),el('p','По '+ns+' поставщикам получена запись ФНС без даты прекращения деятельности. По остальным использованы открытые карточки организаций. Источник указан внутри каждой карточки.'),
      link('Поиск по ИНН в ФНС ↗','https://egrul.nalog.ru/'),el('p',meta.limits,'ask'),el('p',meta.delivery),
      el('b','Происхождение данных'),el('p','В двух исходных каталогах 20 и 50 записей, у них 13 пересечений. Из 57 уникальных брендов включены 55. Региональная подборка расширена отдельно. Цены показаны по опубликованным прайсам, сроки в разделе задач являются оценками.'),
      el('p','Гипотезы нужны для первого разговора с заказчиком. Для них не назначены исполнители и не рассчитано время разработки.'));
    $('audit').append(audit);
    $('footer').textContent='Код внедрения · '+date+' · Открытые источники. Проверьте договор и актуальность контактов перед передачей данных.';
    $('loading').hidden=true;
    if(location.protocol==='file:') $('back').hidden=true;
    render();diagnose();calc();show('providers',false);
  }
  async function start() {
    const bundled=$('market-data');
    if(bundled) return init(JSON.parse(bundled.textContent));
    const r=await fetch('/ai-market.json');
    if(!r.ok) throw new Error('market data');
    init(await r.json());
  }
  start().catch(()=>{ $('loading').hidden=false; $('loading').textContent='Не удалось открыть справочник. Обновите страницу.'; });
})();
