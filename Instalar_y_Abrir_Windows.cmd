@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Instalador y Lanzador Universal — Browser NC (Windows)

if not exist ".\node_modules\electron\dist\electron.exe" (
    echo ============================================================
    echo   Configurando Browser NC por primera vez en esta PC...
    echo ============================================================
    where npm >nul 2>nul
    if %errorlevel% neq 0 (
        echo [!] Node.js no detectado. Instalando Node.js LTS automaticamente via winget...
        winget install OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
        set "PATH=%PATH%;C:\Program Files\nodejs"
    )
    echo [*] Descargando motor Chromium/Electron para esta PC...
    call npm install
)

:: Crear o actualizar el acceso directo con la ruta real de ESTA PC y en su Escritorio
powershell -NoProfile -ExecutionPolicy Bypass -Command "$dir = (Get-Location).Path; $ico = Join-Path $dir 'src\assets\browser-nc-v2.ico'; $exe = Join-Path $dir 'node_modules\electron\dist\electron.exe'; if (Test-Path $exe) { $wsh = New-Object -ComObject WScript.Shell; foreach ($dest in @( (Join-Path $dir 'Browser NC.lnk'), (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Browser NC.lnk') )) { $s = $wsh.CreateShortcut($dest); $s.TargetPath = $exe; $s.Arguments = '.'; $s.WorkingDirectory = $dir; $s.IconLocation = \"$ico,0\"; $s.Save() } }" >nul 2>nul

if exist ".\node_modules\electron\dist\electron.exe" (
    start "" ".\node_modules\electron\dist\electron.exe" .
) else (
    echo [X] No se pudo completar la instalacion automatica. Verifica tener conexion a internet y Node.js instalado.
    pause
)
