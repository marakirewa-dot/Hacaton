@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || goto failed
title Связка - локальное демо
echo Запускаем демо «Связки»...
node -e "require('node:sqlite');const [m,n]=process.versions.node.split('.').map(Number);process.exit(m>22 || m===22 && n>=13 ? 0 : 1)" >nul 2>&1
if errorlevel 1 goto portable
where npm.cmd >nul 2>&1
if not errorlevel 1 goto ready

:portable
set "arch=x64"
set "sha=e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" (
  set "arch=arm64"
  set "sha=b3cc74a295b39d4f273271e96f58c06dd2b35757ca12abec64c7d0598b434f14"
)
set "runtime=node-v24.22.3-win-%arch%"
set "PATH=%CD%\.local\%runtime%;%PATH%"
if exist ".local\%runtime%\.ready" if exist ".local\%runtime%\node.exe" if exist ".local\%runtime%\npm.cmd" goto ready
echo Загружаем Node.js с nodejs.org в папку проекта. Установка в систему не нужна.
if not exist ".local" mkdir ".local" || goto failed
curl.exe -fSL --retry 2 -o ".local\node.zip" "https://nodejs.org/dist/v24.22.3/%runtime%.zip" || goto failed
certutil.exe -hashfile ".local\node.zip" SHA256 | findstr.exe /i /x "%sha%" >nul || goto failed
tar.exe -xf ".local\node.zip" -C ".local" || goto failed
del ".local\node.zip"
echo OK>".local\%runtime%\.ready"

:ready
node scripts\start-demo.mjs %*
if not errorlevel 1 exit /b 0
:failed
echo Не удалось открыть демо. Распакуйте весь ZIP в доступную для записи папку.
echo Проверьте доступ к nodejs.org и registry.npmjs.org. Подробности в README.md.
pause
exit /b 1
