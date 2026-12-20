# Demarrage automatique du relais a l'ouverture de session Windows.
# Cree (ou retire) un raccourci dans le dossier Demarrage de l'utilisateur : aucun droit administrateur,
# aucune tache systeme, rien d'autre n'est modifie. Le relais demarre reduit dans la barre des taches,
# sans ouvrir le navigateur ; l'outil s'ouvre ensuite en allant sur http://localhost:8787/ (ou le port affiche).
#   -Action Installer | Retirer | Etat      (defaut : Etat)
#   -DossierDemarrage <chemin>               (defaut : le dossier Demarrage de la session ; sert aux tests)
param([ValidateSet('Installer', 'Retirer', 'Etat')][string]$Action = 'Etat', [string]$DossierDemarrage)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $DossierDemarrage) { $DossierDemarrage = [Environment]::GetFolderPath('Startup') }
$Lnk = Join-Path $DossierDemarrage 'Outil OneStream - relais.lnk'
$Relais = Join-Path $Here 'relais.ps1'

switch ($Action) {
    'Installer' {
        if (-not (Test-Path $Relais)) { Write-Host "relais.ps1 introuvable a cote de ce script : $Here" -ForegroundColor Red; exit 1 }
        if (-not (Test-Path $DossierDemarrage)) { New-Item -ItemType Directory -Path $DossierDemarrage -Force | Out-Null }
        $sh = New-Object -ComObject WScript.Shell
        $l = $sh.CreateShortcut($Lnk)
        $l.TargetPath = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
        $l.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$Relais`" -NoBrowser"
        $l.WorkingDirectory = $Here
        $l.WindowStyle = 7   # reduit, sans prendre le focus
        $l.Description = 'Relais local de l''Outil OneStream'
        $l.Save()
        Write-Host "Installe : le relais demarrera a l'ouverture de votre session Windows." -ForegroundColor Green
        Write-Host "  Raccourci : $Lnk"
        Write-Host "Pour ouvrir l'outil : http://localhost:8787/ (consultez la fenetre reduite si le port est different)."
        Write-Host "Si le dossier de l'outil est deplace, relancez cette installation."
    }
    'Retirer' {
        if (Test-Path $Lnk) { Remove-Item $Lnk -Force; Write-Host 'Retire : le relais ne demarrera plus automatiquement.' -ForegroundColor Green }
        else { Write-Host 'Rien a retirer : le demarrage automatique n''etait pas installe.' }
    }
    'Etat' {
        if (Test-Path $Lnk) { Write-Host "Demarrage automatique : INSTALLE ($Lnk)" -ForegroundColor Green } else { Write-Host 'Demarrage automatique : non installe.' }
    }
}
