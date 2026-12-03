$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$broker = Join-Path $root 'Broker'
$probe = Join-Path $PSScriptRoot 'probe-broker.cjs'
node $probe
if ($LASTEXITCODE -eq 0) { exit 0 }
node $probe --loopback-only
if ($LASTEXITCODE -eq 0) {
    throw 'V2 broker is already running but the hotspot listener is unavailable. Stop the existing V2 broker, check the hotspot address, and retry.'
}
$process = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'broker.mjs' -WorkingDirectory $broker -WindowStyle Hidden -PassThru
foreach ($attempt in 1..8) {
    Start-Sleep -Milliseconds 250
    if ($process.HasExited) { throw 'V2 broker could not start. Check port 18884 and the configured hotspot address.' }
    node $probe
    if ($LASTEXITCODE -eq 0) { exit 0 }
}
Stop-Process -Id $process.Id
throw 'V2 broker did not accept its backend credentials.'
