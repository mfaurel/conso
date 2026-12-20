# Tests du relais local (outil/relais.ps1), en boite noire : on lance le relais dans un dossier temporaire
# et on l'interroge en HTTP. Aucun appel reseau reel : toutes les cibles testees sont refusees AVANT l'envoi.
# Usage : powershell -NoProfile -ExecutionPolicy Bypass -File tests/relais/relais.tests.ps1
# (script autonome plutot que Pester : la version de Pester differe entre un poste Windows et la CI)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('relais-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
Copy-Item (Join-Path $root 'outil\relais.ps1') $tmp
Copy-Item (Join-Path $root 'outil\OneStream-Outil.html') $tmp
Set-Content (Join-Path $tmp 'serveurs-autorises.txt') '*.onestreamcloud.com' -Encoding UTF8
$out = Join-Path $tmp 'sortie.txt'
$proc = Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $tmp 'relais.ps1'), '-NoBrowser' `
    -RedirectStandardOutput $out -PassThru -WindowStyle Hidden
$fails = 0; $n = 0
function Check([string]$label, [bool]$cond, $detail) {
    $script:n++
    if ($cond) { Write-Host "ok     $label" } else { $script:fails++; Write-Host "ECHEC  $label : $detail" -ForegroundColor Red }
}
function Call($method, $path, $body, $headers) {
    $args = @{ Uri = "$origin$path"; Method = $method; UseBasicParsing = $true; ErrorAction = 'Stop' }
    if ($headers) { $args.Headers = $headers }
    if ($null -ne $body) { $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress)); $args.ContentType = 'application/json; charset=utf-8' }
    try { $r = Invoke-WebRequest @args; return @{ code = [int]$r.StatusCode; text = $r.Content } }
    catch {
        $resp = $_.Exception.Response
        if ($resp) { $text = (New-Object IO.StreamReader($resp.GetResponseStream())).ReadToEnd(); return @{ code = [int]$resp.StatusCode; text = $text } }
        throw
    }
}
try {
    $origin = $null
    for ($i = 0; $i -lt 60 -and -not $origin; $i++) {
        Start-Sleep -Milliseconds 250
        if (Test-Path $out) { $t = [string](Get-Content $out -Raw -ErrorAction SilentlyContinue); $m = [regex]::Match($t, 'Adresse : (http://localhost:\d+)'); if ($m.Success) { $origin = $m.Groups[1].Value } }
    }
    if (-not $origin) { throw 'Le relais ne demarre pas.' }
    $page = Call 'GET' '/' $null $null
    $key = [regex]::Match($page.text, 'name="relay-key" content="([0-9a-f]{32})"').Groups[1].Value
    Check 'la page est servie avec une cle de session aleatoire' ($page.code -eq 200 -and $key.Length -eq 32) $page.code
    $h = @{ 'X-Relay-Key' = $key }

    # --- authentification du relais
    Check 'sans cle : /__info refuse' ((Call 'GET' '/__info' $null $null).code -eq 403) ''
    Check 'mauvaise cle : /__info refuse' ((Call 'GET' '/__info' $null @{ 'X-Relay-Key' = ('0' * 32) }).code -eq 403) ''
    Check 'autre origine web : refuse meme avec la bonne cle' ((Call 'GET' '/__info' $null @{ 'X-Relay-Key' = $key; 'Origin' = 'https://evil.example' }).code -eq 403) ''
    Check 'bonne cle : /__info repond' ((Call 'GET' '/__info' $null $h).code -eq 200) ''
    Check 'sans cle : /__proxy refuse' ((Call 'POST' '/__proxy' @{ url = 'https://x.onestreamcloud.com/api/a' } $null).code -eq 403) ''
    Check 'sans cle : /__log refuse' ((Call 'POST' '/__log' @{ name = 'a.csv'; content = 'x' } $null).code -eq 403) ''
    Check 'chemin inconnu : 404' ((Call 'GET' '/autre' $null $null).code -eq 404) ''

    # --- cibles refusees (le relais repond 200 avec status 0 et un message, rien n'est envoye)
    function Proxy($url) { return (Call 'POST' '/__proxy' @{ url = $url; method = 'GET'; headers = @{} } $h).text | ConvertFrom-Json }
    $r = Proxy 'http://x.onestreamcloud.com/OneStreamApi/api/a'; Check 'http refuse' ($r.status -eq 0 -and $r.text -match 'https') $r.text
    $r = Proxy 'https://localhost/OneStreamApi/api/a'; Check 'localhost refuse' ($r.status -eq 0 -and $r.text -match 'locale') $r.text
    $r = Proxy 'https://127.0.0.1/OneStreamApi/api/a'; Check '127.0.0.1 refuse' ($r.status -eq 0 -and $r.text -match 'locale') $r.text
    $r = Proxy 'https://[::1]/OneStreamApi/api/a'; Check '::1 refuse' ($r.status -eq 0) $r.text
    $r = Proxy 'pas une adresse'; Check 'adresse invalide refusee' ($r.status -eq 0 -and $r.text -match 'invalide') $r.text
    $r = Proxy 'https://x.onestreamcloud.com/autre/chemin'; Check 'hors /api/ refuse' ($r.status -eq 0 -and $r.text -match '/api/') $r.text
    $r = Proxy 'https://exemple.com/OneStreamApi/api/a'; Check 'serveur hors liste refuse' ($r.status -eq 0 -and $r.text -match 'non autorise') $r.text
    $r = Proxy 'https://x.onestreamcloud.com.evil.example/OneStreamApi/api/a'; Check 'faux sous-domaine refuse' ($r.status -eq 0 -and $r.text -match 'non autorise') $r.text

    # --- ecriture de journaux
    $ok = Call 'POST' '/__log' @{ name = '2026-12/test.csv'; header = "a;b`n"; content = "é;à ç`n" } $h
    Check 'journal : ecriture acceptee' ($ok.code -eq 200) $ok.text
    $f = Join-Path $tmp 'journaux\2026-12\test.csv'
    Check 'journal : fichier cree, accents en UTF-8' ((Test-Path $f) -and ([IO.File]::ReadAllText($f, [Text.Encoding]::UTF8) -eq "a;b`né;à ç`n")) ''
    Call 'POST' '/__log' @{ name = '2026-12/test.csv'; header = "a;b`n"; content = "2;3`n" } $h | Out-Null
    Check 'journal : en-tete ecrit une seule fois, lignes ajoutees' (([IO.File]::ReadAllText($f, [Text.Encoding]::UTF8)) -eq "a;b`né;à ç`n2;3`n") ''
    foreach ($bad in '../evil.csv', '..\evil.csv', '/abs.csv', 'a/../../b.csv', 'C:/x.csv', 'a b.csv', 'x;y.csv', 'a|b.csv') {
        $r = Call 'POST' '/__log' @{ name = $bad; content = 'x' } $h
        Check "journal : nom refuse ($bad)" ($r.code -eq 400) $r.code
    }
    Check 'journal : rien ecrit hors du dossier journaux' (-not (Test-Path (Join-Path $tmp 'evil.csv')) -and -not (Test-Path (Join-Path $tmp '..\evil.csv'))) ''

    # --- trace des appels (SEC-06) : une ligne par appel, sans cle ni corps
    Start-Sleep -Milliseconds 300
    $calls = Get-ChildItem (Join-Path $tmp 'journaux') -Filter 'relais-*.log' -ErrorAction SilentlyContinue
    $logText = if ($calls) { Get-Content $calls[0].FullName -Raw } else { '' }
    Check 'trace des appels : fichier du jour present' ($null -ne $calls) ''
    Check 'trace des appels : cible, chemin, statut, duree' ($logText -match 'exemple\.com\t/OneStreamApi/api/a\t0\t\d+ ms') $logText
    Check 'trace des appels : jamais la cle' ($logText -notmatch $key) ''
    # --- demarrage automatique (AUTO-07) : raccourci dans un dossier Demarrage de test
    Copy-Item (Join-Path $root 'outil\demarrage-automatique.ps1') $tmp
    $start = Join-Path $tmp 'demarrage'
    $ps = { param($a) & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'demarrage-automatique.ps1') -Action $a -DossierDemarrage $start | Out-String }
    Check 'demarrage : etat avant installation' ((& $ps 'Etat') -match 'non install') ''
    & $ps 'Installer' | Out-Null
    $lnk = Join-Path $start 'Outil OneStream - relais.lnk'
    Check 'demarrage : raccourci cree' (Test-Path $lnk) ''
    if (Test-Path $lnk) {
        $l = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
        Check 'demarrage : lance relais.ps1 sans navigateur, reduit' ($l.Arguments -match 'relais\.ps1' -and $l.Arguments -match '-NoBrowser' -and $l.WindowStyle -eq 7) $l.Arguments
    }
    Check 'demarrage : etat apres installation' ((& $ps 'Etat') -match 'INSTALLE') ''
    & $ps 'Retirer' | Out-Null
    Check 'demarrage : raccourci retire' (-not (Test-Path $lnk)) ''

    # --- archivage des journaux (AUTO-09)
    Copy-Item (Join-Path $root 'outil\archiver-journaux.ps1') $tmp
    $src = Join-Path $tmp 'src-journaux'; $arch = Join-Path $tmp 'archive'
    New-Item -ItemType Directory -Path (Join-Path $src '2026-01') -Force | Out-Null
    Set-Content (Join-Path $src '2026-01\vieux.csv') 'ancien' -Encoding UTF8
    Set-Content (Join-Path $src '2026-12.csv') 'recent' -Encoding UTF8
    (Get-Item (Join-Path $src '2026-01\vieux.csv')).LastWriteTime = (Get-Date).AddDays(-200)
    $r = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'archiver-journaux.ps1') -Destination $arch -Source $src -ConserverJours 90 | Out-String
    Check 'archivage : tout est copie avec son arborescence' ((Test-Path (Join-Path $arch '2026-01\vieux.csv')) -and (Test-Path (Join-Path $arch '2026-12.csv'))) $r
    Check 'archivage : ancien fichier purge localement, recent conserve' (-not (Test-Path (Join-Path $src '2026-01\vieux.csv')) -and (Test-Path (Join-Path $src '2026-12.csv'))) ''
    Check 'archivage : compte rendu dans archivage.log' ((Get-Content (Join-Path $arch 'archivage.log') -Raw) -match 'copies=2.*purges=1.*problemes=0') ''
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'archiver-journaux.ps1') -Destination $arch -Source $src -ConserverJours 0 | Out-Null
    Check 'archivage : relance sans effet (deja a jour)' ((Get-Content (Join-Path $arch 'archivage.log') | Select-Object -Last 1) -match 'copies=0.*deja_a_jour=1') ''
    $ro = Join-Path $tmp 'vide'; New-Item -ItemType Directory -Path $ro | Out-Null
    Set-Content (Join-Path $ro 'x.csv') 'x'; (Get-Item (Join-Path $ro 'x.csv')).LastWriteTime = (Get-Date).AddDays(-400)
    $bad = Join-Path $tmp 'archive-impossible'; Set-Content $bad 'je suis un fichier, pas un dossier'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'archiver-journaux.ps1') -Destination $bad -Source $ro -ConserverJours 30 | Out-Null
    Check 'archivage : destination impossible = code 1 et rien n''est purge' (($LASTEXITCODE -eq 1) -and (Test-Path (Join-Path $ro 'x.csv'))) $LASTEXITCODE

    # --- diagnostic du poste (TST-08), sans reseau : le rapport est ecrit, rien n'est modifie, aucun secret
    Copy-Item (Join-Path $root 'outil\diagnostic-poste.ps1') $tmp
    $rap = Join-Path $tmp 'rapport.txt'
    $out2 = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'diagnostic-poste.ps1') -SansReseau -Rapport $rap | Out-String
    $rt = if (Test-Path $rap) { Get-Content $rap -Raw } else { '' }
    Check 'diagnostic : rapport ecrit avec version, mode de langage, strategie, port, proxy' (($rt -match 'Version de PowerShell') -and ($rt -match 'Mode de langage') -and ($rt -match 'Strategie d.execution') -and ($rt -match 'Serveur local du relais') -and ($rt -match 'Proxy du poste')) $rt
    Check 'diagnostic : fichiers manquants detectes (relais.ps1 present, Lancer-Outil.cmd absent du dossier de test)' (($rt -match 'Fichier relais.ps1 : present') -and ($rt -match 'ECHEC.*Fichier Lancer-Outil.cmd')) $rt
    Check 'diagnostic : resume final et aucun appel reseau' (($rt -match 'Resultat : \d+ conforme') -and ($rt -match 'Tests reseau ignores')) $rt
    Check 'diagnostic : un echec donne un code de sortie 1' ($LASTEXITCODE -eq 1) $LASTEXITCODE
    Check 'diagnostic : aucune cle ni cookie dans le rapport' (($rt -notmatch $key) -and ($rt -notmatch 'Bearer')) ''
    $bad = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tmp 'diagnostic-poste.ps1') -Url 'http://pas-https.example' -Rapport $rap | Out-String
    Check 'diagnostic : adresse non https refusee sans appel reseau' ($bad -match 'Adresse https attendue') $bad

    # --- tous les scripts PowerShell livres s'analysent sans erreur de syntaxe
    foreach ($f in Get-ChildItem (Join-Path $root 'outil') -Filter '*.ps1') {
        $errs = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$null, [ref]$errs)
        Check "syntaxe PowerShell : $($f.Name)" (-not $errs) ($errs | Out-String)
    }
} catch {
    $fails++; Write-Host "ECHEC  exception : $($_.Exception.Message)" -ForegroundColor Red
} finally {
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    Start-Sleep -Milliseconds 300
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host ''
if ($fails) { Write-Host "$fails controle(s) en echec sur $n" -ForegroundColor Red; exit 1 } else { Write-Host "Relais : $n controles conformes" -ForegroundColor Green }
