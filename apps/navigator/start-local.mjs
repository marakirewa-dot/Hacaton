import {execFile} from 'node:child_process';
import {createApp} from './server.mjs';
import {withLocalAI} from './lib/windows-ai.mjs';

const host = '127.0.0.1';
const port = 4173;
const url = 'http://' + host + ':' + port + '/';
const open = () => {
  console.log('Код внедрения · ' + url);
  if (process.platform === 'win32') execFile('explorer.exe', [url], {windowsHide:true}, () => {});
};

// Reuse the local instance when the user launches the shortcut a second time.
let running = false;
try {
  const response = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(1800)});
  running = response.ok && (await response.text()).includes('Навигатор решений · Код внедрения');
} catch { /* Start below when the local port is free. */ }
if (running) open();
else {
  const server = createApp({env:withLocalAI({...process.env, HOST:host})});
  server.once('error', () => {
    console.error('Не удалось запустить помощника. Проверьте, свободен ли порт 4173.');
    server.close();
    process.exitCode = 1;
  });
  server.listen(port, host, open);
}
