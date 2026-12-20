# Archivage des journaux de l'outil (dossier "journaux") vers un autre emplacement, par exemple un partage reseau,
# avec purge locale des fichiers anciens deja archives. A planifier dans le Planificateur de taches Windows.
#   -Destination <chemin>     obligatoire : dossier d'archive (partage reseau ou disque)
#   -ConserverJours <n>       fichiers locaux gardes n jours apres leur derniere modification (defaut 90 ; 0 = ne rien purger)
#   -Source <chemin>          defaut : dossier "journaux" a cote de ce script
# Un fichier n'est jamais supprime localement tant que sa copie n'est pas verifiee (meme taille) dans l'archive.
# Resultat dans archivage.log (dans le dossier de l'archive). Code de sortie 0 = tout est bon, 1 = probleme.
param([Parameter(Mandatory = $true)][string]$Destination, [int]$ConserverJours = 90, [string]$Source)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Source) { $Source = Join-Path $Here 'journaux' }
$problems = 0; $copied = 0; $purged = 0; $skipped = 0
try {
    if (-not (Test-Path $Source)) { Write-Host "Rien a archiver : $Source n'existe pas."; exit 0 }
    if (-not (Test-Path $Destination)) { New-Item -ItemType Directory -Path $Destination -Force | Out-Null }
    $srcRoot = (Resolve-Path $Source).Path.TrimEnd('\')
    $limit = (Get-Date).AddDays(-$ConserverJours)
    foreach ($f in Get-ChildItem $srcRoot -Recurse -File) {
        if ($f.Name -eq 'archivage.log') { continue }
        $rel = $f.FullName.Substring($srcRoot.Length).TrimStart('\')
        $dst = Join-Path $Destination $rel
        try {
            $dstDir = Split-Path -Parent $dst
            if (-not (Test-Path $dstDir)) { New-Item -ItemType Directory -Path $dstDir -Force | Out-Null }
            $same = (Test-Path $dst) -and ((Get-Item $dst).Length -eq $f.Length) -and ((Get-Item $dst).LastWriteTimeUtc -ge $f.LastWriteTimeUtc)
            if ($same) { $skipped++ } else { Copy-Item $f.FullName $dst -Force; $copied++ }
            $ok = (Test-Path $dst) -and ((Get-Item $dst).Length -eq $f.Length)
            if (-not $ok) { throw "copie non conforme : $rel" }
            if ($ConserverJours -gt 0 -and $f.LastWriteTime -lt $limit) { Remove-Item $f.FullName -Force; $purged++ }
        } catch { $problems++; Write-Host "Probleme : $rel : $($_.Exception.Message)" -ForegroundColor Red }
    }
} catch { $problems++; Write-Host "Archivage impossible : $($_.Exception.Message)" -ForegroundColor Red }
$line = "{0:yyyy-MM-dd HH:mm:ss}`tcopies={1}`tdeja_a_jour={2}`tpurges={3}`tproblemes={4}`tdepuis={5}" -f (Get-Date), $copied, $skipped, $purged, $problems, $Source
try { Add-Content -Path (Join-Path $Destination 'archivage.log') -Value $line -Encoding UTF8 } catch { }
Write-Host $line
if ($problems) { exit 1 } else { exit 0 }
