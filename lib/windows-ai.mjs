import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

// Only the loopback launch on the configured Windows account may use its local credential.
// Deployments and tests supply their own environment.
export function withLocalAI(env) {
  const file = new URL('../.local/ai-studio.json', import.meta.url);
  if (process.platform !== 'win32' || env.YANDEX_API_KEY?.trim() || env.AI_OFFLINE === '1' ||
      !['127.0.0.1', 'localhost', '::1'].includes(env.HOST || '127.0.0.1') || !existsSync(file)) return env;
  try {
    const config = JSON.parse(readFileSync(file, 'utf8'));
    if (!/^[a-z0-9]{20}$/.test(config.folder)) throw Error('folder');
    const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const read = "$ErrorActionPreference='Stop'; $p=Join-Path $env:LOCALAPPDATA 'KodVnedreniya\\aistudio.dpapi'; " +
      "$s=ConvertTo-SecureString (Get-Content -LiteralPath $p -Raw); " +
      "[Console]::Write([Net.NetworkCredential]::new('', $s).Password)";
    const childEnv = {...process.env};
    // Let Windows PowerShell locate its own DPAPI module even when started from PowerShell 7.
    for (const name of Object.keys(childEnv)) if (name.toLowerCase() === 'psmodulepath') delete childEnv[name];
    const key = execFileSync(shell, ['-NoLogo','-NoProfile','-NonInteractive','-Command',read], {
      env:childEnv,
      windowsHide:true, encoding:'utf8', stdio:['ignore','pipe','ignore'], timeout:8000,
    }).trim();
    if (!key || /\s/.test(key)) throw Error('credential');
    return {...env, YANDEX_FOLDER_ID:config.folder, YANDEX_API_KEY:key, YANDEX_SKILLS:JSON.stringify(config.skills)};
  } catch {
    console.warn('Локальные настройки AI Studio недоступны. Используются правила подбора.');
    return env;
  }
}
