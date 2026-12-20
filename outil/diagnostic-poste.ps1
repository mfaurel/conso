# Diagnostic du poste : verifie, sans rien modifier ni envoyer de cle, que l'outil peut fonctionner ici.
# A lancer (double-clic sur Diagnostic-Poste.cmd) sur un poste d'entreprise AVANT la premiere utilisation,
# puis a transmettre au support informatique avec le fichier diagnostic-poste.txt en cas de probleme.
#   -Url <adresse>     adresse de votre OneStream (ex. https://societe.onestreamcloud.com) : teste DNS, port 443, proxy, TLS
#   -SansReseau        ne fait aucun appel reseau (ex. pour les tests automatiques)
#   -Rapport <chemin>  fichier de rapport (defaut : diagnostic-poste.txt a cote du script)
# Contenu du rapport : versions, strategie d'execution, proxy, ports. Jamais de cle, de cookie ni de donnee OneStream.
param([string]$Url, [switch]$SansReseau, [string]$Rapport)
$ErrorActionPreference = 'Continue'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Rapport) { $Rapport = Join-Path $Here 'diagnostic-poste.txt' }
$lines = New-Object System.Collections.ArrayList
$counts = @{ OK = 0; ATTENTION = 0; ECHEC = 0 }
function Add-Line([string]$text) { [void]$lines.Add($text); Write-Host $text }
function Add-Result([string]$level, [string]$label, [string]$detail, [string]$advice) {
    $counts[$level]++
    $color = @{ OK = 'Green'; ATTENTION = 'Yellow'; ECHEC = 'Red' }[$level]
    $text = ('[{0,-10}] {1}' -f $level, $label) + $(if ($detail) { " : $detail" } else { '' })
    [void]$lines.Add($text); Write-Host $text -ForegroundColor $color
    if ($advice -and $level -ne 'OK') { $a = "             -> $advice"; [void]$lines.Add($a); Write-Host $a -ForegroundColor $color }
}
Add-Line ("Diagnostic du poste - Outil OneStream - {0:yyyy-MM-dd HH:mm}" -f (Get-Date))
Add-Line ("Poste : {0} - session : {1}" -f $env:COMPUTERNAME, $env:USERNAME)
Add-Line ''

# --- PowerShell
$ps = $PSVersionTable.PSVersion
if ($ps.Major -ge 5) { Add-Result 'OK' 'Version de PowerShell' "$ps" } else { Add-Result 'ECHEC' 'Version de PowerShell' "$ps" 'PowerShell 5.1 minimum (fourni avec Windows 10 et 11).' }
$mode = $ExecutionContext.SessionState.LanguageMode
if ($mode -eq 'FullLanguage') { Add-Result 'OK' 'Mode de langage PowerShell' "$mode" }
else { Add-Result 'ECHEC' 'Mode de langage PowerShell' "$mode" 'Le relais a besoin du mode complet (FullLanguage). Un poste en mode restreint (AppLocker / WDAC) bloque les scripts : demander au support une autorisation pour le dossier de l''outil.' }
$policies = @{}
try { Get-ExecutionPolicy -List | ForEach-Object { $policies[[string]$_.Scope] = [string]$_.ExecutionPolicy } } catch { }
$gpo = @($policies['MachinePolicy'], $policies['UserPolicy']) | Where-Object { $_ -and $_ -ne 'Undefined' }
if ($gpo) {
    $strict = $gpo | Where-Object { $_ -in 'Restricted', 'AllSigned' }
    if ($strict) { Add-Result 'ECHEC' 'Strategie d''execution imposee par la strategie de groupe' ($gpo -join ', ') 'L''option -ExecutionPolicy Bypass du lanceur est ignoree. Demander au support de signer relais.ps1 ou d''autoriser le dossier.' }
    else { Add-Result 'ATTENTION' 'Strategie d''execution imposee par la strategie de groupe' ($gpo -join ', ') 'Probablement sans effet, a surveiller si le lanceur echoue.' }
} else { Add-Result 'OK' 'Strategie d''execution' ('aucune imposee par la strategie de groupe (utilisateur : ' + $policies['CurrentUser'] + ')') }
Add-Result 'OK' 'Ce script s''execute' 'oui (donc un script du dossier de l''outil peut s''executer)'

# --- fichiers de l'outil
foreach ($f in 'relais.ps1', 'OneStream-Outil.html', 'Lancer-Outil.cmd', 'serveurs-autorises.txt') {
    if (Test-Path (Join-Path $Here $f)) { Add-Result 'OK' "Fichier $f" 'present' } else { Add-Result 'ECHEC' "Fichier $f" 'absent' 'Extraire tout le zip dans un meme dossier, sans en retirer de fichier.' }
}
$blocked = @()
foreach ($f in Get-ChildItem $Here -File -ErrorAction SilentlyContinue) { if (Get-Item -LiteralPath $f.FullName -Stream Zone.Identifier -ErrorAction SilentlyContinue) { $blocked += $f.Name } }
if ($blocked) { Add-Result 'ATTENTION' 'Fichiers marques telecharges depuis Internet' ($blocked -join ', ') 'Clic droit sur le zip (avant extraction) > Proprietes > Debloquer, ou : Get-ChildItem -Recurse | Unblock-File.' }
else { Add-Result 'OK' 'Marque telecharge depuis Internet' 'aucun fichier bloque' }
$logDir = Join-Path $Here 'journaux'
try {
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
    $probe = Join-Path $logDir ('.ecriture-' + [guid]::NewGuid().ToString('N')); Set-Content $probe 'x'; Remove-Item $probe -Force
    Add-Result 'OK' 'Ecriture dans le dossier journaux' $logDir
} catch { Add-Result 'ECHEC' 'Ecriture dans le dossier journaux' $_.Exception.Message 'Deplacer le dossier de l''outil dans Documents (dossier ou vous pouvez ecrire), pas dans Program Files.' }
if ($Here -match 'Program Files|\\Windows\\') { Add-Result 'ATTENTION' 'Emplacement du dossier' $Here 'Dossier protege en ecriture : preferer Documents.' }
if ($Here -match '^\\\\') { Add-Result 'ATTENTION' 'Emplacement du dossier' $Here 'Dossier sur un partage reseau : PowerShell peut refuser de lancer des scripts distants. Copier le dossier en local.' }

# --- serveur local du relais
$freePort = $null
foreach ($p in 8787..8797) {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    try { $l.Start(); $l.Stop(); $l.Close(); $freePort = $p; break } catch { try { $l.Close() } catch { } }
}
if ($freePort) { Add-Result 'OK' 'Serveur local du relais (http://localhost)' "port $freePort disponible" }
else { Add-Result 'ECHEC' 'Serveur local du relais (http://localhost)' 'aucun port libre entre 8787 et 8797 (ou ouverture refusee)' 'Un autre relais est peut-etre deja ouvert (le fermer), sinon un pare-feu ou un antivirus bloque : demander au support d''autoriser powershell.exe a ecouter sur localhost.' }

# --- navigateur
$browsers = @('C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Google\Chrome\Application\chrome.exe', 'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe') | Where-Object { Test-Path $_ }
if ($browsers) { Add-Result 'OK' 'Navigateur compatible' (($browsers | ForEach-Object { Split-Path $_ -Leaf }) -join ', ') } else { Add-Result 'ATTENTION' 'Navigateur compatible' 'Edge ou Chrome non trouve a l''emplacement habituel' 'L''outil est teste avec Edge et Chrome recents.' }

# --- proxy et reseau
try { $tls = [Net.ServicePointManager]::SecurityProtocol; Add-Result 'OK' 'Protocoles de securite' "$tls" } catch { }
try {
    $ie = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction Stop
    $proxy = if ($ie.ProxyEnable -eq 1) { "proxy manuel : $($ie.ProxyServer)" } elseif ($ie.AutoConfigURL) { "script de configuration automatique : $($ie.AutoConfigURL)" } else { 'aucun proxy configure' }
    Add-Result 'OK' 'Proxy du poste' $proxy
} catch { Add-Result 'ATTENTION' 'Proxy du poste' 'lecture impossible' }
if ($SansReseau) { Add-Line ''; Add-Line '(Tests reseau ignores : -SansReseau)' }
elseif (-not $Url) { Add-Result 'ATTENTION' 'Acces a OneStream' 'non teste' 'Relancer avec l''adresse de votre OneStream : diagnostic-poste.ps1 -Url https://votre-societe.onestreamcloud.com (ou voir Diagnostic-Poste.cmd).' }
else {
    $uri = $null
    if (-not [Uri]::TryCreate($Url, [UriKind]::Absolute, [ref]$uri) -or $uri.Scheme -ne 'https') { Add-Result 'ECHEC' 'Adresse OneStream' $Url 'Adresse https attendue, ex. https://votre-societe.onestreamcloud.com' }
    else {
        try { $ips = [System.Net.Dns]::GetHostAddresses($uri.Host); Add-Result 'OK' "Resolution DNS de $($uri.Host)" (($ips | Select-Object -First 2) -join ', ') }
        catch { Add-Result 'ECHEC' "Resolution DNS de $($uri.Host)" $_.Exception.Message 'Verifier l''adresse ; hors du reseau de l''entreprise, activer le VPN.' }
        try {
            $px = [System.Net.WebRequest]::DefaultWebProxy.GetProxy($uri)
            Add-Result 'OK' 'Chemin utilise pour joindre OneStream' $(if ($px.Host -eq $uri.Host) { 'direct (sans proxy)' } else { "via le proxy $($px.Host):$($px.Port)" })
        } catch { }
        try {
            $req = [System.Net.HttpWebRequest]::Create($uri); $req.Method = 'GET'; $req.Timeout = 15000
            $req.Proxy = [System.Net.WebRequest]::DefaultWebProxy
            if ($req.Proxy) { $req.Proxy.Credentials = [System.Net.CredentialCache]::DefaultNetworkCredentials }
            $sw = [System.Diagnostics.Stopwatch]::StartNew(); $code = 0
            try { $resp = $req.GetResponse(); $code = [int]$resp.StatusCode; $resp.Close() } catch [System.Net.WebException] { if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode } else { throw } }
            $sw.Stop()
            if ($code -eq 407) { Add-Result 'ECHEC' 'Connexion HTTPS a OneStream' 'proxy : authentification requise (407)' 'Demander au support les parametres du proxy : l''outil utilise les identifiants Windows de la session.' }
            else { Add-Result 'OK' 'Connexion HTTPS a OneStream' ("reponse HTTP $code en $($sw.ElapsedMilliseconds) ms (toute reponse prouve que le serveur est joignable)") }
        } catch { Add-Result 'ECHEC' 'Connexion HTTPS a OneStream' $_.Exception.Message 'Pare-feu, proxy, inspection SSL ou VPN : demander au support d''autoriser cette adresse en https (port 443).' }
    }
}

Add-Line ''
$summary = "Resultat : $($counts.OK) conforme(s), $($counts.ATTENTION) attention, $($counts.ECHEC) echec(s)."
Add-Line $summary
if ($counts.ECHEC) { Add-Line 'A transmettre au support informatique avec le fichier de rapport.' }
try { Set-Content -Path $Rapport -Value $lines -Encoding UTF8; Write-Host "Rapport : $Rapport" } catch { Write-Host "Rapport non ecrit : $($_.Exception.Message)" -ForegroundColor Yellow }
if ($counts.ECHEC) { exit 1 } else { exit 0 }
