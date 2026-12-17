@echo off
cd /d "%~dp0"
echo Iniciando Browser NC en modo Debug (Consola Visible)...
".\node_modules\electron\dist\electron.exe" . --enable-logging
pause
