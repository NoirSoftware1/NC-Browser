@echo off
title Browser NC — Lanzador Privado
cd /d "%~dp0"
set NODE_OPTIONS=
start "" ".\node_modules\.bin\electron.cmd" .
