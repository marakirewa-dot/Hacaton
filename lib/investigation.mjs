import {documents} from './knowledge.mjs';
import {excludedSystems,industryLabel,relatedServices} from './matching.mjs';
import {fold} from './language.mjs';

// A symptom is not a request for software. Keep alternatives open until the
// owner picks an observable outcome. Use only published, adjacent services.
const unclearMoney=/куда.{0,30}(?:деньг|денег|средств|прибыл|выручк)|(?:деньг|средств|прибыл|выручк).{0,30}(?:куда|утека|исчез|пропада|растворя|не остается|не остаетс|уход[яи]т)|(?:не понимаю|не вижу|неясно|разобраться|не могу понять).{0,50}(?:расход|прибыл|затрат|себестоим|марж|сколько зарабатыва)|(?:продаж|заказ|оборот|выручк).{0,45}(?:денег|прибыли|заработка).{0,14}(?:мало|нет|не остал|не оста|меньше)|(?:денег|прибыли) (?:нет|не хватает|не остал|не оста)|(?:расходы|затраты) (?:резко )?выросли/u;
const unknown=/^(?:уточним с исполнителем|пока не знаю|без понятия|не знаю|не понимаю|затрудняюсь|не уверен[а]?|пока непонятно|сложно сказать|пропустить)[.!]?$/u;
const oneC=/(?<![а-я0-9])1[сc](?![а-я0-9])/u;
const shop=/сув[еаи]р?нир|сувенир|рознич|магазин|торговл|прода[ею]т|прода[ею]м|торгуем|товар|покупател|поставщик|маркетплейс|оптова/u;
const gift=/сув[еаи]р?нир/;
const select=/^(?:да|давайте|именно|верно|подходит|да, подходит|да, покажите|да, подберите исполнителя|покажите, кто поможет|можно|так и есть|это то, что нужно)[!.]?$/u;
const askingSupplier=/подбер|подобрать|покажи|исполнител|кто поможет|к кому обратит|подрядчик|кого посовету/u;
const noSupplier=/не (?:хочу|надо|нуж|показыв|подбира|ищу)|без (?:исполнител|подрядчик)|(?:^| )(?:сами|самому|самой|самостоятельно|сам (?:провер[а-я]*|попроб[а-я]*|разобра[а-я]*))(?![а-я])/u;
const goals={
  order:'Видеть, сколько остаётся от каждого заказа после прямых затрат',
  cash:'Сверять поступления и выплаты с изменением остатка денег за период',
  costs:'Видеть расходы по статьям и находить операции, которые требуют проверки',
  stock:'Сопоставить закупки, продажи и остатки по одной группе товаров',
  unpaid:'Отличать отгруженные заказы от оплаченных и видеть, какие оплаты ещё ждём',
};
export const investigationFocus=Object.keys(goals);
function identify(text){
  // Made-to-order describes the business, not what the owner wants to measure.
  text=text.replace(/(?:печатью|печать|изготовление|изготавливаем|делаем|шьем|работаем|сувенир[а-я]*|продукци[а-я]*|мебель|торт[а-я]*) на заказ(?![а-я])/gu,' ');
  if(/не (?:в|про) (?:остатк|заказ|склад|расход).{0,30}(?:а |дело в )/.test(text))text=text.split(/,? а |дело в /).at(-1);
  if(/(?:отгру|покупател|клиент|счет).{0,35}(?:позже|долг|не плат|задерж|не оплат)|дебитор|жд[еу]м оплат|отсрочк|оплат.{0,12}не приш/.test(text))return 'unpaid';
  if(/залеж|запас|лежит на складе|товар.{0,16}(?:остал|склад|не прода)|закупили впрок|деньги в товаре|закупки и остатки/.test(text))return 'stock';
  if(/себестоим|марж|прибыл[ьи] (?:с|по|от|на)|(?:с|по|от|на) (?:одн[а-я]+ |кажд[а-я]+ )?(?:заказ|продаж|кружк|товар|издели|парти)|(?:остается|получаем|зарабатываем|выгодн).{0,24}(?:заказ|с продаж|товар)|(?:печать|упаковк|нанесени).{0,27}(?:доставк|расход|затрат)|выгод[а-я]* ли|один заказ/.test(text))return 'order';
  if(/расход[а-я]* по (?:статьям|категориям)|траты по статьям|непонятн[а-я]* (?:списани|платеж)|списани|расходы (?:растут|выросли)|на что (?:тратим|уходит)|расходы на |проверить расходы|стать[ия] затрат/.test(text))return 'costs';
  if(/(?:на |по |с )(?:расчетно[мг]о? )?(?:счет[уеа]|карт[ееы])|касс[еаыу]|банк[еа]|выписк|денежн[а-я]* поток|приход и расход|поступления и выплаты|денег меньше|остаток денег|к концу месяца|прибыл.{0,24}(?:денег|нет денег)/.test(text))return 'cash';
}
export const moneyProblem=text=>unclearMoney.test(fold(text));
const valid=value=>value && !unknown.test(fold(value));
const signature=b=>fold([b.problem,b.business,b.tools,b.goal].filter(Boolean).join(' '));
const trade=b=>shop.test(signature(b));
const in1c=b=>oneC.test(signature(b));
const paymentGoal='Сопоставить платежи с заказами по номеру и вывести в отчёт разницу между фактической оплатой и суммой в CRM';
const crm=/(?:crm|срм|битрикс|амосрм)/u;
const mismatch=/(?:crm|срм|битрикс).{0,30}(?:сумм[аы] |отражено |оплат[аы] )?(?:меньше|ниже|не совпада|не сход|разн[аы])|(?:оплатил|заплатил|оплат[аы]).{0,28}больше.{0,30}(?:crm|срм|битрикс)|(?:расхождени|не сход|не совпад).{0,45}(?:crm|срм|битрикс)/u;
const payment=/(?:плат[её]ж|платил|оплат|поступлен|заплат|эквайринг)/u;
export function paymentCase(state){
  const b=state.brief;
  const history=state.inquiry?(state.messages||[]).filter(m=>m.role==='user').map(m=>m.text).slice(-16):[];
  const source=fold([b.problem,b.goal,b.tools,...history].filter(Boolean).join(' '));
  if(!(state.inquiry?.paymentGap||mismatch.test(source)&&payment.test(source)))return null;
  const example=state.inquiry?.gapExample||(/печать|печати|печатью/u.test(source)&&/упаковк/u.test(source)&&
    !/без (?:печати|упаковки)|не (?:с )?печат/u.test(source)?'с печатью и упаковкой':'');
  return {example,goal:paymentGoal};
}
const relevant=(state)=>state.inquiry?.paymentGap?paymentGoal:state.inquiry?.focus && goals[state.inquiry.focus];
export function moneyCards(state){
  if(!relevant(state))return [];
  const {brief}=state, excluded=new Set([...(state.refusedSystems||[]),...excludedSystems(signature(brief))]);
  const denied=state.refusedTopics||[];
  const ids=[];
  if(state.inquiry.paymentGap&&!denied.includes('crm')&&!denied.includes('m15-crm')&&
      !excluded.has('Битрикс24')&&!excluded.has('amoCRM'))ids.push('m15-crm');
  if(trade(brief) && in1c(brief) && !excluded.has('1С') && !denied.includes('accounting'))ids.push('m10-trade');
  if(state.inquiry.report && !denied.includes('m11-reports'))ids.push('m11-reports');
  const docs=ids.map(id=>documents.find(d=>d.serviceId===id)).filter(Boolean);
  return relatedServices(docs).map(card=>{
    if(state.inquiry.paymentGap&&card.id!=='m10'){
      const report=card.id==='m11';
      return {...card,plainSummary:report
        ?'В кейсе компании ИИ собирал данные для отчётов. Для вашей задачи нужно проверить работу с выгрузками платежей и заказов.'
        :'Компания настраивает Битрикс24 и amoCRM. Уточните вашу систему и проверьте, как в неё передаётся сумма оплаты.',
        verifyPoints:[report?'Покажете отчёт с расхождениями и ссылками на исходные строки?':'Можете проследить один платёж от поступления до поля суммы в CRM?',
          'Как отличить ошибку переноса от частичной оплаты или возврата?']};
    }
    const accounting=card.criteria[0].source.serviceId==='m10-trade';
    const question=({
      order:'Можете на одном заказе показать сумму продажи, затраты на него и сколько осталось после этих затрат?',
      cash:'Можно показать за одну неделю, как изменился остаток денег и какие платежи на него повлияли?',
      costs:'Можете разложить расходы за неделю по статьям и показать платежи, которые не удалось отнести ни к одной из них?',
      unpaid:'Сможете на тестовых заказах показать, что уже отгрузили, что оплачено и какие оплаты ещё ждём?',
      stock:'Можете на одной группе товаров показать закупки, продажи и остаток за неделю?',
    })[state.inquiry.focus];
    const summary=accounting?'Есть опыт внедрения торгового учёта на 1С. Уточните, можно ли получить нужную разбивку в вашей версии программы.':
      'Есть пример сбора данных и подготовки отчётов. Уточните, сможет ли команда работать с вашими источниками и правилами расчёта.';
    return {...card,plainSummary:summary,verifyPoints:[question,'Смогу ли я открыть исходную операцию и проверить итог вручную?']};
  });
}
export function moneyRecommendation(state,cards){
  const first=cards[0];
  if(!first)return;
  if(state.inquiry.paymentGap){
    const crm=cards.find(c=>c.id==='m15'),report=cards.find(c=>c.id==='m11');
    return ['Сначала выясним, где меняется сумма оплаты. Сверим платёж и запись в CRM по одному номеру заказа. Затраты на заказ считаем отдельно.',
      crm&&'«'+crm.name+'» настраивает Битрикс24 и amoCRM. Если вы пользуетесь одной из них, попросите проверить передачу платежа.',
      report&&'У «'+report.name+'» есть кейс подготовки отчётов с ИИ. Предложите проверить на двух выгрузках, сможет ли команда показать каждое расхождение и его источник.'].filter(Boolean).join('\n\n');
  }
  return 'Вы хотите '+relevant(state).toLowerCase()+'. С этой задачей я бы обратился в «'+first.name+'». '+first.plainSummary+
    ' Вот как можно начать разговор — «'+first.verifyPoints[0]+'»';
}

function example(b,focus){
  const product=gift.test(signature(b))?'партию кружек с печатью':trade(b)?'один проданный товар':'один выполненный заказ';
  const place=in1c(b)?'в 1С':'в записях о продажах';
  return ({
    order:'Возьмём для примера '+product+'. Из суммы заказа вычтем то, что потратили именно на него, включая упаковку и доставку. Проверим '+place+', какие затраты видны по этому заказу, а какие записаны общей суммой.',
    cash:'Для начала достаточно одного дня. Возьмите остаток утром, прибавьте поступления и вычтите выплаты. Сравните результат с остатком вечером. Если всё сошлось, разберём самые крупные выплаты.',
    costs:'Начните с нескольких крупных списаний за прошлую неделю. Пометьте каждое простыми словами — закупка, доставка, аренда или другое. Отдельно оставьте те, назначение которых непонятно.',
    stock:'Выберите один товар. Сверьте, сколько его купили, сколько продали и сколько осталось на полке. Так можно проверить, какая часть денег осталась в запасах.',
    unpaid:'Для начала возьмите несколько уже отгруженных заказов. Напротив каждого отметьте дату отгрузки и поступила ли оплата. Отдельно будут видны заказы, по которым деньги ещё в пути.',
  })[focus];
}
const diagnosticQuestions={
  order:'Сейчас затраты можно увидеть по отдельному заказу или только общей суммой за месяц?',
  cash:'Если взять вчерашний день, у вас есть записи и о поступлениях, и о выплатах?',
  costs:'У списаний уже есть понятные категории или приходится открывать каждый платёж?',
  stock:'Продажи и закупки сейчас записываете в одном месте или в разных?',
  unpaid:'Где сейчас можно сопоставить заказ и поступление денег за него?',
};
const initial=[
  ['В какой момент вы это замечаете — после отдельного заказа или когда смотрите остаток денег в конце месяца?',
    ['Неясно, сколько остаётся с заказа','На счёте меньше, чем ожидали','Не понимаю отдельные списания']],
  ['Если вспомнить последнюю продажу, клиент уже заплатил или вы ещё ждёте оплату?',
    ['Деньги пришли, но на счёте мало','Ещё ждём оплату','Деньги в товаре на складе']],
  ['С чего вам удобнее начать вместе — разобрать одну продажу или проверить поступления и выплаты за день?',
    ['Разберём один заказ','Сверим поступления и выплаты','Проверим расходы по статьям']],
];
const cleanUnknown=b=>{for(const key of ['goal','budget','timing','tools','business'])if(!valid(b[key]))delete b[key]};
const options=values=>values.map(text=>({label:text,text}));
const offTopic=/бюджет|выделить|запуск|как (?:к вам обращаться|вас зовут)|телефон|какой срок|стоимость внедрения|сколько готовы|в какой сфере|сфера бизнеса|внедрить ии|полный доступ|реквизит|пришлите|загрузите|приложите/i;
export function moneyTurn(state,text,model,{imported=false}={}){
  const b=state.brief, raw=fold(text), facts=model?.facts||{};
  const prior=state.inquiry;
  const inquiry=state.inquiry??={turn:0};
  if(!imported)state.messages.push({role:'user',text});
  if(!prior && !imported)b.problem=text;
  cleanUnknown(b);
  if(!prior&&!imported&&!b.business&&state.messages.slice(-5).some(m=>m.role==='user'&&gift.test(fold(m.text))))
    b.business='Продажа сувениров';
  if(facts.business && !oneC.test(fold(facts.business)))b.business=facts.business;
  if(!b.business && shop.test(raw))b.business=gift.test(raw)?'Продажа сувенирной продукции':industryLabel(text)||'Торговля';
  if(!b.business && /(?:у нас |мы |компания|производ|салон|мастерск)/.test(raw) && !moneyProblem(text) && raw.length<105)b.business=text;
  if(facts.tools)b.tools=facts.tools;
  if(oneC.test(raw) && !excludedSystems(text).includes('1С'))b.tools='1С';
  if(/excel|эксел/.test(raw) && !/без excel|не (?:в |нужен )?excel/.test(raw))b.tools='Excel';
  if(facts.timing && /внедр|запуск|срок|начать/.test(raw))b.timing=facts.timing;
  if(facts.budget && /бюджет|готов[ыа]? выделить/.test(raw))b.budget=facts.budget;
  if(!imported && excludedSystems(text).length)state.refusedSystems=[...new Set([...(state.refusedSystems||[]),...excludedSystems(text)])];
  if(!b.tools&&crm.test(fold(b.problem+' '+text)))b.tools='CRM';
  const gap=paymentCase(state);
  if(gap){
    inquiry.paymentGap=true;
    inquiry.gapExample=gap.example;
    inquiry.report=true;
    const append=sentence=>{b.problem+=(/[.!?]$/.test(b.problem)?' ':'. ')+sentence};
    if(!imported&&mismatch.test(raw)&&!fold(b.problem).includes(raw))append(text);
    if(gap.example&&!/упаковк/iu.test(b.problem))append('Особенно заметно в заказах '+gap.example+'.');
  }
  const clue=gap?'cash':model?.focus || identify(imported?fold(b.problem):raw);
  const old=inquiry.focus;
  if(clue && old!==clue){
    inquiry.focus=clue;
    inquiry.evidence=imported?b.goal||b.problem:text;
    inquiry.explained=false;
    delete inquiry.confirmed;
    if(old)delete b.goal;
  }
  if(/отчет|сводк|собрать данные|свести данные/.test(raw))inquiry.report=!/без отчет|отчет.{0,14}не нуж|не нуж.{0,14}отчет/.test(raw);
  if(imported && /отчет/.test(signature(b)))inquiry.report=true;
  if(!inquiry.focus && inquiry.turn>=3 && unknown.test(raw) && !model?.question){
    inquiry.focus='cash';
    inquiry.evidence='Предложение для проверки';
  }
  const focus=inquiry.focus, outcome=goals[focus], cards=moneyCards(state);
  const ready=outcome && (gap || inquiry.explained || askingSupplier.test(raw) || model?.field==='suggest') && cards.length>0;
  state.stage='intake';
  state.field='goal';
  state.needs=[];
  state.guided=true;
  state.exploring=!ready || noSupplier.test(raw);
  delete state.proposal;
  delete state.pilot;
  delete state.resultRevision;
  if(ready && !noSupplier.test(raw) && ((inquiry.offered && select.test(raw)) || askingSupplier.test(raw))){
    acceptInvestigation(state);
    return true;
  }
  let reply,question,choices;
  if(!focus){
    const stage=inquiry.turn%initial.length;
    [question,choices]=initial[stage];
    const tradeExample=gift.test(signature(b))?'Например, при продаже сувениров часть денег могла уйти на заготовки, печать или доставку. ':'';
    const source=in1c(b)?'В 1С для начала можно посмотреть одну продажу и связанные с ней операции. ':'';
    reply=stage===0?tradeExample+source+'Давайте выясним, где расходятся ожидания и то, что вы видите. Точные суммы и документы здесь не нужны.':
      stage===1?tradeExample+source+'Продажа и поступление денег могут быть в разные дни. Проверим на знакомом примере.':
      'Давайте сузим задачу. '+(source||'Откройте у себя записи за один обычный день. ')+
      'Сравните, сколько пришло, сколько ушло и на что. Для этого пока хватит простой таблицы.';
  }else{
    reply=example(b,focus);
    if(!inquiry.explained && !ready){
      question=diagnosticQuestions[focus];
      choices=focus==='order'?['Вижу только общую сумму','Вижу затраты по заказу','Не знаю, где это посмотреть']:
        ['Всё есть в 1С','Часть ведём в Excel','Пока не знаю'];
    }else if(cards.length){
      reply=(in1c(b)?'Сначала стоит проверить, что уже можно получить из вашей 1С. ':'')+
        'Можно поставить задачу так — «'+outcome+'». Попросите показать расчёт на одном обезличенном примере, чтобы вы могли проверить каждую строку.';
      question='Подобрать того, кто сможет показать это на вашем примере, или сначала разберём его вместе?';
      choices=['Да, подберите исполнителя','Давайте сначала на примере'];
      if(noSupplier.test(raw)||/на примере|как именно|подробнее|разберем/.test(raw)){
        reply=example(b,focus);
        question='На каком шаге сейчас труднее всего получить данные?';
        choices=['Нужна помощь с отчётом','Да, подберите исполнителя'];
      }
    }else{
      reply='Проверим, получится ли '+outcome.toLowerCase()+'. Когда исходные данные разбросаны, часто достаточно собрать их в один отчёт и проверить на знакомом примере.';
      question='Как вам удобнее продолжить — собрать такой отчёт с помощью специалиста или сначала попробовать самостоятельно?';
      choices=['Нужна помощь с отчётом','Сначала разберём сами'];
      if(noSupplier.test(raw)){
        reply=example(b,focus);
        question='Какая часть проверки пока не получается?';
        choices=['Непонятно, где взять данные','Нужна помощь с отчётом'];
      }
    }
    inquiry.explained=true;
  }
  // The model leads the conversation. The local example also works for an
  // imported transcript, a repeated question or an unavailable provider.
  const relevantReply=model?.reply && !offTopic.test(model.reply) && !/не знаю|нет информац|ничем не могу|нет данных/i.test(model.reply);
  if(relevantReply && model.reply.length>=32 && !state.messages.some(m=>m.role==='assistant' && m.text.includes(model.reply)))reply=model.reply;
  else if(/зачем.{0,25}ии|нужен ли.{0,12}ии|без ии|при чем.{0,15}ии|нейросет/.test(raw))
    reply='Начать можно без ИИ. Сначала вручную проверьте один пример'+(in1c(b)?' в 1С':'')+'. Если каждый раз приходится разбирать много строк, помощник мог бы предложить категории расходов, а вы проверили бы их по исходным записям.';
  const newQuestion=model?.question && !offTopic.test(model.question) &&
    !state.messages.some(m=>m.role==='assistant' && m.text.includes(model.question));
  if(newQuestion && (!ready || noSupplier.test(raw) || model.field==='explore') && !/исполнител|подрядчик|консультаци/iu.test(model.question)){
    question=model.question;
    choices=model.options||[];
  }
  if(noSupplier.test(raw)){
    if(/специалист|подобрать|исполнител|подрядчик/iu.test(question))question='Какая часть проверки пока не получается?';
    choices=choices.filter(t=>!/подбер|специалист|исполнител|подрядчик/iu.test(t));
  }
  if(gap){
    reply='Сначала сравним оплату покупателя и сумму в CRM по одному номеру заказа. Себестоимость учитываем отдельно от оплаты. '+
      (gap.example?'Сравним заказ '+gap.example+' и обычный заказ. ':'')+
      'Суммы сверим по правилам, а ИИ можно поручить группировку расхождений и подготовку отчёта для проверки.';
    question=ready&&!noSupplier.test(raw)?'Показать, кто может помочь со сверкой, или уточним пример?':'Какой платёж возьмём для проверки?';
    choices=ready&&!noSupplier.test(raw)?['Да, подберите исполнителя','Давайте сначала на примере']:[];
  }
  state.pendingQuestion=question;
  state.choices=options(choices.filter(c=>!offTopic.test(c)));
  inquiry.offered=state.choices.some(c=>c.text==='Да, подберите исполнителя');
  state.generatedChoices=Boolean(newQuestion && question===model?.question);
  state.messages.push({role:'assistant',text:reply+'\n\n'+question});
  inquiry.turn++;
  return false;
}

export function acceptInvestigation(state){
  if(state.inquiry && relevant(state)){
    state.inquiry.confirmed=true;
    state.brief.goal=relevant(state);
    state.exploring=false;
  }
}
export function restoreInvestigation(state){
  if(state.inquiry || state.needs.length || state.language && state.language!=='ru' ||
     state.field==='refine' || !moneyProblem(state.brief.problem))return false;
  if(valid(state.brief.goal)){
    const focus=investigationFocus.find(key=>goals[key]===state.brief.goal);
    if(focus){
      state.inquiry={turn:0,focus,explained:true,confirmed:true,report:!in1c(state.brief)||!trade(state.brief)};
      state.guided=true;
    }
    return false;
  }
  moneyTurn(state,'',null,{imported:true});
  return true;
}
