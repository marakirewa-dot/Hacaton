// Standalone loopback sandbox. No production config, disk database or outgoing mail.
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {createApp} from '../server.mjs';

const automatic=process.argv.includes('--manager');
const ai=automatic&&process.argv.includes('--auto-ai')&&!process.argv.includes('--offline')
  ? (await import('./demo-ai.mjs')).demoAI() : {AI_OFFLINE:'1'};
const env={...ai,DEAL_DEMO:'1',DEAL_AI_MANAGER:automatic?'1':'0',ADMIN_PASSWORD:randomBytes(16).toString('hex'),
  MAILBOX_ADDRESS:'info@rtyujbvb.ru',MAILBOX_KEY:randomBytes(32).toString('hex')};
const mailboxTransport=Object.assign(()=>({
    async verify(){},
    async list(){return {total:0,letters:[]};},
    async send(message){
      const links=message.text?.match(/https:\/\/rtyujbvb\.ru\/(?:manager|deal-sign)#access=[\w-]+/g)||[];
      if(!automatic)for(const link of links)console.log('Локальное приглашение',link.replace('https://rtyujbvb.ru',origin));
      return {accepted:true,saved:true};
    }
  }),{simulated:true});
const app=createApp({env,dbPath:':memory:',smtp:null,mailboxTransport,
  registrationSender:async (_,code)=>console.log('Учебный код регистрации',code)
});
app.listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
async function post(path,body,cookie=''){
  const r=await fetch(origin+'/api/'+path,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok)throw Error('Ошибка запуска демо '+r.status);
  return r.headers.get('set-cookie')?.split(';')[0];
}
try{
  const cookie=await post('account/login',{email:'admin',password:env.ADMIN_PASSWORD});
  await post('admin/mail/connect',{provider:'regru',password:'local-simulation'},cookie);
  console.log('Локальное демо. Все данные исчезнут при остановке. Письма и платежи имитируются.');
  console.log('Заказчик',origin);
  if(automatic){
    if(ai.AI_OFFLINE==='0')console.log('Yandex AI Studio настроена. Сообщения и ТЗ обрабатываются в облаке. Остановка Ctrl+C.');
    else {
      console.log('Менеджер работает по локальному каталогу. Подписи учебные. Для остановки нажмите Ctrl+C.');
      console.log('Выберите «Теряем заявки» и следуйте золотой рамке до учебного договора.');
    }
    if(process.argv.includes('--open')){
      const url=origin+'/?via=test#chat';
      const opener={win32:'explorer.exe',darwin:'open',linux:'xdg-open'}[process.platform];
      if(opener)execFile(opener,[url],{windowsHide:true},err=>{
        if(err&&process.platform!=='win32')console.log('Откройте в браузере',url);
      });
    }
  }else{
    console.log('Администратор',origin+'/#login','логин admin, временный пароль',env.ADMIN_PASSWORD);
    console.log('После отправки ТЗ ссылка для менеджера появится здесь. Для остановки нажмите Ctrl+C.');
  }
} catch(e){app.close();throw e}
