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
#   - ne transmet que vers des adresses https contenant /api/, et seulement vers les
#     serveurs listes dans serveurs-autorises.txt (s'il existe) ;
#   - n'enregistre jamais la cle OneStream ; les journaux ne contiennent pas d'en-tetes.
#
# Les appels sont traites en parallele : une consolidation longue ne bloque pas la page.
# Aucune installation : PowerShell est fourni avec Windows. Fermer la fenetre arrete le relais.
# =====================================================================================
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$HtmlPath = Join-Path $Here 'OneStream-Outil.html'
$LogDir = Join-Path $Here 'journaux'
$AllowFile = Join-Path $Here 'serveurs-autorises.txt'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Key = [guid]::NewGuid().ToString('N')

if (-not (Test-Path $HtmlPath)) {
    Write-Host "Fichier introuvable : $HtmlPath" -ForegroundColor Red
    Write-Host "Laissez relais.ps1, Lancer-Outil.cmd et OneStream-Outil.html dans le meme dossier."
    exit 1
}

# --- serveurs autorises (une adresse par ligne, * en debut d'adresse accepte)
$Allow = @()
if (Test-Path $AllowFile) {
    $Allow = @(Get-Content $AllowFile -Encoding UTF8 | ForEach-Object { ($_ -replace '#.*$', '').Trim().ToLowerInvariant() } | Where-Object { $_ })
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

$State = [hashtable]::Synchronized(@{
    Key = $Key; Origin = $Origin; HtmlPath = $HtmlPath; LogDir = $LogDir; Allow = $Allow
    AllowFileFound = (Test-Path $AllowFile); WindowsUser = $env:USERNAME
    ConsoleLock = New-Object Object; FileLock = New-Object Object
})

# --- traitement d'une requete (execute dans un fil separe)
$Handler = {
    param($ctx, $S)
    $ErrorActionPreference = 'Stop'
    $Utf8 = New-Object System.Text.UTF8Encoding($false)

    function Write-Line([string]$msg, [ConsoleColor]$color = 'Gray') {
        [System.Threading.Monitor]::Enter($S.ConsoleLock)
        try { $old = [Console]::ForegroundColor; [Console]::ForegroundColor = $color; [Console]::WriteLine(("{0:HH:mm:ss}  {1}" -f (Get-Date), $msg)); [Console]::ForegroundColor = $old }
        finally { [System.Threading.Monitor]::Exit($S.ConsoleLock) }
    }
    function Send-Response($code, [string]$text, [string]$type) {
        $bytes = $Utf8.GetBytes($text)
        $ctx.Response.StatusCode = $code
        $ctx.Response.ContentType = $type
        $ctx.Response.Headers.Add('Cache-Control', 'no-store')
        $ctx.Response.Headers.Add('X-Content-Type-Options', 'nosniff')
        $ctx.Response.ContentLength64 = $bytes.Length
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        $ctx.Response.OutputStream.Close()
    }
    function Send-Json($code, $obj) { Send-Response $code ($obj | ConvertTo-Json -Compress -Depth 4) 'application/json; charset=utf-8' }
    function Test-Caller {
        $origin = $ctx.Request.Headers['Origin']
        if ($origin -and $origin -ne $S.Origin) { return $false }
        return ($ctx.Request.Headers['X-Relay-Key'] -eq $S.Key)
    }
    function Read-Body {
        $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, $Utf8)
        $text = $reader.ReadToEnd(); $reader.Close()
        return ($text | ConvertFrom-Json)
    }
    function Test-Allowed([string]$hostName) {
        if (-not $S.AllowFileFound) { return $true }
        $h = $hostName.ToLowerInvariant()
        foreach ($pattern in $S.Allow) { if ($h -like $pattern) { return $true } }
        return $false
    }
    function Invoke-Proxy($req) {
        $uri = $null
        if (-not [Uri]::TryCreate([string]$req.url, [UriKind]::Absolute, [ref]$uri)) { return @{ status = 0; text = 'Adresse invalide.' } }
        if ($uri.Scheme -ne 'https') { return @{ status = 0; text = 'Seules les adresses https sont autorisees.' } }
        if ($uri.Host -match '^(localhost|127\.|\[::1\])') { return @{ status = 0; text = 'Adresse locale refusee.' } }
        if ($uri.AbsolutePath -notmatch '/api/') { return @{ status = 0; text = 'Seuls les appels a l''API OneStream (/api/) sont autorises.' } }
        if (-not (Test-Allowed $uri.Host)) {
            return @{ status = 0; text = "Serveur non autorise par le relais : $($uri.Host). Ajoutez-le au fichier serveurs-autorises.txt (a cote de l'outil), puis relancez Lancer-Outil.cmd." }
        }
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
                $st = $web.GetRequestStream(); $st.Write($bytes, 0, $bytes.Length); $st.Close()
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
        $path = Join-Path $S.LogDir ($name -replace '/', '\')
        [System.Threading.Monitor]::Enter($S.FileLock)
        try {
            $dir = Split-Path -Parent $path
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            if ($req.header -and -not (Test-Path $path)) { [System.IO.File]::AppendAllText($path, [string]$req.header, $Utf8) }
            [System.IO.File]::AppendAllText($path, [string]$req.content, $Utf8)
        } finally { [System.Threading.Monitor]::Exit($S.FileLock) }
        return $true
    }

    # trace de chaque appel a OneStream : heure, serveur, chemin, statut, duree. Jamais la cle, ni les en-tetes, ni le corps.
    function Write-CallLog([string]$target, [string]$endpoint, $status, [long]$ms) {
        try {
            $file = Join-Path $S.LogDir ("relais-{0:yyyy-MM-dd}.log" -f (Get-Date))
            $line = "{0:yyyy-MM-dd HH:mm:ss}`t{1}`t{2}`t{3}`t{4} ms`r`n" -f (Get-Date), $target, $endpoint, $status, $ms
            [System.Threading.Monitor]::Enter($S.FileLock)
            try {
                if (-not (Test-Path $S.LogDir)) { New-Item -ItemType Directory -Path $S.LogDir -Force | Out-Null }
                [System.IO.File]::AppendAllText($file, $line, $Utf8)
            } finally { [System.Threading.Monitor]::Exit($S.FileLock) }
        } catch { }
    }

    try {
        $path = $ctx.Request.Url.AbsolutePath
        $method = $ctx.Request.HttpMethod
        if ($method -eq 'GET' -and ($path -eq '/' -or $path -eq '/index.html' -or $path -eq '/OneStream-Outil.html')) {
            $user = [System.Net.WebUtility]::HtmlEncode($S.WindowsUser)
            $html = [System.IO.File]::ReadAllText($S.HtmlPath, $Utf8).Replace('__RELAY_KEY__', $S.Key).Replace('__RELAY_USER__', $user)
            Send-Response 200 $html 'text/html; charset=utf-8'
        }
        elseif ($method -eq 'GET' -and $path -eq '/__info') {
            if (-not (Test-Caller)) { Send-Json 403 @{ error = 'refuse' }; return }
            Send-Json 200 @{ allowFile = $S.AllowFileFound; allow = @($S.Allow); windowsUser = $S.WindowsUser; logDir = $S.LogDir }
        }
        elseif ($method -eq 'POST' -and $path -eq '/__proxy') {
            if (-not (Test-Caller)) { Send-Json 403 @{ error = 'refuse' }; return }
            $req = Read-Body
            $endpoint = ([Uri]$req.url).AbsolutePath
            Write-Line "-> $endpoint"
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            $result = Invoke-Proxy $req
            $sw.Stop()
            $target = ''; try { $target = ([Uri]$req.url).Host } catch { }
            Write-CallLog $target $endpoint $result.status $sw.ElapsedMilliseconds
            $color = 'Green'; if ($result.status -ge 400 -or $result.status -eq 0) { $color = 'Red' }
            Write-Line ("<- {0} {1}" -f $result.status, $endpoint) $color
            Send-Json 200 $result
        }
        elseif ($method -eq 'POST' -and $path -eq '/__log') {
            if (-not (Test-Caller)) { Send-Json 403 @{ error = 'refuse' }; return }
            $req = Read-Body
            if (Save-Log $req) { Write-Line ("journal : " + $req.name) 'Cyan'; Send-Json 200 @{ ok = $true } }
            else { Send-Json 400 @{ ok = $false } }
        }
        else { Send-Response 404 'Introuvable' 'text/plain; charset=utf-8' }
    } catch {
        Write-Line ("Erreur : " + $_.Exception.Message) 'Red'
        try { Send-Json 200 @{ status = 0; text = 'Erreur du relais : ' + $_.Exception.Message } } catch {}
    }
}

Write-Host ''
Write-Host '  Outil OneStream - relais local' -ForegroundColor Cyan
Write-Host "  Adresse : $Origin/"
Write-Host "  Journaux : $LogDir"
if ($State.AllowFileFound) { Write-Host ("  Serveurs autorises : " + ($Allow -join ', ')) }
else { Write-Host '  Attention : serveurs-autorises.txt absent, tout serveur https est accepte.' -ForegroundColor Yellow }
Write-Host '  NE FERMEZ PAS cette fenetre pendant l''utilisation. La fermer arrete l''outil.' -ForegroundColor Yellow
Write-Host ''
if (-not $NoBrowser) { Start-Process "$Origin/" }

$pool = [runspacefactory]::CreateRunspacePool(1, 8)
$pool.Open()
$running = New-Object System.Collections.ArrayList
while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $ps = [powershell]::Create()
    $ps.RunspacePool = $pool
    [void]$ps.AddScript($Handler).AddArgument($ctx).AddArgument($State)
    [void]$running.Add(@{ ps = $ps; handle = $ps.BeginInvoke() })
    for ($i = $running.Count - 1; $i -ge 0; $i--) {
        $job = $running[$i]
        if ($job.handle.IsCompleted) {
            try { [void]$job.ps.EndInvoke($job.handle) } catch { }
            $job.ps.Dispose()
            $running.RemoveAt($i)
        }
    }
}
