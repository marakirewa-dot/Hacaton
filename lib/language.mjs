// Match a folded copy only. The original, redacted wording stays in the brief.
export const languages = ['ru','en','de','fr','es'];
export const validLanguage = code => languages.includes(code);
export function fold(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replaceAll('ё','е')
    .replace(/[à-ž]/gu, c=>c==='ß'?'ss':c==='œ'?'oe':c.normalize('NFD').replace(/\p{M}/gu,''))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').replace(/[’‘]/g,"'")
    .replace(/\be[\s‐‑–-]?mails?\b/g,'email').replace(/\bwi[ -]?fi\b/g,'wifi')
    .replace(/\bc[ .-]+r[ .-]+m\b|си[ -]?эр[ -]?эм|цэ эр эм/g,'crm')
    .replace(/\bg[ .-]+p[ .-]+s\b|джи пи эс/g,'gps').replace(/\bp[ .-]+b[ .-]+x\b/g,'pbx')
    .replace(/один (?:эс|с)(?=$|\s|,)|1c/g,'1с').replace(/\bweb[ -]site/g,'website')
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

export const intlIntent = {
 stock:/\b(?:stock(?:s|take|taking| levels?)?|inventor(?:y|ies)|warehouse|inventaire|inventur|lager\w*|warenbestand|bestande|inventario|existencias|almacen\w*|mercancias|entrepot\w*)\b/,
 documents:/\b(?:contracts?|contrats?|contratos?|vertrag\w*|vertrage|dokumenten\w*|document (?:approval|management)|(?:approval|approve|approbation|aprobacion|valida\w+|aprobar|genehmigung|freigabe).{0,26}(?:document|dokument)|dokument\w*.{0,15}freigabe)\b/,
 voice:/\b(?:calls?|callers?|voice (?:bot|assistant)|phone bookings?|anrufe?\w*|telefonisch\w*|telefonassistent\w*|sprachassistent\w*|appels?|assistant vocal|llamadas?|asistente de voz|citas por telefono|answer the phone|nobody picks up|telephone bookings?)\b/,
 crm:/\b(?:crm|leads?|customer inquir\w+|sales funnel|kundenanfragen|vertriebspipeline|demandes (?:de |des )?clients|prospects?|solicitudes (?:de )?clientes|clientes potenciales|embudo de ventas)\b/,
 knowledge:/\b(?:chat ?bots?|faq|knowledge base|same questions|frequently asked|wissensdatenbank|haufig\w* fragen|gleichen fragen|base (?:de |des )?(?:connaissances|conocimientos?)|questions (?:frequentes|repetitives)|preguntas frecuentes|semantic search)\b/,
 web:/\b(?:website\w*|web development|online (?:store|shop)|customer portal|webseite\w*|internetseite\w*|onlineshop|kundenportal|site (?:web|internet)|boutique en ligne|espace client|(?:pagina|sitio) web|tienda (?:en linea|online)|portal (?:del? |para )?clientes?)\b/,
 catalog:/\b(?:(?:product|supplier) catalog\w*|integr\w*.{0,24}(?:catalog\w*|katalog\w*)|lieferantenkatalog\w*|catalog\w*.{0,18}(?:fournisseur\w*|proveedor\w*))\b/,
 mobile:/\b(?:mobile (?:app\w*|anwendung)|smartphone app|handy app|application mobile|aplicacion movil|app movil|android|ios)\b/,
 learning:/\b(?:training|train (?:our |the )?(?:team|staff|employees)|mitarbeiterschulung\w*|schulung\w*|mitarbeiter.{0,15}schulen|formation (?:de|du|des|pour|en)|former (?:nos|les|le)|(?:formacion|capacitacion|capacitar).{0,20}(?:personal|empleados|equipo)|lms)\b/,
 hiring:/\b(?:hiring|recruit\w*|hire staff|personalbeschaffung|mitarbeiter einstellen|recrutement|embauche|contratacion de personal|seleccion de personal)\b/,
 security:/\b(?:data protection|cyber ?security|protect.{0,12}data|datenschutz|informationssicherheit|cybersicherheit|protection des donnees|cybersecurite|proteccion de datos|ciberseguridad)\b/,
 factory:/\b(?:production line\w*|industrial automation|produktionslinie\w*|industrieautomation|ligne\w* de production|automatisation industrielle|linea\w* de produccion|automatizacion industrial|plc)\b/,
 power:/\b(?:power grid|electric\w* grid|stromnetz\w*|reseau electrique|red electrica)\b/,
 fleet:/\b(?:gps|fleet|vehicle tracking|fuhrpark\w*|fahrzeugortung|flotte\w*|flota\w*|seguimiento de vehiculos)\b/,
 delivery:/\b(?:couriers?|delivery routes?|parcel delivery|kurier\w*|lieferdienst\w*|livreurs?|tournees de livraison|repartidores?|rutas de reparto|entrega de paquetes)\b/,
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

const hasMail=/почт(?:а|е|у|ой|ы|ою)(?![а-я])|почтов[а-я]+ (?:ящик|сервер|клиент)|пис(?:ьм(?:ами|ах|ам|ом|[аоесу])|ем)(?![а-я])|входящ[а-я]* (?:сообщени|корреспонденц)|\b(?:email\w*|mails?|inbox|mailboxes?|postfach\w*|mailbox|boite (?:de reception|mail)|courriels?|courrier electronique|correos?|bandeja de entrada|mensajes de correo)\b/u;
const mailDelivery=/не (?:доход|приход|доставл)|не получаем|нет доставки|проблем.{0,15}доставк|недостав|попада.{0,14}спам|сбо.{0,12}достав|почтов.{0,8}сервер|smtp|bounce|spam|(?:never|not|don.t|doesn.t|aren.t|isn.t|fail).{0,18}(?:arriv|receiv|deliver)|not getting|(?:email|mail) server|mail delivery|nicht an(?:kommen)?\b|nicht (?:zugestellt|ankomm|bekomm)|zuschick|zustellung|mailserver|(?:n.arriv|ne (?:sont|recoi)|non rec|indesirable|serveur (?:de messagerie|mail))|no (?:lleg|recib|se entreg)|servidor de correo|correo no deseado/;
const workflow=/ответственн|сотрудник.{0,12}для ответа|(?:общ|един).{0,12}очеред|распредел.{0,20}(?:пис|сотруд)|забыва.{0,16}отве|без ответ|назнач.{0,22}(?:сотрудник|исполнител)|контрол.{0,16}ответ|срок.{0,9}ответ|автоматич.{0,12}ответ|классифицир|assign|shared queue|unanswered|forget.{0,14}reply|response time|auto.?repl|klassifiz|zuweis|warteschlange|unbeantwortet|zustandig|repartir|attribu|sans reponse|file d.attente|oublie.{0,16}repond|sin responder|sin respuesta|asignar|responsable|clasific|cola (?:de|compartida)|\bsla\b/;
const search=/поиск|найти|находи|искать|ищ[еу]|старую переписк|search|find|look up|such\w*|finden|retrouv|recherch|cherch|buscar|encontrar|busqueda/;
const mailWork=/\bread(?:ing)?\b|\bsort|triag|process|summari|organize|lesen|bearbeit|sortier|zusammenfass|lire|lisons|trier|tri des|traiter|resumer|leer|clasificar|organizar|ordenar|resumir|обработ|разбор|разобрать|чита|сортир|разбирать|сводк|просматри|резюмир/;
export function diagnose(value) {
  const s=fold(value).replace(/\[(почта|ключ|телефон)\]/g,'');
  const mail=hasMail.test(s) && !/почт[а-я]* россии|почтов[а-я]* (?:отправлени|перевод|отделени)|заказн[а-я]* письм|рассылк|фишинг|(?:пришл|отправ|вышл|скин|напиш).{0,24}на (?:мою |электронную )?почту|(?:send|contact|write|enviar|envoyer|schicken).{0,25}\b(?:by|via|par|por|per) email\b/.test(s);
  const pbx=/(?:^|[^а-я])(?:атс|ип атс)(?![а-я])|\bpbx\b|telefonanlage|standard telephonique|centralita|ip телефони|сбои связи/.test(s) &&
    !/голосов|запис.{0,10}клиент|бот|voice (?:bot|assistant)|sprachassistent|assistant vocal|asistente de voz/.test(s);
  const mes=/\bmes\b/.test(s)&&(/^mes$/i.test(String(value).trim())||/цех|производ|manufactur|production|produccion|fabrica|fertigung|mes[- ](?:систем|system|software)/.test(s))||/manufacturing execution system/.test(s);
  let kind='';
  if (mail) {
    if (workflow.test(s)) kind='mailRouting';
    else if (mailDelivery.test(s)) kind='mailServer';
    else if (search.test(s)||mailWork.test(s)) kind='mail';
    else if (/теря|пропад|не могу понять|lost|losing|missing|disappear|verlor|verlier|verschwinden|perd|disparaiss|perdemos|pierden|проблем|problem|probl[eè]me/.test(s) ||
      /^(?:email|почта|письма|почта клиент[а-я]*|courriels?|correos?|mails?)\s*[.!?]*$/.test(s)) kind='unclearMail';
  }
  return {mail,kind,pbx,mes};
}

export const negative=/(?:^|[\s,])(?:не (?:нуж[еннаоы]+|требуется|интересует|хотим|хочу)|отказ(?:ываемся|ались) от|без (?:crm|црм|чат|сайт|звон|почт)|(?:don.t|do not|doesn.t|not) (?:need|want)|no need for|without (?:a )?(?:crm|website|chatbot)|kein(?:e|en)?\s(?!zeit|moglichkeit|uberblick)|brauchen.{0,20}nicht|ne (?:veux|voulons|souhaite).{0,12}pas|pas (?:de|besoin)|no (?:necesit|querem|quiero)|sin (?:crm|chatbot))/;
export const clausesOf=value=>fold(value).replace(/(не нуж[а-я]+ [^.,;!\n]{1,60}?) (?=нуж[еаын])/g,'$1, ').split(/[.!?;,\n]|\s+(?:но|зато|а нужен|а нужна|а нужны|but|instead|aber|sondern|mais|mais plutot|pero|sino)\s+/).filter(Boolean);
export const noiseOnly=text=>!/\p{L}/u.test(text) && !/\d/.test(text) || /^([\p{L}\d])\1{4,}$/iu.test(text.trim()) ||
  /^(?:qwerty|asdf|asdfgh|йцукен|фыва|фывапр|test|тест|hallo test|bla bla)[ .!?]*$/i.test(fold(text));
