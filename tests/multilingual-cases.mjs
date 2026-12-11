// Expected service, allowed lead company (* for any proven match, - for none), then RU, EN, DE, FR, ES.
export const cases = `mail,m10|Долго ищем нужное письмо в почте|We spend too long searching for emails|Wir brauchen zu lange um E-Mails zu finden|Nous perdons du temps à retrouver des courriels|Necesitamos encontrar correos más rápido
mailServer,m2|Письма не доходят до почтового ящика|Our emails do not arrive|Unsere E-Mails kommen nicht an|Nos courriels n’arrivent pas|Nuestros correos no llegan
mailRouting,-|Письма доходят, нужна общая очередь писем и ответственные|We need a shared queue to assign incoming emails|Wir brauchen eine Warteschlange zum Zuweisen von E-Mails|Nous voulons une file d’attente pour attribuer les courriels|Necesitamos una cola de correos para asignar responsables
pbx,-|Настроить АТС, пропадают входящие звонки|We need to fix the PBX for incoming calls|Wir müssen die Telefonanlage für Anrufe reparieren|Nous devons réparer le standard téléphonique|Necesitamos reparar la centralita de llamadas
mes,m4|Нужна MES система для управления выпуском в цехе|We need a manufacturing execution system|Wir brauchen ein MES System für die Fertigung|Nous voulons un système MES pour la production|Queremos un sistema MES de producción
stock,m10|Автоматизировать учёт товаров на складе|We want to automate inventory management|Wir wollen den Lagerbestand automatisieren|Nous voulons automatiser la gestion des stocks|Queremos automatizar el control de inventario
documents,m10|Долго согласуем договоры с клиентами|We need faster contract approval|Wir brauchen eine Freigabe für Verträge|Nous devons accélérer la validation des contrats|Necesitamos agilizar la aprobación de contratos
voice,m3|Пропускаем звонки клиентов|We miss customer calls|Wir verpassen Anrufe von Kunden|Nous manquons des appels de clients|Perdemos llamadas de clientes
crm,m15|Теряем заявки клиентов|We keep losing sales leads|Wir verlieren Kundenanfragen|Nous perdons des prospects|Perdemos clientes potenciales
knowledge,m11|Ответы по базе знаний компании|We need a knowledge base for support|Wir brauchen eine Wissensdatenbank|Nous voulons une base de connaissances|Queremos una base de conocimientos
web,*|Нам нужен сайт для клиентов|We need a customer website|Wir brauchen eine Webseite|Nous avons besoin d’un site internet|Necesitamos una página web
catalog,m17|Интеграция каталогов поставщиков|We need to integrate supplier catalogs|Wir wollen Lieferantenkataloge importieren|Nous devons intégrer les catalogues fournisseurs|Necesitamos integrar catálogos de proveedores
mobile,dk-alpa|Хотим мобильное приложение для магазина|We need a mobile app for our store|Wir brauchen eine mobile App für unseren Laden|Nous voulons une application mobile pour notre magasin|Queremos una aplicación móvil para nuestra tienda
learning,m1|Нужно обучение сотрудников|We need employee training|Wir brauchen Schulungen für Mitarbeiter|Nous voulons une formation du personnel|Necesitamos formación para empleados
hiring,*|Хотим автоматизировать подбор персонала|We need help hiring employees|Wir brauchen Hilfe bei der Personalbeschaffung|Nous voulons simplifier le recrutement|Queremos mejorar la selección de personal
security,m2|Нужна защита персональных данных|We need data protection|Wir brauchen Hilfe beim Datenschutz|Nous avons besoin de protection des données|Necesitamos protección de datos
factory,m4|Автоматизация производственной линии|We need industrial automation|Wir möchten die Produktionslinie automatisieren|Nous voulons automatiser une ligne de production|Necesitamos automatizar la línea de producción
power,m13|Контроль состояния энергосети|We need to monitor the power grid|Wir wollen das Stromnetz überwachen|Nous voulons surveiller le réseau électrique|Necesitamos supervisar la red eléctrica
fleet,m5|Нужен мониторинг автопарка|We need GPS fleet tracking|Wir möchten unseren Fuhrpark überwachen|Nous voulons suivre notre flotte|Necesitamos controlar nuestra flota
delivery,dk-alpa|Нужна автоматизация доставки курьерами|We need help with courier routes|Wir brauchen eine Lösung für unseren Kurierdienst|Nous voulons suivre nos livreurs|Queremos gestionar las rutas de reparto
bim,*|Проектирование зданий с BIM|We need BIM building design|Wir brauchen BIM für die Gebäudeplanung|Nous avons besoin du BIM pour nos projets|Necesitamos BIM para nuestros edificios
building,m7|Автоматизация освещения в здании|We need automated lighting|Wir wollen die Beleuchtung automatisieren|Nous voulons automatiser l’éclairage|Queremos automatizar la iluminación
video,*|Нужно видеонаблюдение в офисе|We need video surveillance|Wir brauchen Videoüberwachung|Nous avons besoin de vidéosurveillance|Necesitamos videovigilancia
network,*|Плохой вай фай в офисе|We need better Wi Fi for the office|Wir brauchen besseres WLAN im Büro|Nous voulons améliorer le Wi-Fi au bureau|Queremos mejorar la red wifi
servers,*|Требуется обслуживание серверов|We need server maintenance|Wir brauchen Wartung für unsere Server|Nous voulons entretenir nos serveurs|Necesitamos mantenimiento de servidores
housing,*|Расчёты и квитанции для жителей|We need utility billing|Wir brauchen eine Nebenkostenabrechnung|Nous voulons calculer les charges locatives|Necesitamos facturación de servicios públicos
charging,m9|Подключить зарядные станции|We need charging stations|Wir brauchen Ladestationen|Nous cherchons des bornes de recharge|Necesitamos estaciones de carga
queue,m12|Электронная очередь посетителей в МФЦ|We need a visitor queue management system|Wir wollen eine Warteschlange für Besucher|Nous voulons une file d’attente pour les visiteurs|Necesitamos una cola de clientes
hardware,m18|Контрактное производство электроники|We need electronics manufacturing|Wir brauchen Elektronikfertigung|Nous voulons une fabrication électronique|Necesitamos fabricación de electrónica
outsourcing,dk-ssbs|Нужен ИТ аутсорсинг|We need IT outsourcing|Wir brauchen IT Support|Nous avons besoin de support informatique|Necesitamos soporte informático
clarify,-|У нас теряются письма|We keep losing emails|Unsere E-Mails gehen verloren|Nous perdons des courriels|Se pierden los correos
mail,m10|Сотрудники не успевают читать почту|Our employees have no time to read emails|Wir haben keine Zeit E-Mails zu lesen|Nous n’avons pas le temps de lire nos courriels|No tenemos tiempo para leer el correo
mailServer,m2|Письма попадают в спам|Our emails go to spam|Unsere E-Mails landen im Spam|Nos courriels arrivent dans le spam|Los correos van al spam
mailRouting,-|Сотрудники забывают отвечать на письма|Our customer emails go unanswered|Unsere E-Mails bleiben unbeantwortet|Nos courriels restent sans réponse|Nuestros correos quedan sin respuesta
voice,m3|Нужен голосовой помощник для записи клиентов|We want a voice assistant for booking appointments|Wir brauchen einen Sprachassistenten für Termine|Nous voulons un assistant vocal pour les rendez-vous|Queremos un asistente de voz para citas
stock,m10|Сверяем остатки вручную|We count warehouse stock by hand|Wir machen die Inventur von Hand|Nous faisons notre inventaire à la main|Contamos las existencias a mano
crm,m15|Нужна CRM для учёта заявок|We need a CRM for our sales team|Wir brauchen eine CRM Lösung|Nous avons besoin d’un CRM|Necesitamos un CRM para la empresa
mail,m11|Нужен поиск писем без 1С|We need to search emails without 1C|Wir wollen E-Mails ohne 1C durchsuchen|Nous voulons retrouver nos courriels sans 1C|Necesitamos buscar correos sin 1C
stock,m10|Не нужна CRM, нужен учёт товаров|We do not need CRM but we need inventory|Wir brauchen kein CRM sondern Lagerverwaltung|Nous ne voulons pas de CRM mais un inventaire|No necesitamos CRM pero queremos inventario
noise,-|?!🌧️|...???|💫!!|!!!|§§§`.split('\n').map(line=>line.split('|'));
