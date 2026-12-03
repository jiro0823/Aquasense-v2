$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ip = (Read-Host 'Laptop IPv4 address on the V2 hotspot').Trim()
if ($ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' -or
    $ip -notin [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()).IPAddressToString) {
    throw 'Connect the laptop to the hotspot and enter its private IPv4 address.'
}
$ssid = Read-Host 'V2 hotspot Wi-Fi name'
if (!$ssid -or [Text.Encoding]::UTF8.GetByteCount($ssid) -gt 32) { throw 'Invalid Wi-Fi name.' }
$secure = Read-Host 'V2 hotspot Wi-Fi password' -AsSecureString
$password = [Net.NetworkCredential]::new('', $secure).Password
if (!$password) { throw 'Enter the hotspot password.' }
$settings = @{ WIFI_SSID=$ssid; WIFI_PASSWORD=$password; V2_BROKER_HOST=$ip; BACKEND_HTTP_URL="http://${ip}:5102/api/v1" }
$headers = @('include/secrets', 'arduino/AquaSense_ESP32', 'reference/arduino-water-monitor') | ForEach-Object { Join-Path $root "Hardware/$_/Secrets.h" }
$encoding = [Text.UTF8Encoding]::new($false)
$updates = @{}
foreach ($header in $headers) {
    $content = [IO.File]::ReadAllText($header)
    foreach ($key in $settings.Keys) {
        $pattern = '(?m)^(constexpr const char\* ' + $key + ' = ).*;(\r?)$'
        if ([regex]::Matches($content,$pattern).Count -ne 1) { throw "Missing $key in $header" }
        $literal = ConvertTo-Json -InputObject $settings[$key] -Compress
        $content = [regex]::Replace($content, $pattern, {param($m) $m.Groups[1].Value + $literal + ';' + $m.Groups[2].Value})
    }
    $updates[$header] = $content
}
foreach ($relative in 'Broker/.env', 'Backend/.env') {
    $file = Join-Path $root $relative
    $config = [IO.File]::ReadAllText($file)
    if ($config -notmatch '(?m)^V2_HOTSPOT_IP=.*$') { throw "Hotspot setting missing in $relative" }
    $updates[$file] = [regex]::Replace($config,'(?m)^V2_HOTSPOT_IP=[^\r\n]*',"V2_HOTSPOT_IP=$ip")
}
foreach ($file in $updates.Keys) { [IO.File]::WriteAllText($file, $updates[$file], $encoding) }
Write-Host 'V2 hotspot configured. Restart the V2 broker and build the firmware for the new board.'
