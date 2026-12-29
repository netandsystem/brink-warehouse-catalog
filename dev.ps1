param(
    [int]$ApiPort = 5180,
    [int]$VitePort = 5173,
    [switch]$FrontendOnly
)

$ErrorActionPreference = 'Stop'
$repoRoot = $PSScriptRoot
$frontendDir = Join-Path $repoRoot 'Frontend'
$viteBin = Join-Path $frontendDir 'node_modules\.bin\vite.cmd'

if (-not (Test-Path $viteBin)) {
    throw "No se encontró Vite en '$viteBin'. Ejecuta 'pnpm install' o 'npm install' dentro de Frontend primero."
}

$apiUrl = "http://localhost:$ApiPort"
$backendProc = $null

function Test-PortOpen([int]$Port) {
    try {
        $client = [System.Net.Sockets.TcpClient]::new()
        $async = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
        $connected = $async.AsyncWaitHandle.WaitOne(250, $false) -and $client.Connected
        $client.Close()
        return $connected
    } catch {
        return $false
    }
}

try {
    if (-not $FrontendOnly) {
        if (Test-PortOpen $ApiPort) {
            Write-Host "[backend] Ya hay un servidor escuchando en $apiUrl — se reutilizará." -ForegroundColor Yellow
        } else {
            Write-Host "[backend] Iniciando ASP.NET Core (Local Saint) en $apiUrl..." -ForegroundColor Cyan
            $backendProc = Start-Process -FilePath 'dotnet' `
                -ArgumentList 'watch run --non-interactive --launch-profile "Local Saint"' `
                -WorkingDirectory $repoRoot `
                -PassThru `
                -NoNewWindow
        }
    }

    $env:BRINK_API_URL = $apiUrl
    Write-Host ""
    Write-Host "[frontend] Iniciando Vite con recarga instantánea (HMR)..." -ForegroundColor Green
    Write-Host "  Abre en tu navegador: http://localhost:$VitePort" -ForegroundColor Green
    Write-Host "  API proxy hacia:      $apiUrl" -ForegroundColor DarkGray
    Write-Host "  Presiona Ctrl+C para detener." -ForegroundColor DarkGray
    Write-Host ""

    Push-Location $frontendDir
    try {
        & $viteBin --host --port $VitePort
    } finally {
        Pop-Location
    }
} finally {
    if ($backendProc -and -not $backendProc.HasExited) {
        Write-Host "`n[backend] Deteniendo ASP.NET Core..." -ForegroundColor Yellow
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
