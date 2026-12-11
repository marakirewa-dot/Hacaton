@echo off
setlocal
cd /d "%~dp0"
node --env-file-if-exists=.env start-local.mjs
if errorlevel 1 pause
