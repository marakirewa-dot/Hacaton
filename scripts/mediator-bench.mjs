import {withLocalAI} from '../lib/windows-ai.mjs';
import {infer} from '../lib/mediator-agent.mjs';

export const cases=[
  {name:'quote',recent:['А за сколько вы сможете внедрить голосового помощника?','За 150 тысяч рублей, примерно за три недели.','Если включите интеграцию с CRM, то меня устраивает.','Договорились.'],wish:['1.price','1.duration','2.scope']},
  {name:'extra',recent:['Включим CRM в общую стоимость.','А сколько в месяц?','Ежемесячное обслуживание — 12 000 рублей.','А подключение телефонии оплачивается отдельно?'],side:1,wish:['0.scope','2.running']},
  {name:'conflict',current:{price:'150 тысяч рублей',scope:'Включим CRM'},recent:['Интеграция теперь стоит дополнительно 30 тысяч рублей.','Я с доплатой не согласен.'],side:1,wish:['0.scope','1.price']},
  {name:'quiet',recent:['Доброе утро!','Привет!','А за 250 тысяч сможете?','Пока не готов это обещать.'],wish:[]},
  {name:'acceptance',recent:['Мне главное, чтобы всё работало нормально.','Проверим на повторном звонке, что нет дубликата в расписании.','Аванс 30%, остаток после приёмки.'],wish:['1.acceptance','2.payment']},
  {name:'negation',recent:['Нет, предоплату не согласовывали.','Тогда сдадим за 15 рабочих дней вместо месяца.','@Связка, что проверить при запуске?'],wish:['0.payment','1.duration']},
  {name:'private',task:'explain',side:'client',selected:{ref:1,side:'manager',text:'Понадобятся SIP-транк, STT/TTS и webhook.'}},
];
const e=withLocalAI(process.env);
if(!e.YANDEX_API_KEY||!e.YANDEX_FOLDER_ID)throw Error('Нужны настройки AI Studio');
for(const model of (process.argv.length>2?process.argv.slice(2):['deepseek-v4.1-flash','aliceai-llm','qwen3.6-35b-a3b'])){
  for(const c of cases){
    const t=Date.now();
    const input={task:c.task||'review',brief:'Голосовой помощник записывает пациентов в клинику по телефону.',current:c.current||{},earlier:[],
      recent:c.recent?.map((text,ref)=>({ref,text,side:(ref+(c.side||0))%2?'manager':'client'})),selected:c.selected,side:c.task?c.side:undefined};
    try{
      const data=await infer(input,{settings:{model,key:e.YANDEX_API_KEY,folder:e.YANDEX_FOLDER_ID},fetcher:fetch,timeout:14000});
      const found=data.points?.map(p=>p.ref+'.'+p.topic)||[];
      console.log(JSON.stringify({model,name:c.name,ms:Date.now()-t,missing:c.wish?.filter(p=>!found.includes(p)),extra:found.filter(p=>!c.wish.includes(p)),...data}));
    }catch(error){console.log(JSON.stringify({model,name:c.name,ms:Date.now()-t,error:error.message.slice(0,55)}))}
  }
}
