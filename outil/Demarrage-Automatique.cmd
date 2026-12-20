@echo off
title Outil OneStream - demarrage automatique du relais
cd /d "%~dp0"
echo.
echo   Demarrage automatique du relais a l'ouverture de votre session Windows
echo   ----------------------------------------------------------------------
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0demarrage-automatique.ps1" -Action Etat
echo.
echo   [I] Installer     [R] Retirer     [Q] Quitter
choice /c IRQ /n /m "  Votre choix : "
if errorlevel 3 goto fin
if errorlevel 2 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0demarrage-automatique.ps1" -Action Retirer & goto fin
if errorlevel 1 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0demarrage-automatique.ps1" -Action Installer
:fin
echo.
pause
