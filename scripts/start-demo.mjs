import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const [major,minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error('Для демо нужен Node.js 22.13+ с node:sqlite. Рекомендуем Node.js 24.');
  process.exit(1);
}

// Reuse a matching install, including development checkouts, on offline restarts.
const lock = JSON.parse(readFileSync('package-lock.json','utf8'));
function installed() {
  try {
    const current = JSON.parse(readFileSync('node_modules/.package-lock.json','utf8'));
    return Object.entries(lock.packages).every(([dir,pkg]) =>
      !dir || pkg.dev || pkg.optional ||
      (current.packages[dir]?.integrity === pkg.integrity && existsSync(dir+'/package.json')));
  } catch {
    return false;
  }
}
if (!installed()) {
  console.log('Готовим зависимости из package-lock.json. При первом запуске нужен интернет.');
  const args = ['ci','--ignore-scripts','--no-audit','--no-fund'];
  const result = process.platform === 'win32'
    ? spawnSync('cmd.exe',['/d','/c','npm.cmd',...args],{stdio:'inherit'})
    : spawnSync('npm',args,{stdio:'inherit'});
  if (result.status !== 0) {
    console.error('Проверьте установку npm и доступ к registry.npmjs.org. Затем запустите демо ещё раз.');
    process.exit(1);
  }
}
process.argv.push('--manager');
if (!process.argv.includes('--offline')) process.argv.push('--auto-ai');
if (!process.argv.includes('--no-open')) process.argv.push('--open');
await import('./demo-deals.mjs');
