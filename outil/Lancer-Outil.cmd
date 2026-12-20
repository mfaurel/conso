@echo off
title Outil OneStream - relais local (ne pas fermer cette fenetre)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0relais.ps1"
if errorlevel 1 pause
