# =====================================================================================
# Relais local de l'Outil OneStream
#
# Pourquoi : un navigateur interdit a une page d'appeler directement un autre site
# (OneStream) sauf autorisation du serveur (CORS), et ne peut pas envoyer de cookie.
# Ce petit serveur, qui tourne UNIQUEMENT sur votre poste (http://localhost), sert la
# page de l'outil et transmet ses appels a OneStream.
#
# Securite :
#   - ecoute seulement sur localhost (inaccessible depuis le reseau) ;
#   - chaque appel doit porter une cle aleatoire generee a chaque lancement ;
#   - ne transmet que vers des adresses https contenant /api/ ;
#   - n'enregistre jamais la cle OneStream ; les journaux ne contiennent pas d'en-tetes.
#
# Aucune installation : PowerShell est fourni avec Windows. Fermer la fenetre arrete le relais.
# =====================================================================================
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$HtmlPath = Join-Path $Here 'OneStream-Outil.html'
$LogDir = Join-Path $Here 'journaux'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Key = [guid]::NewGuid().ToString('N')

if (-not (Test-Path $HtmlPath)) {
    Write-Host "Fichier introuvable : $HtmlPath" -ForegroundColor Red
    Write-Host "Laissez relais.ps1, Lancer-Outil.cmd et OneStream-Outil.html dans le meme dossier."
    exit 1
}

# --- demarrage sur le premier port libre
$listener = $null
foreach ($p in 8787..8797) {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    try { $l.Start(); $listener = $l; $Port = $p; break } catch { $l.Close() }
}
if (-not $listener) { Write-Host "Aucun port libre entre 8787 et 8797." -ForegroundColor Red; exit 1 }
$Origin = "http://localhost:$Port"

function Send-Response($ctx, [int]$code, [string]$text, [string]$type) {
    $bytes = $Utf8.GetBytes($text)
    $ctx.Response.StatusCode = $code
    $ctx.Response.ContentType = $type
    $ctx.Response.Headers.Add('Cache-Control', 'no-store')
    $ctx.Response.Headers.Add('X-Content-Type-Options', 'nosniff')
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $ctx.Response.OutputStream.Close()
}
function Send-Json($ctx, [int]$code, $obj) { Send-Response $ctx $code ($obj | ConvertTo-Json -Compress -Depth 4) 'application/json; charset=utf-8' }

function Test-Caller($ctx) {
    $origin = $ctx.Request.Headers['Origin']
    if ($origin -and $origin -ne $Origin) { return $false }
    return ($ctx.Request.Headers['X-Relay-Key'] -eq $Key)
}
function Read-Body($ctx) {
    $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, $Utf8)
    $text = $reader.ReadToEnd(); $reader.Close()
    return ($text | ConvertFrom-Json)
}
function Write-Line([string]$msg, [string]$color = 'Gray') { Write-Host ("{0:HH:mm:ss}  {1}" -f (Get-Date), $msg) -ForegroundColor $color }

function Invoke-Proxy($req) {
    $uri = $null
    if (-not [Uri]::TryCreate([string]$req.url, [UriKind]::Absolute, [ref]$uri)) { return @{ status = 0; text = 'Adresse invalide.' } }
    if ($uri.Scheme -ne 'https') { return @{ status = 0; text = 'Seules les adresses https sont autorisees.' } }
    if ($uri.Host -match '^(localhost|127\.|\[::1\])') { return @{ status = 0; text = 'Adresse locale refusee.' } }
    if ($uri.AbsolutePath -notmatch '/api/') { return @{ status = 0; text = 'Seuls les appels a l''API OneStream (/api/) sont autorises.' } }

    $web = [System.Net.HttpWebRequest]::Create($uri)
    $web.Method = [string]$req.method
    $web.Timeout = 900000
    $web.ReadWriteTimeout = 900000
    $web.Proxy = [System.Net.WebRequest]::DefaultWebProxy
    if ($web.Proxy) { $web.Proxy.Credentials = [System.Net.CredentialCache]::DefaultNetworkCredentials }
    foreach ($h in $req.headers.PSObject.Properties) {
        switch ($h.Name) {
            'Content-Type' { $web.ContentType = [string]$h.Value }
            'Accept' { $web.Accept = [string]$h.Value }
            default { $web.Headers.Add($h.Name, [string]$h.Value) }
        }
    }
    try {
        if ($req.body) {
            $bytes = $Utf8.GetBytes([string]$req.body)
            $web.ContentLength = $bytes.Length
            $s = $web.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
        }
        $resp = $web.GetResponse()
    } catch [System.Net.WebException] {
        $resp = $_.Exception.Response
        if (-not $resp) { return @{ status = 0; text = 'OneStream injoignable : ' + $_.Exception.Message } }
    }
    $reader = New-Object System.IO.StreamReader($resp.GetResponseStream(), $Utf8)
    $text = $reader.ReadToEnd(); $reader.Close()
    $code = [int]$resp.StatusCode
    $resp.Close()
    return @{ status = $code; text = $text }
}

function Save-Log($req) {
    $name = [string]$req.name
    if ($name -notmatch '^[A-Za-z0-9_\-./]+$' -or $name -match '\.\.' -or $name.StartsWith('/')) { return $false }
    $path = Join-Path $LogDir ($name -replace '/', '\')
    $dir = Split-Path -Parent $path
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    if ($req.header -and -not (Test-Path $path)) { [System.IO.File]::AppendAllText($path, [string]$req.header, $Utf8) }
    [System.IO.File]::AppendAllText($path, [string]$req.content, $Utf8)
    return $true
}

Write-Host ''
Write-Host '  Outil OneStream - relais local' -ForegroundColor Cyan
Write-Host "  Adresse : $Origin/"
Write-Host "  Journaux : $LogDir"
Write-Host '  NE FERMEZ PAS cette fenetre pendant l''utilisation. La fermer arrete l''outil.' -ForegroundColor Yellow
Write-Host ''
if (-not $NoBrowser) { Start-Process "$Origin/" }

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    try {
        $path = $ctx.Request.Url.AbsolutePath
        $method = $ctx.Request.HttpMethod
        if ($method -eq 'GET' -and ($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/OneStream-Outil.html')) {
            $user = [System.Net.WebUtility]::HtmlEncode($env:USERNAME)
            $html = [System.IO.File]::ReadAllText($HtmlPath, $Utf8).Replace('__RELAY_KEY__', $Key).Replace('__RELAY_USER__', $user)
            Send-Response $ctx 200 $html 'text/html; charset=utf-8'
        }
        elseif ($method -eq 'POST' -and $path -eq '/__proxy') {
            if (-not (Test-Caller $ctx)) { Send-Json $ctx 403 @{ error = 'refuse' }; continue }
            $req = Read-Body $ctx
            $endpoint = ([Uri]$req.url).AbsolutePath
            Write-Line "-> $endpoint"
            $result = Invoke-Proxy $req
            $color = 'Green'; if ($result.status -ge 400 -or $result.status -eq 0) { $color = 'Red' }
            Write-Line ("<- {0} {1}" -f $result.status, $endpoint) $color
            Send-Json $ctx 200 $result
        }
        elseif ($method -eq 'POST' -and $path -eq '/__log') {
            if (-not (Test-Caller $ctx)) { Send-Json $ctx 403 @{ error = 'refuse' }; continue }
            $req = Read-Body $ctx
            if (Save-Log $req) { Write-Line ("journal : " + $req.name) 'Cyan'; Send-Json $ctx 200 @{ ok = $true } }
            else { Send-Json $ctx 400 @{ ok = $false } }
        }
        else { Send-Response $ctx 404 'Introuvable' 'text/plain; charset=utf-8' }
    } catch {
        Write-Line ("Erreur : " + $_.Exception.Message) 'Red'
        try { Send-Json $ctx 200 @{ status = 0; text = 'Erreur du relais : ' + $_.Exception.Message } } catch {}
    }
}
