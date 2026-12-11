# Run TraceBack from this PC and share it on a free public https link (Cloudflare quick tunnel).
#   powershell -ExecutionPolicy Bypass -File scripts\start_public.ps1
# Press Ctrl+C to stop; the link stops working and the app shuts down.
# The link changes every time this script starts.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 8765

$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { throw "Python environment not found at $py. See README > Quick start." }
if (-not (Test-Path (Join-Path $root 'models\detector.onnx'))) {
    Write-Host 'Model files missing - downloading them from the GitHub Release...'
    & $py (Join-Path $root 'scripts\fetch_models.py')
}
if (-not (Test-Path (Join-Path $root 'frontend\dist\index.html'))) {
    Write-Host 'Building the website...'
    npm --prefix (Join-Path $root 'frontend') run build
}
$cf = @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe") |
      Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $cf) { throw 'cloudflared not found. Install it with:  winget install Cloudflare.cloudflared' }

Write-Host "Starting TraceBack on http://localhost:$port ..."
$app = Start-Process -FilePath $py -PassThru -NoNewWindow -ArgumentList @(
    '-m', 'uvicorn', 'app.main:app', '--app-dir', (Join-Path $root 'backend'),
    '--host', '127.0.0.1', '--port', "$port", '--proxy-headers', '--forwarded-allow-ips', '127.0.0.1')
try {
    for ($i = 0; $i -lt 90; $i++) {
        try { Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep 1 }
    }
    Write-Host ''
    Write-Host 'Opening the public link. Look for the line ending in  .trycloudflare.com  below.' -ForegroundColor Cyan
    Write-Host ''
    & $cf tunnel --no-autoupdate --url "http://127.0.0.1:$port"
}
finally {
    if ($app -and -not $app.HasExited) { Stop-Process -Id $app.Id -Force }
    Write-Host 'TraceBack stopped.'
}
