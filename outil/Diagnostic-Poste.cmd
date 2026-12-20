@echo off
title Outil OneStream - diagnostic du poste
cd /d "%~dp0"
echo.
echo   Diagnostic du poste : rien n'est modifie, aucune cle n'est utilisee.
echo   Facultatif : saisissez l'adresse de votre OneStream pour tester l'acces reseau
echo   (ex. https://votre-societe.onestreamcloud.com) ou appuyez sur Entree pour passer.
echo.
set "URL="
set /p URL="  Adresse OneStream : "
if defined URL (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnostic-poste.ps1" -Url "%URL%"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnostic-poste.ps1"
)
echo.
pause
