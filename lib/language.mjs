// Match a folded copy only. The original, redacted wording stays in the brief.
export const languages = ['ru','en','de','fr','es'];
export const validLanguage = code => languages.includes(code);
export const withoutPrivatePlaceholders = text => String(text ?? '').replace(/\[(?:почта|телефон|ключ|имя)\]/giu,' ');
export const groupedInteger = /[1-9]\d{0,2}(?:[ \t\u00a0\u202f]\d{3})+/u;
export const numericAtom = String.raw`(?:${groupedInteger.source}|\d+)(?:[.,]\d+)?`;
export const numericScale = /(?:тысяч[а-я]*|тыс\.?|млн\.?|млрд\.?|миллион[а-я]*|миллиард[а-я]*|thousands?|millions?|billions?|tausend|millionen|mille|mil|millon(?:es)?)/u;
const scaledNumber = String.raw`${numericAtom}(?:[ \t]*${numericScale.source}(?![\p{L}\d]))?`;
export const numericRange = String.raw`${scaledNumber}(?:(?: *[-–—] *| +(?:до|to|bis|a) +)${scaledNumber})?`;
export const currencyWord = /(?:руб(?:\.|л(?:ей|я|ь|ю|ем|ями|и))?|р\.?|(?:(?:американск|канадск|австралийск|новозеландск|сингапурск)[а-я]* +)?доллар[а-я]*(?: +(?:сша|канады|австралии))?|евро|фунт[а-я]*|dollars?|euros?|rubles?|roubles?|pounds?|bucks?|rubel|pfund|dolar(?:es)?|rublos?|rub|usd|eur|gbp)/u;
export const currencyUnit = String.raw`(?:[₽€£$¥]|${currencyWord.source}(?![\p{L}\d]))`;
const countUnit = /(?:(?:товар|карточ|клик|событи|этап|филиал|сотрудник|позици|единиц|штук|файл|заказ|пример|звон|созвон|документ|заявк|запрос|запис|пользовател|клиент|строк|верс|письм|писем|офис|лицензи|квартал|месяц|недел|час|минут|секунд|смен|шаг|прогон|итераци|направлени|обращени|вариант|сценари|способ|поставщик|канал|интеграци|клиник|процесс|цепочк)[а-я]*|заявок|выборок|год(?:а|ов|у|ом|е)?|лет|день|дня|дней|дни|раз(?:а|ов)?|stages?|branches|employees?|staff|people|positions?|items?|orders?|customers?|users?|calls?|licenses?|years?|days?|weeks?|months?|hours?|minutes?|steps?|runs?|iterations?|scenarios?|solutions?|options?|pilots?|requests?|responses?|records?|products?|cards?|clicks?|events?|jahre?n?|schritte?n?|filialen?|piloten?|ans?|annees?|etapes?|succursales?|anos?|pasos?|sucursales?)(?![\p{L}\d])/u;
const countQualifier = /(?:рабоч[а-я]*|календарн[а-я]*|тестов[а-я]*|нов[а-я]*|полных?|делов[а-я]*|business|working|test|additional)/u;
export const countAfterNumber = String.raw`[ \t]+(?:${countQualifier.source}[ \t]+){0,2}${countUnit.source}`;
export function fold(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replaceAll('ё','е')
    .replace(/[à-ž]/gu, c=>c==='ß'?'ss':c==='œ'?'oe':c.normalize('NFD').replace(/\p{M}/gu,''))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').replace(/[’‘]/g,"'")
    .replace(/\be[\s‐‑–-]?mails?\b/g,'email').replace(/\bwi[ ‐‑–-]?fi\b/g,'wifi')
    .replace(/\bc[ .-]+r[ .-]+m\b|си[ -]?эр[ -]?эм|цэ эр эм/g,'crm')
    .replace(/\bg[ .-]+p[ .-]+s\b|джи пи эс/g,'gps').replace(/\bp[ .-]+b[ .-]+x\b/g,'pbx')
    .replace(/один (?:эс|с)(?=$|\s|,)|1c/g,'1с').replace(/\bweb[ -]site/g,'website')
    .replace(/\bwhats[ -]?app\b|(?:в[ао]тс[ -]?ап|вацап|васап)[а-я]*/gu,'whatsapp')
    .replace(/(?<![а-я])телеграм[а-я]*(?![а-я])/gu,'telegram')
    .replace(/[ \t]+/g,' ').trim();
}

const hints={
 en:'i we my our a english an some at are am need needs want would like the and us have is can to for on in help looking please thanks thank hello hi how do you show options skip yes no lost search find incoming inbox letters calls appointments booking miss missing receive keep customers clients industry shop store retail business documents software delivery automate inventory stock warehouse stocktake mailboxes website training employee employees service time work faster less manual next month quarter price cost provider companies knowledge budget within car wash using already customer support system with team',
 de:'deutsch ich wir unser unsere uns meine mein die der das ein eine einen einer im am und ist haben mit sollen man in zu von zum den auf fur brauche brauchen mochte mochten suchen suche sie bitte hallo guten tag danke zeigen optionen uberspringen noch nicht ja nein wie was konnen anrufe kunden termine telefon verpasst lager bestand lagerbestand warenbestand waschanlage autowasche geschaft laden firma eingang finden durchsuchen postfach mitarbeiter schulung webseite dokumente automatisieren monat quartal preis kosten anbieter antworten schnell hilfe',
 fr:'francais je nous mon notre nos ma mes les le la une un des de du dans et a au aux sur en pour besoin veux voulons souhaite souhaitons faut avec pas ai avons vous pouvez peut bonjour salut merci bonsoir aide afficher voir options passer oui non comment quel appels manques clients rendez courriels courriel mails boite rechercher chercher retrouver recus courriers stock inventaire magasin entreprise lavage employes personnel formation site devis documents automatiser trimestre mois prix cout prestataires repondre plus vite sans',
 es:'espanol yo nos nosotros mi mis nuestro nuestra nuestros el la los las un una de del para por que en al con y se sin hay son tengo tenemos necesito necesitamos quiero queremos buscamos puedes puede ayudar hola buenas gracias favor ver mostrar opciones omitir si no como llamadas perdidas clientes citas correos correo bandeja entrada buscar encontrar mensajes inventario existencias tienda empresa lavado empleados formacion sitio pagina documentos automatizar trimestre mes precio coste presupuesto proveedores responder mas rapido ayuda'
};
const words=Object.fromEntries(Object.entries(hints).map(([k,v])=>[k,new Set(v.split(' '))]));
export function detectLanguage(text, fallback='ru') {
  const x=fold(text).replace(/\[(?:телефон|ключ|почта)\]/g,'');
  const tokens=x.match(/[a-z]+/g) || [];
  const scores=Object.entries(words).map(([lang,set])=>[lang,tokens.reduce((s,t)=>s+(set.has(t)?1:0),0)]);
  if (/[¿¡ñ]/iu.test(text)) scores[3][1]+=2;
  if (/[ßäöü]/iu.test(text)) scores[1][1]+=2;
  if (/[œçèêà]/iu.test(text)) scores[2][1]+=2;
  scores.sort((a,b)=>b[1]-a[1]);
  const cyrillic=(x.match(/[а-я]{2,}/g)||[]).length;
  if (cyrillic && cyrillic>=scores[0][1]) return 'ru';
  if (!scores[0][1]) return validLanguage(fallback)?fallback:'ru';
  if (scores[0][1]===scores[1][1] && scores.some(([k,v])=>k===fallback && v===scores[0][1])) return fallback;
  if (scores[0][1]===1 && scores[1][1] && fallback!=='ru') return fallback;
  return scores[0][0];
}

const documentTerm = /\b(?:invoices?|bills?|pdfs?|reports?|receipts?|waybills?|quotes?|documents?|belege?|rechnungen?|lieferschein\w*|berichte?|angebote?|factures?|devis|rapports?|bons de livraison|facturas?|albaran\w*|informes?|presupuestos?)\b/;
const documentWork = /\b(?:extract\w*|pars\w+|process\w*|import\w*|read\w*|ocr|erfass\w*|einles\w*|ausles\w*|ausgelesen|ubertrag\w*|trait\w*|sais\w*|extra\w*|transf\w*|proces\w*|leer|volcar|recopi\w*|copi\w*)\b/;
export const intlIntent = {
 stock:/\b(?:stock(?:s|take|taking| levels?)?|inventor(?:y|ies)|warehouse|inventaire|inventur|lager\w*|warenbestand|bestande?|inventario|existencias|almacen\w*|mercancias|entrepot\w*)\b/,
 documents:/\b(?:contracts?|contrats?|contratos?|vertrag\w*|vertrage|dokumenten\w*|document (?:approval|management)|(?:approval|approve|approbation|aprobacion|valida\w+|aprobar|genehmigung|freigabe).{0,26}(?:document|dokument)|dokument\w*.{0,15}freigabe)\b/,
 voice:/\b(?:calls?|callers?|voice (?:bot|assistant)|phone bookings?|anrufe?\w*|telefonisch\w*|telefonassistent\w*|sprachassistent\w*|appels?|assistant vocal|llamadas?|asistente de voz|citas por telefono|answer the phone|nobody picks up|telephone bookings?)\b/,
 crm:/\b(?:crm|leads?|customer inquir\w+|sales funnel|kundenanfragen|vertriebspipeline|demandes (?:de |des )?clients|prospects?|solicitudes (?:de )?clientes|clientes potenciales|embudo de ventas)\b/,
 knowledge:/\b(?:chat ?bots?|faq|knowledge base|same questions|frequently asked|wissensdatenbank|haufig\w* fragen|gleichen fragen|base (?:de |des )?(?:connaissances|conocimientos?)|questions (?:frequentes|repetitives)|preguntas frecuentes|semantic search)\b/,
 messages:/\b(?:customer (?:messages|chats)|reply to (?:customer|chat) messages|online customer support|kundennachrichten|kundenchat|nachrichten von kunden|messages (?:de |des )?clients|messagerie client|mensajes (?:de |del )?clientes|chat con clientes)\b/,
 booking:/\b(?:(?:book|schedule|reschedule)(?: and (?:re)?schedule)? (?:an? )?appointments?|appointment (?:booking|scheduling)|online booking|(?:clients?|customers?) .{0,14}book|(?:book|schedule) a (?:visit|slot)|terminbuchung\w*|termine buchen|online.buchung|prendre rendez-vous|prise de rendez-vous|reservation en ligne|reservar citas?|agendar citas?|pedir cita|citas en linea)\b/,
 documentData:new RegExp(documentTerm.source+'.{0,80}'+documentWork.source+'|'+documentWork.source+'.{0,80}'+documentTerm.source),
 procurement:/\b(?:procurement|purchasing workflow|purchase orders?|supplier orders?|beschaffung\w*|einkaufsprozess\w*|bestellungen? bei lieferanten|approvisionnement\w*|gestion des achats|commandes? (?:aux|de) fournisseurs?|aprovisionamiento|gestion de compras|pedidos? a proveedores?)\b/,
 automation:/\b(?:automat\w* .{0,24}(?:business|workflow|workflows|routine|process|processes|manual work|repetitive tasks)|business automation|workflow automation|manual data entry|(?:geschaftsprozess\w*|routine\w*|wiederkehrende aufgaben).{0,26}automatis\w*|prozessautomatisierung|automatis\w*.{0,24}(?:geschaftsprozess\w*|prozesse|routine)|automatis\w*.{0,24}(?:les processus|le travail|les taches|l'entreprise)|automatiz\w*.{0,24}(?:el negocio|procesos?|tareas|trabajo manual))\b/,
 build:/\b(?:mvp|minimum viable product|(?:build|develop|launch|create) .{0,25}(?:an? app|an? (?:online |digital )?service|a prototype|a platform)|(?:software|dienst|plattform) entwickel\w*|(?:erstell\w*|entwickel\w*).{0,20}(?:software|prototyp|plattform)|(?:creer|developper|lancer).{0,25}(?:prototype|service|plateforme)|(?:crear|desarrollar|lanzar).{0,25}(?:prototipo|servicio|plataforma))\b/,
 assistant:/\b(?:ai (?:assistant|chatbot|agent)|virtual assistant|ki[ -](?:assistent\w*|agent\w*)|virtueller assistent|assistant (?:ia|virtuel)|agent ia|asistente (?:de ia|virtual)|agente (?:de )?ia)\b/,
 web:/\b(?:website\w*|web development|web portal|portal web|online (?:store|shop)|customer portal|webseite\w*|internetseite\w*|onlineshop|kundenportal|site (?:web|internet)|boutique en ligne|espace client|(?:pagina|sitio) web|tienda (?:en linea|online)|portal (?:del? |para )?clientes?)\b/,
 catalog:/\b(?:(?:product|supplier) catalog\w*|integr\w*.{0,24}(?:catalog\w*|katalog\w*)|lieferantenkatalog\w*|catalog\w*.{0,18}(?:fournisseur\w*|proveedor\w*))\b/,
 mobile:/\b(?:mobile (?:app\w*|anwendung)|smartphone app|handy app|application mobile|aplicacion movil|app movil|android|ios)\b/,
 learning:/\b(?:training|train (?:our |the )?(?:team|staff|employees)|mitarbeiterschulung\w*|schulung\w*|mitarbeiter.{0,15}schulen|formation (?:de|du|des|pour|en)|former (?:nos|les|le)|(?:formacion|capacitacion|capacitar).{0,20}(?:personal|empleados|equipo|monitores|trabajadores)|curso(?:s)? (?:intern\w+|en linea|de formacion)|lms)\b/,
 hiring:/\b(?:hiring|recruit\w*|hire staff|personalbeschaffung|mitarbeiter einstellen|recrutement|embauche|contratacion de personal|seleccion de personal)\b/,
 security:/\b(?:data protection|cyber ?security|protect.{0,12}data|datenschutz|informationssicherheit|cybersicherheit|protection des donnees|cybersecurite|proteccion de datos|ciberseguridad)\b/,
 factory:/\b(?:production line\w*|industrial automation|produktionslinie\w*|industrieautomation|ligne\w* de production|automates? (?:de |sur )(?:la |une )?ligne|automatisation industrielle|linea\w* de produccion|automatizacion industrial|plc)\b/,
 power:/\b(?:power grid|electric\w* grid|stromnetz\w*|reseau electrique|red electrica)\b/,
 fleet:/\b(?:gps|fleet|vehicle tracking|fuhrpark\w*|fahrzeugortung|flotte\w*|flota\w*|seguimiento de vehiculos)\b/,
 delivery:/\b(?:couriers?|delivery (?:routes?|management|dispatch|scheduling)|parcel delivery|kurier\w*|lieferdienst\w*|livreurs?|tournees de livraison|repartidores?|rutas de reparto|entrega de paquetes)\b/,
 bim:/\b(?:bim|building information model\w*|gebaudeplanung|modelisation du batiment|modelado de edificios)\b/,
 building:/\b(?:smart home|lighting|building automation|gebaudeautomation|beleuchtung\w*|eclairage|domotique|iluminacion|domotica)\b/,
 video:/\b(?:cctv|video ?surveillance|security cameras?|videouberwachung|cameras? de (?:surveillance|securite)|videovigilancia|camaras? de seguridad)\b/,
 network:/\b(?:wifi|wlan|local network|lan|lokales netzwerk|reseau local|red local)\b/,
 servers:/\b(?:servers?|virtualization|virtualisierung|virtualisation|servidores?|serveurs?|virtualizacion|data storage)\b/,
 housing:/\b(?:utility billing|nebenkostenabrechnung|charges locatives|facturacion de servicios publicos)\b/,
 charging:/\b(?:charging stations?|ev chargers?|ladesaulen|ladestation\w*|bornes? de recharge|estacion\w* de carga|puntos? de recarga)\b/,
 queue:/\b(?:queue management|customer queue|waiting line|ticket dispenser|warteschlange\w*|file d'attente|cola de (?:clientes|espera)|turnos de atencion)\b/,
 hardware:/\b(?:electronics manufacturing|electronics production|elektronikfertigung|fabrication electronique|fabricacion de electronica)\b/,
 outsourcing:/\b(?:it[ -](?:support|outsourcing)|support informatique|externalisation informatique|soporte informatico|soporte de ti)\b/,
};

const hasMail=/почт(?:а|е|у|ой|ы|ою)(?![а-я])|почтов[а-я]+ (?:ящик|сервер|клиент)|пис(?:ьм(?:ами|ах|ам|ом|[аоесу])|ем)(?![а-я])|входящ[а-я]* (?:сообщени|корреспонденц)|\b(?:email\w*|mails?|inbox|mailboxes?|postfach\w*|mailbox|mailserver|serveurs? de messagerie|servidor de correo|boite (?:de reception|mail)|courriels?|courrier electronique|correos?|buzon(?:es)?|bandeja de entrada|mensajes de correo)\b/u;
const mailDelivery=/не (?:доход|приход|доставл)|не получаем|нет доставки|проблем.{0,15}доставк|недостав|попада.{0,14}спам|сбо.{0,12}достав|почтов.{0,8}сервер|smtp|bounce|spam|(?:never|not|don.t|doesn.t|aren.t|isn.t|fail).{0,18}(?:arriv|receiv|deliver)|not getting|(?:email|mail) server|mail delivery|nicht an(?:kommen)?\b|nicht (?:zugestellt|ankomm|bekomm)|zuschick|zustellung|mailserver|(?:n.arriv|ne (?:sont|recoi)|non rec|indesirable|serveur (?:de messagerie|mail))|no (?:lleg|recib|se entreg)|servidor de correo|correo no deseado/;
const workflow=/ответственн|сотрудник.{0,12}для ответа|(?:общ|един).{0,12}очеред|распредел.{0,20}(?:пис|сотруд)|забыва.{0,16}отве|без ответ|назнач.{0,22}(?:сотрудник|исполнител)|контрол.{0,16}ответ|срок.{0,9}ответ|автоматич.{0,12}ответ|assign|named owner|shared queue|unanswered|forget.{0,14}reply|response time|auto.?repl|zuweis|verteil\w*.{0,28}(?:mail|nachricht)|warteschlange|unbeantwortet|zustandig|repartir|attribu|sans reponse|file d.attente|oublie.{0,16}repond|sin responder|sin respuesta|asign\w*|responsable|cola (?:de|compartida)|\bsla\b/;
const search=/поиск|найти|находи|искать|ищ[еу]|старую переписк|search|find|look up|such\w*|finden|retrouv|recherch|cherch|buscar|encontr\w*|localiz\w*|recuper\w*|busqueda/;
const mailWork=/\bread(?:ing)?\b|\bsort|triag|process|summari|organize|lesen|bearbeit|sortier|zusammenfass|lire|lisons|trier|tri des|traiter|resumer|leer|clasific|classif|klassifiz|organizar|ordenar|resumir|обработ|разбор|разобрать|чита|сортир|разбирать|сводк|просматри|резюмир|классифицир|не в т(?:у|ой) папк[уе]/;
const receivedFile = /(?:счет|накладн|документ|отчет|pdf|кп|акт[ыа])/u;
const receiveFile = /(?<!не )(?:присыл|прислал|поступ|приход|получ)[а-я]*/u;
const incomingDocuments = new RegExp([
  receiveFile.source+'[^.!?\\n]{0,55}'+receivedFile.source,
  receivedFile.source+'[^.!?\\n]{0,55}'+receiveFile.source,
  /\b(?:receiv\w*|get|got|recev\w*|recib\w*|erhalt\w*|bekomm\w*)\b[^.!?\n]{0,45}\b(?:pdfs?|invoices?|bills?|factures?|facturas?|rechnungen?|documents?|dokumente)\b/.source,
].join('|'),'u');
const documentChannel = /(?<![а-я])(?:на (?:общую |рабочую |электронную )*(?:почту|email)|по (?:электронной )?почте|из (?:общей |рабочей |электронной )*почты)|\b(?:(?:by|via|par|per|por) (?:email|mail|correo electronico)|(?:from (?:the |our )?|aus (?:dem |unserem )?|du |de la |del )(?:(?:e-?mail )?inbox|postfach|boite (?:de reception|mail)|bandeja de entrada))\b/gu;
const moveFiles = /(?:перенос|занос|внос|ввод|импорт|извлеч|извлек|выгруз|считыв|разбир|разбор|распозна)[а-я]*|\b(?:extract|copy|transfer|import|saisir|extraire|ubertrag\w*|importar|volcar)\b/u;
export function withoutDocumentDelivery(text) {
  return text.replace(documentChannel,(channel,position) => {
    const before = text.slice(0,position).split(/[.!?\n]/u).at(-1);
    const after = text.slice(position+channel.length).split(/[.!?\n]/u)[0];
    if (mailDelivery.test(before+' '+after)) return channel;
    const nearby=before.slice(-95)+' '+after.slice(0,75);
    return incomingDocuments.test(nearby) ||
      ((receivedFile.test(nearby) || documentTerm.test(nearby)) && moveFiles.test(nearby)) ? ' ' : channel;
  });
}
export const botWord = /(?<![\p{L}\d])(?:чат[ -]?)?бот(?:а|у|ом|е|ы|ов|ам|ами|ах)?(?![\p{L}\d])|\b(?:chat[ -]?)?bots?\b/u;
// A refusal can concern several mail operations while keeping the mailbox in use.
export function declinedMailTasks(clause) {
  if (!hasMail.test(clause) && !/\bmailserver\b/.test(clause)) return [];
  const tasks=[];
  if (mailDelivery.test(clause)) tasks.push('mailServer');
  const routing=workflow.test(clause);
  if (routing) tasks.push('mailRouting');
  if (search.test(clause) || (!routing && mailWork.test(clause))) tasks.push('mail');
  return tasks;
}
export function diagnose(value) {
  const s=fold(value).replace(/\[(почта|ключ|телефон)\]/g,'');
  const mailText=withoutDocumentDelivery(s);
  const mail=hasMail.test(mailText) && !/почт[а-я]* россии|почтов[а-я]* (?:отправлени|перевод|отделени)|заказн[а-я]* письм|рассылк|фишинг|(?:пришл|отправ|вышл|скин|напиш).{0,24}на (?:мою |электронную )?почту|(?:send|contact|write|enviar|envoyer|schicken).{0,25}\b(?:by|via|par|por|per) email\b/.test(mailText);
  const pbx=/(?:^|[^а-я])(?:атс|ип атс)(?![а-я])|\bpbx\b|telefonanlage|standard telephonique|centralita|ip телефони|сбои связи/.test(s) &&
    !botWord.test(s) && !/голосов|запис.{0,10}клиент|voice assistant|sprachassistent|assistant vocal|asistente de voz/.test(s);
  const mes=/\bmes\b/.test(s)&&(/^mes$/i.test(String(value).trim())||/цех|производ|manufactur|production|produccion|fabrica|fertigung|mes[- ](?:систем|system|software)/.test(s))||/manufacturing execution system/.test(s);
  let kind='';
  if (mail) {
    // A description of a manual process is not a request to change routing when delivery is the stated task.
    const manualRouting=/(?:reste|restent) manuel\w*/.test(s) && mailDelivery.test(s) &&
      !s.split(/[.!?\n]/u).some(c=>workflow.test(c) && !/(?:reste|restent) manuel\w*/.test(c));
    if (workflow.test(s) && !manualRouting) kind='mailRouting';
    else if (mailDelivery.test(s)) kind='mailServer';
    else if (search.test(s)||mailWork.test(s)||/теря[а-я]* договоренност/u.test(s)) kind='mail';
    else if (/теря|пропад|не могу понять|lost|losing|missing|disappear|verlor|verlier|verschwinden|perd|disparaiss|perdemos|pierden|проблем|problem|probl[eè]me/.test(s) ||
      /^(?:email|почта|письма|почта клиент[а-я]*|courriels?|correos?|mails?)\s*[.!?]*$/.test(s)) kind='unclearMail';
  }
  return {mail,kind,pbx,mes};
}

const messageVenue = /(?:telegram|телеграм[а-я]*|whatsapp|в[ао]тс[ -]?ап[а-я]*|вконтакте|vkontakte|vk)/u;
const excludedTool = String.raw`(?:1[сc]|crm|црм|битрикс(?:\s?24)?|bitrix(?:\s?24)?|amocrm|амо\s?срм|${messageVenue.source}|yclients|юклаентс|ю?клиентс|мой\s?склад|moysklad|excel|эксел[а-я]*|(?:google|гугл)[ -](?:sheets|таблиц[а-я]*)|почтов[а-я]* (?:сервер[а-я]*|ящик[а-я]*)|(?:электронн[а-я]* )?почт[а-я]*|писем|e[ -]?mail|courriels?|correos?|postfach|телефон[а-я]*|атс|pbx|звон[а-я]*|голосов[а-я]* (?:помощник[а-я]*|ассистент[а-я]*)|(?:голосов[а-я]* )?(?:чат[ -]?)?бот(?:а|у|ом|е|ы|ов|ам|ами|ах)?|чат[а-я]*|сайт[а-я]*|websites?|(?:voice|chat[ -]?) ?bots?|voice assistants?)`;
const toolLink = String.raw`(?:(?:интеграц[а-я]*|подключени[а-я]*|обмен[а-я]*|переноса|выгрузки|передачи|загрузки|синхронизации) (?:данных |полей |результатов )?(?:с |со |к |в |из )?|(?:integration|connection) (?:with |to )?)?`;
export const outboundCall = /(?<![а-я])(?:обзвон[а-я]*|обзванива[а-я]*|напом(?:нить|инать|инание|инания) (?:клиентам |пациентам )?по телефону|исходящ[а-я]* (?:телефонн[а-я]* )?(?:обзвон[а-я]*|звон[а-я]*|вызов[а-я]*))|\b(?:outgoing|outbound) calls?\b/u;
export const inboundCall = /(?<![а-я])входящ[а-я]* (?:телефонн[а-я]* )?(?:звон[а-я]*|вызов[а-я]*)|\b(?:incoming|inbound) calls?\b/u;
export const bothCalls = /(?<![а-я])(?:входящ[а-я]* (?:и|или) исходящ|исходящ[а-я]* (?:и|или) входящ)[а-я]* (?:телефонн[а-я]* )?(?:звон[а-я]*|вызов[а-я]*)/u;
export const industrialSite = /(?<![а-я])(?:площадк[а-я]*|технопарк[а-я]*)(?![а-я])|\b(?:industrial (?:park|premises)|gewerbehalle|parc industriel|nave industrial)\b/u;
const tool = String.raw`(?:${excludedTool}|${bothCalls.source}|${outboundCall.source}|${inboundCall.source}|${industrialSite.source})(?![\p{L}\d])`;
const withoutHead = String.raw`(?:без|without(?: an?)?|ohne|sans|sin) +`;
const notWantRu = String.raw`не (?:хочу|хотим)(?![а-я])`;
const negativeRu = String.raw`не (?:нуж[енаоы]+|требу(?:ется|ются)|интересует|предлагать|предлагайте)(?![а-я])`;
const negativeHead = String.raw`${negativeRu} +(?:и +)?`;
const withoutTool = withoutHead+toolLink+tool;
const choiceHead = String.raw`${notWantRu} +(?:ни +)?`;
const heads = String.raw`(?:${withoutHead}|${negativeHead}|${choiceHead})`;
const toolConjunction = /(?:или|и|ни|and|or|und|oder|et|ou|y|o)/u;
const venueLink = /(?:в|во|на|через|in|via|on|sur|en) +/u;
const bareListMember = toolLink+tool;
const listMember = String.raw`(?:${heads})?(?:${venueLink.source})?${bareListMember}`;
// After a comma, read the whole coordinated noun phrase before deciding its scope.
const listEnd = String.raw`(?! +(?:в приоритете|на первом месте)(?![\p{L}\d]))(?= *(?:$|[.,;?!\n])| +(?:для|на|в|во|при|из|после|когда|если|но|а|but|aber|mais|pero|for|pour|para|per)(?![\p{L}\d])| +${toolConjunction.source} +(?!${listMember}))`;
const comma = String.raw` *, *(?:${toolConjunction.source} +)?`;
const conjunction = String.raw` +${toolConjunction.source} +`;
const pluralPredicate = /(?:нужны|обязательны|необходимы|важны|сохраняются|будут|остаются|используются)(?![\p{L}\d])/u;
const subjectList = String.raw`${bareListMember}(?:(?:${comma}|${conjunction})${bareListMember})+ +(?:(?:нам|уже|также|тоже|сейчас|точно) +){0,3}${pluralPredicate.source}`;
const commaList = String.raw`(?!${subjectList})(?=${listMember}(?:${conjunction}${listMember})*${listEnd})`;
const toolSeparator = String.raw`(?:${comma}${commaList}|${conjunction})`;
// An affirmative predicate after a system name starts a new statement.
const toolListBoundary = /(?! +(?:(?:нам|мне|обязательно|точно|пока|также|тоже|уже|все еще|очень|also|still) +){0,4}(?:нуж[енаоы]+|обязател(?:ен|ьн[а-я]*)|необходим[а-я]*|важ[а-я]*|надо|требу[а-я]*|долж[а-я]*|будет|есть|остает[а-я]*|остаемся|оставляем|подключаем|сохраняем|используем|работа[а-я]*|подход[а-я]*|устраива[а-я]*|is required|is needed|must|we need|ist notig|est necessaire|es necesario)(?![\p{L}\d]))/u;
const botVenueHead = String.raw`${heads}(?:${botWord.source}) +${venueLink.source}`;
const venue = String.raw`(?:${messageVenue.source}|сайт[а-я]*|websites?)(?![\p{L}\d])`;
function refusalList(head,item,link='') {
  const next=String.raw`${toolSeparator}(?:${head})?${link}${item}${toolListBoundary.source}`;
  return {
    next,
    pattern:new RegExp(String.raw`^(${head})(${item})((?:${next})+)$`,'iu'),
    items:new RegExp(String.raw`${toolSeparator}(${head})?${link}(${item})${toolListBoundary.source}`,'giu'),
  };
}
const botVenueList = refusalList(botVenueHead,venue,String.raw`(?:${venueLink.source})?`);
const plainToolList = refusalList(heads,toolLink+tool);
export function splitRefusedTools(clause) {
  for (const list of [botVenueList,plainToolList]) {
    const match=clause.match(list.pattern);
    if (!match) continue;
    const [,head,first,tail]=match;
    return [head+first,...[...tail.matchAll(list.items)].map(([,ownHead,name])=>(ownHead || head)+name)];
  }
  return null;
}
const contrastRu = String.raw`(?:а |но )?не (?:в|во|на|через|для|с|со) ${tool}`;
const toolExclusion = new RegExp(String.raw`(?:^|(?<=[.,;!?\n])|[ \t]+)(?:${toolConjunction.source} +)?(${botVenueHead}${venue}(?:${botVenueList.next})*|${heads}${toolLink}${tool}(?:${plainToolList.next})+|${withoutTool}|${contrastRu})`,'giu');
const toolContrast = new RegExp(`^(?:${contrastRu})$`,'u');
export const isToolContrast = clause => toolContrast.test(clause);
const exitRu = String.raw`(?:(?:отказ(?:аться|ыва(?:емся|ться)|ались)|уйти|избавиться) от (?!ручн[а-я]*(?![а-я]))|(?:уйти (?:с|со)|исключить) (?=${toolLink}${tool}))`;
const refusalBoundary = new RegExp(String.raw`(?<=\S)[ \t]+(и (?:${negativeRu}|${notWantRu}|(?:(?:хочу|хотим|решили) )?${exitRu}))`,'giu');
const manualWork = /(?<![а-я])(?:вручную|от руки)(?![а-я])/u;
const keepTool = /не (?:хотим|хочу|готовы|можем|собираемся) (?:отказываться|отказаться) от /gu;
const painRu = /не (?:хочу|хотим) +(?:(?:больше|снова|дальше|постоянно) )*(?:теря|потеря|пропуск|упуск|тратить|дублиров|долго (?:искать|ждать))/gu;
const painEn = /\b(?:don.t|do not|doesn.t|not) want to (?:keep |ever )?(?:lose|miss|manually|duplicate|waste|spend)\b/;
const desireFr = /(?:veu[xt]|veulent|voul(?:ons|ez)|souhait\w*)/u;
const painOther = new RegExp(
  '\\b(?:ne '+desireFr.source+' pas (?:perdre|manquer|recopier)|no (?:quiero|queremos) (?:perder|duplicar|copiar a mano)|keine? anrufe? (?:mehr )?verpassen)\\b','u');
// Distinguish an excluded service from a pain point such as "не работают звонки".
const declinePredicate = /(?:в (?:(?:этот|текущий|наш|данный) )?проект не (?:вход[ия]т|включа[ею]м|включен[аоы]?)|не (?:входит|включен[аоы]?) в (?:(?:этот|текущий|наш|данный) )?проект|не (?:рассматриваем|подключаем|трогаем)(?![а-я])|(?:настраивать|подключать|внедрять) не (?:надо|будем|хотим)(?![а-я]))/u;
const scopedDecline = new RegExp('(?:^| )'+declinePredicate.source,'u');
// The right side in "Настройка — не нужна" has no object of its own.
const predicateDash = new RegExp(String.raw`(?:[—–]|(?<=\s)-(?=\s))\s*(?=(?:(?:нам|мне|сейчас|пока|точно|тоже) +){0,3}(?:${declinePredicate.source}|${negativeRu})(?=\s*(?:$|[.,!?:;\n]|(?:но|зато|а) )))`,'giu');
// Scope exclusions apply to the named work, even without a direct "I don't want" construction.
const outOfScope = [
  /(?:^| )(?:в (?:проект|задачу|заказ|работу|объем работ) (?:пока )?не (?:входит|входят|включаем|берем)|исключи(?:те|ть) из (?:проекта|заказа|задачи|работ)|не (?:входит|входят) в (?:проект|задачу|заказ))(?![а-я])/u,
  /\b(?:no longer (?:need|want|require)|(?:ist|sind) ausgeschlossen|ne (?:fait|font) pas partie de cette (?:mission|demande)|ne nous concerne(?:nt)? pas|ne cherche\w* pas a)\b/u,
  /^от .{1,100} отказались(?:$| на (?:этом этапе|сейчас))/u,
  /(?:^| )(?:исключаем|исключен[аоы]?|за рамками (?:проекта|задачи))(?:$| из проекта| из задачи)/u,
  /(?:^| )не (?:делаем|меняем|автоматизируем|разрабатываем|ставим|будем делать)(?![а-я])|(?:^| )(?:не надо|не нужно|не будет)(?:$|[,;])/u,
  /\b(?:outside (?:the |our |this )?(?:scope|request|project|brief)|out of scope|not (?:part of|included in) (?:this|the|our) (?:request|project|scope))\b/,
  /\b(?:leave|keep) .{1,90}(?:out of (?:it|scope|the project)|alone)\b|\b(?:don.t|do not|won.t|will not) (?:be )?(?:commission\w*|develop\w*|build\w*|install\w*|replac\w*|chang\w*|track\w*|reprogram\w*|connect\w*)\b/u,
  /^with no (?:new |additional )?(?:network|website|crm|mobile app|server)\b/,
  /\b(?:sind|ist|werden|wird) nicht (?:gewunscht|vorgesehen|benotigt|beauftragt|gefragt)|\bnicht (?:im fokus|teil (?:des|dieses) (?:projekts|auftrags))\b|\bgehor\w* nicht (?:dazu|(?:zum|zu diesem) (?:auftrag|projekt))\b|\bsollen(?: .{0,30})? nicht (?:per|mit|uber|um|aus|neu)\b|^(?:bitte )?weder\b/u,
  /\b(?:hors (?:du )?perimetre|(?:est|sont) exclu(?:e|s|es)?(?: du projet)?|ne (?:fait|font) pas partie (?:du|de ce) (?:projet|besoin))\b|^(?:aucun\w* |rien a |ce n.est ni |(?:on|nous) ne (?:synchronis\w*|chang\w*|refais\w*|install\w*|connect\w*|remplac\w*) pas\b)/u,
  /\bqueda(?:n)? fuera(?: del (?:proyecto|alcance|encargo))?\b|\bno (?:buscamos|contemplamos|se incluy\w*|form\w* parte|entra\w* en (?:el|este) alcance|vamos a (?:crear|desarrollar|instalar|comprar|contratar))\b|^nada de /u,
];
const declinedOffer = /^(?:(?:and |or )?(?:no |not (?:an? |the )?)(?:new |additional )?(?:voice (?:bot|assistant)|phone calls?|website|chatbot|crm\b|mobile app|server upgrades?|delivery (?:routes?|route planner)|cameras?\b)|pas (?:la|le|les) (?:gestion|creation|mise en place)|no (?:proteccion|gestion|automatizacion|desarrollo) de )/u;
const withoutService = /^(?:sans (?!reponse|retour|suivi|interruption|erreur|perdre|recopier|saisir|ressaisir|delai)|sin (?!respuesta|responder|contestar|seguimiento|interrupcion|error|perder|copiar|repetir|introducir|demora)|ni )\S/u;
// "Sin una aplicación perdemos pedidos" describes the cost of not having it.
const missingTool = /^(?:sans|sin) .{1,100}\b(?:perdemos|pierdo|perdons|je perds|no (?:puedo|podemos|funciona)|ne (?:peux|pouvons|fonctionne)|hace falta|necesit\w+|besoin)\b/;
const refusal = new RegExp(
  String.raw`(?:^|[\s,])(?:${negativeRu}|${contrastRu}|(?:don.t|do not|doesn.t|not) (?:need|want|looking for)\b|no need for|kein(?:e|en)?\s(?!zeit|moglichkeit|uberblick)|brauchen.{0,20}nicht|ne (?:veux|voulons|souhaite).{0,12}pas|pas (?:de|besoin)|no (?:necesit|querem|quiero)|` +
   'ne '+desireFr.source+'(?: +\\w+){0,2} pas\\b|' + withoutTool + '|' + botVenueHead + venue + ')', 'u');
const choiceRu = String.raw`(?:^|[\s,])(?:${choiceHead}|${exitRu})`;
const choiceRefusal = new RegExp(choiceRu,'u');
const directToolRefusal = new RegExp(choiceRu+toolLink+tool,'u');
export function isRefusal(clause) {
  const text=clause.replace(keepTool,' ').replace(painRu,' ').replace(painEn,' ').replace(painOther,' ');
  if (missingTool.test(text)) return false;
  if (industrialSite.test(text) && /^(?:не(?: ищем)?|без) (?:производственн[а-я]* )?(?:площадк|технопарк)/u.test(text)) return true;
  return scopedDecline.test(text) || declinedOffer.test(text) || withoutService.test(text) ||
    refusal.test(text) || outOfScope.some(pattern=>pattern.test(text)) ||
    (manualWork.test(text) ? directToolRefusal.test(text) : choiceRefusal.test(text));
}
// A correction can begin directly after a dash. Leave number ranges and hyphenated names intact.
const clauseBreak = /[—–](?=\s*\p{L})|\s+-\s+(?=\p{L})|:(?=\s*(?:wir |nous |notre |il faut |necesit\w+ |queremos |we |нуж[енаоы]+ |хотим |доставка ))|(?<!\d)[.,]|[.,](?!\d)|[!?;\n]|\s+(?:но|зато|однако|а|but|instead|aber|sondern|hingegen|mais(?: plut[oô]t)?|en revanche|pero|sino|sin embargo|и(?=\s+не работ[а-я]*))\s+/iu;
const scopeList = /^(?:nada de|sans|pas de|aucun\w*|weder|no(?: new| additional)?)(?=\s)/u;
const ownPredicate = /(?:нуж[енаоы]+|требуется|обязател|работает|остает)[а-я]*|\b(?:needs?|want|must|is|are|should|wird|ist|sind|brauch\w*|mocht\w*|faut|est|sont|voudr\w*|quier\w*|necesit\w*|funcion\w*|es|son)\b/u;
const shopSetting = /^(?:в|для) (?:(?:наш|сво)[а-я]* )?интернет[ -]?магазин[а-я]*(?![а-я])|^(?:in|at) (?:our|the) online (?:shop|store)\b|^in unserem onlineshop\b|^dans (?:notre|la) boutique en ligne\b|^en (?:nuestra|la) tienda (?:en linea|online)\b/u;
const shopDescription = /^(?:(?:у нас|мы) (?:свой )?интернет[ -]?магазин[а-я]*|(?:we run|we are) an? online (?:store|shop)|wir betreiben einen onlineshop|on tient une boutique en ligne|tenemos una tienda (?:en linea|online))(?=$|\s)/u;
const taskStart = /[ \t]+(?=(?:нуж[енаоы]+|требу[ею]тся|хотим|надо|теряем|пропускаем)(?![а-я])|\b(?:we (?:need|want|miss)|wir (?:brauchen|m[oö]chten|verpassen)|(?:on|nous) (?:veut|voulons|perdons)|il (?:nous )?faut|necesitamos|queremos|perdemos)\b)/iu;

function splitSetting(part) {
  const clause=fold(part).trim();
  if ((!shopSetting.test(clause) && !shopDescription.test(clause)) || isRefusal(clause)) return [part];
  const transition=taskStart.exec(part);
  if (transition) return [part.slice(0,transition.index),part.slice(transition.index+transition[0].length)];
  const shop=/^(?:(?:в|для) (?:(?:наш|сво)[а-я]* )?|(?:у нас|мы) (?:свой )?)интернет[ -]?магазин[а-я]*\s+(?=(?:покупател|клиент|менеджер|оператор|заказ|кажд|постоянно|часто|приходится|одни|люди|вопрос|переписк))/iu.exec(part);
  return shop ? [shop[0].trim(),part.slice(shop[0].length)] : [part];
}
function splitClauses(part) {
  const boundary=new RegExp(clauseBreak.source,'giu');
  const pieces=[];
  let start=0;
  for (const mark of part.matchAll(boundary)) {
    const left=part.slice(start,mark.index);
    if (mark[0]===',' && scopeList.test(fold(left)) && isRefusal(fold(left))) {
      const right=fold(part.slice(mark.index+1).split(clauseBreak,1)[0]);
      if (right && !ownPredicate.test(right)) continue;
    }
    pieces.push(...splitAfterContext(left).flatMap(splitSetting));
    start=mark.index+mark[0].length;
  }
  pieces.push(...splitAfterContext(part.slice(start)).flatMap(splitSetting));
  return pieces;
}
export function originalClauseGroupsOf(value) {
  const text=String(value ?? '')
    .replace(predicateDash,' ')
    .replace(/((?:не нуж[а-я]+|не требуется) [^.,;!\n]{1,60}?) (?=нуж[енаоы]+ )/giu,'$1, ')
    .replace(/(\b(?:sans|sin) [^.,;:!?\n]{1,125}?) +(?=ni )/giu,
      (all,lead)=>isRefusal(fold(lead)) ? lead+', ' : all)
    .replace(refusalBoundary, ', $1');
  const groups=[[]];
  const addOutsideList=part=>{
    const [first,...rest]=splitClauses(part);
    groups.at(-1).push(first);
    for (const clause of rest) groups.push([clause]);
  };
  let end=0;
  // Keep the surrounding clause so a scoped refusal can inherit its time context.
  for (const match of text.matchAll(toolExclusion)) {
    if (missingTool.test(fold(text.slice(match.index).split(clauseBreak,1)[0]))) continue;
    addOutsideList(text.slice(end,match.index));
    groups.at(-1).push(match[1]);
    end=match.index+match[0].length;
  }
  addOutsideList(text.slice(end));
  return groups.map(parts=>parts.map(s=>s.trim()).filter(Boolean)).filter(parts=>parts.length);
}
export const originalClausesOf = value => originalClauseGroupsOf(value).flat();
export const clausesOf = value => originalClausesOf(fold(value));
export const positiveText = text => clausesOf(text).filter(c => !isRefusal(c)).join(' ');
// Keep both clause and sentence boundaries for cues that must describe the same system.
// Past ideas and healthy systems provide context, not a second order or a lasting veto.
const pastIdea = /(?:^| )(?:сначала|сперва) (?:думали|планировали|хотели)(?![а-я])|\b(?:first (?:considered|thought about)|previously (?:wanted|planned|considered)|dachten (?:zuerst|zunachst) an|avions envisage|avais envisage|(?:j.ai|on a|nous avons) (?:parle|envisage) de|al principio pensamos en)\b/u;
const retention = /(?<![а-я])(?:(?:менять|заменять) (?:[\p{L}\d-]+ ){0,4}не (?:надо|будем|хотим|планируем)|не (?:надо|будем|хотим|планируем) (?:менять|заменять)|оставляем как есть)(?![а-я])|\b(?:wollen wir nichts andern|(?:bleibt|bleiben) unverandert|(?:reste|restent) (?:inchange\w*|comme aujourd.hui)|stays? as (?:it is|they are)|(?:stay|leave) as (?:it is|they are)|se mantiene tal cual)\b/u;
export const preservesSystem = clause => retention.test(clause);
const operatingNormally = [
  /(?:^| )(?:(?:нас|меня) (?:вполне |полностью )?устраива(?:ет|ют)|уже наладил(?:ся|ась|ись|ось))(?![а-я])/u,
  /(?:^| )(?:все (?:уже )?в порядке|проблем нет|все (?:уже )?налажено)(?![а-я])/u,
  /\b(?:(?:works?|runs?) (?:perfectly|correctly|reliably)|(?:is|are) reliable|funktionier\w* (?:schon|bereits) (?:einwandfrei|problemlos)|stellt .{1,60} zuverlassig zu|tourne\w* (?:bien|sans problemes?))\b/u,
  /(?<!не )(?:прекрасно|стабильно|исправно|нормально|хорошо|отлично) работа(?:ет|ют)(?![а-я])/u,
  /^(?:у нас )?(?:нет проблем с |(?:мы )?(?:звонки |заявки |письма )?(?:уже |больше )?не (?:пропускаем|теряем|забываем)(?![а-я]))/u,
  /(?<![а-я])(?:уже настроен[аоы]?|уже (?:есть|работает) и (?:полностью )?устраивает)|(?<!не )работа(?:ет|ют) (?:стабильно|исправно|без сбоев|нормально|хорошо|отлично)|(?<!не )(?<![а-я])исправ(?:ен|на|но|ны)(?![а-я])/u,
  /\b(?:already covers? (?:the|every|all)|(?:is|are|works?|runs?) (?:just )?(?:fine|smoothly|easy enough|as intended))\b/u,
  /\b(?:(?:bleibt|bleiben)$|lauf\w* getrennt|(?:funktionier\w*|lauf\w*) (?:zuverlassig|einwandfrei|problemlos|stabil|ohne probleme))\b/u,
  /\b(?:fonctionn\w* (?:deja )?(?:tres bien|bien|correctement|sans (?:probleme|incident)s?)|reste\w* (?:en service )?tel\w* quel\w*|nous convient|on garde|on continue de)\b/u,
  /\b(?:funcion\w* (?:ya )?bien|(?:lleg\w*|funcion\w*|se recib\w*|se entreg\w*) sin (?:problemas|fallos|incidencias)|ya funcionan|no (?:son|es) el problema|ya (?:la|lo) lleva otro equipo)\b/u,
];
const unchanged = clause => /(?:^| )оста[ею]тся у нас(?![а-я])/u.test(clause) || operatingNormally.some(pattern=>pattern.test(clause));
const continuingWork = /\b(?:seguiremos|continuaremos) .{1,78}(?:a mano|manualmente|de forma manual)\b/u;
const absenceOfFault = /без (?:проблем|сбоев)|\b(?:without (?:problems|issues)|ohne (?:probleme|storungen)|sans (?:problemes?|incidents?)|sin (?:problemas|fallos|incidencias))\b/gu;
const installedDeclaration = /(?<![а-я])(?:у нас (?:уже )?есть|работаем (?:в|с)|пользуемся) |\b(?:already (?:have|has|use|uses|installed|in place|in use)|(?:we|our team) (?:currently )?(?:has|have|uses|use)|(?:haben|nutzen|verwenden) bereits|(?:avons|utilisons|utilise) deja|ya (?:tenemos|usamos|usa))\b/u;
const explicitAction = /(?:нуж[енаоы]+|требуется|просим|(?<!не )(?:надо|хотим)|настроить|подключить|проверить|улучшить|не работ[а-я]*)(?![а-я])|\b(?:need|want|must|require|configure|brauchen|mussen|mochten|wollen wir (?!nichts)|besoin|voulons|voudr\w*|il (?:nous )?faut|necesit\w+|queremos|quiero)\b/u;
// A deferred workstream is context for this turn. A later explicit request can bring it back.
const deferred = [
  /(?:^| )(?:откладываем|отложим|оставим на потом|переносим на (?:потом|следующ[а-я]*))(?![а-я])/u,
  /\b(?:can wait (?:until|till|for)|erst im nachsten (?:jahr|quartal|monat)|dejamos .{1,90} para (?:el ano que viene|mas adelante|despues))\b/u,
  /(?:^| )(?:отложили|отложен[аоы]?|перенесли на (?:потом|следующий этап)|оставили на потом)(?![а-я])/u,
  /\b(?:postponed|deferred|on hold|in a later phase|save .{1,50} for later)\b/u,
  /\b(?:verschoben|zuruckgestellt|erst (?:fur|ab|im) .{1,44} (?:ein)?geplant|fur spater (?:vorgesehen|geplant)|(?:schieb\w*|verschieb\w*) .{1,40}auf spater)\b/u,
  /\b(?:(?:est|sont) reporte\w*|reporte\w* a plus tard|remis\w* a plus tard|prevu\w* pour plus tard|(?:viendr|ser)\w* (?:pour )?plus tard|attendr(?:a|ont))\b/u,
  /\b(?:se deja\w* para|aplazad\w*|pospuest\w*|queda para despues|previst\w* para mas adelante)\b/u,
];
// A delayed customer order or missed delivery is a problem, not a postponed project.
const delaySymptom = /\b(?:because|due to|orders?|appointments?|deliveries|standi[gk]|immer wieder|liefertermine?|por errores?|pedidos|entregas|en raison de|a cause de|commandes|livraisons)\b|(?:постоянно|каждый раз|из-за|заказы|поставки) /u;
const deferredWork = clause => deferred.some(pattern=>pattern.test(clause)) && !delaySymptom.test(clause);
export const isDeferred = clause => !explicitAction.test(clause) && deferredWork(clause);
const actionOrProblem = /(?:теря|пропуск|упуск|не успева|сверя|настро|хоч|приходится|плохо работа)[а-я]*|\b(?:needs?|please|miss|lose|losing|missing|verpass\w*|verlier\w*|mocht\w*|perdons|manquons|il faut|perdemos|necesit\w*|queremos|buscamos|souhait\w*)\b/u;
const failure = /не работа|не доход|сбо[йия]|с перебоями|проблем[а-я]*|(?<![а-я])(?:пропада|обрыва|прерыва|зависа|отвалива|сбоит)[а-я]*|\b(?:fails?|broken|problem\w*|issues?|trouble|doesn.t work|unstable|disconnect\w*|drops? out|cuts? out|storung|en panne|no funciona)\b/u;
const focusedRequest = /^(?:(?:теперь )?(?:только|лишь)|(?:now )?only|nur|uniquement|solo)(?=\s)/u;
export const focusesRequest = clause => focusedRequest.test(clause);
const activePredicate = clause => explicitAction.test(clause) || actionOrProblem.test(clause) || failure.test(clause) || focusesRequest(clause);
export const presentContext = clause => installedDeclaration.test(clause) && !activePredicate(clause.replace(absenceOfFault,' '));
export const contextOnly = clause => pastIdea.test(clause) || unchanged(clause) || continuingWork.test(clause) || preservesSystem(clause) || isDeferred(clause) ||
  (!activePredicate(clause) && (shopSetting.test(clause) || shopDescription.test(clause))) || presentContext(clause);
export const clauseRole = clause => isRefusal(clause) ? 'refusal' : contextOnly(clause) ? 'background' : 'active';
const coordination = /\s+(?:as well as|along with|aussi bien que|ainsi que|ebenso wie|sowie|ademas de|junto con|а также|а ещ[её]|плюс|plus|и|and|while|und|et|y)\s+/giu;
export const coordinatedParts = clause => clause.split(coordination);
function separateScope(left, right) {
  // A list of nouns can share one predicate, as in "CRM and the website are out of scope".
  // Only form a new group when the left side already contains its own request or issue.
  const scope=clause=>clauseRole(clause)!=='active';
  return (activePredicate(left) && scope(right)) || (scope(left) && activePredicate(right));
}
// Split only after a complete predicate. "Mailboxes and delivery work fine" has one subject list.
function splitAfterContext(part) {
  const segments=[];
  let start=0;
  for (const link of part.matchAll(coordination)) {
    const before=part.slice(start,link.index), left=fold(before);
    const right=fold(part.slice(link.index+link[0].length));
    if ((contextOnly(left) && isRefusal(right)) || separateScope(left,right)) {
      segments.push(before);
      start=link.index+link[0].length;
    }
  }
  segments.push(part.slice(start));
  return segments;
}
export function requestScope(text) {
  const sentences=fold(text).split(/(?<!\d)\.|\.(?!\d)|[!?\n]+/u).map(sentence=>
    originalClausesOf(sentence).map(clause=>({clause,role:clauseRole(clause)})));
  const pick=accept=>sentences.map(parts=>parts.filter(accept).map(part=>part.clause)).filter(parts=>parts.length);
  const active=({role})=>role==='active';
  return {
    clauses:sentences.flat(),
    groups:pick(active),
    withPresent:pick(part=>active(part) || (part.role==='background' && presentContext(part.clause))),
    retained:pick(part=>part.role==='background' && preservesSystem(part.clause)).flat(),
  };
}
export const positiveClauseGroups = (text,{includePresent=false}={}) => requestScope(text)[includePresent?'withPresent':'groups'];
export const positiveSentences = text => positiveClauseGroups(text).map(clauses=>clauses.join(' ')).join('. ');
export const diagnoseRequest = text => diagnose(positiveSentences(text));
export const noiseOnly=text=>!/\p{L}/u.test(text) && !/\d/.test(text) || /^([\p{L}\d])\1{4,}$/iu.test(text.trim()) ||
  /^(?:qwerty|asdf|asdfgh|йцукен|фыва|фывапр|test|тест|hallo test|bla bla)[ .!?]*$/i.test(fold(text));
