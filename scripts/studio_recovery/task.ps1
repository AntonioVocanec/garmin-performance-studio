# Invoked by the loopback recovery controller with installation-time pins.
# There is one target and one action. No task registration or stop operation.
$ErrorActionPreference = 'Stop'
function Get-PinHash([byte[]]$Bytes) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($Bytes)).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
$task = Get-ScheduledTask -TaskName 'Garmin Performance Studio' -TaskPath '\'
$xml = Export-ScheduledTask -TaskName 'Garmin Performance Studio' -TaskPath '\'
if ((Get-PinHash ([Text.Encoding]::UTF8.GetBytes($xml))) -cne $env:STUDIO_TASK_PIN) { throw 'Task changed' }
$root = (Resolve-Path -LiteralPath $env:STUDIO_TARGET).Path
if ($task.Actions.Count -ne 1 -or (Resolve-Path -LiteralPath $task.Actions[0].WorkingDirectory).Path -ne $root) { throw 'Wrong task root' }
$launcher = [regex]::Match($task.Actions[0].Arguments, '(?i)"(?<path>[^"]*start-server\.pyw)"').Groups['path'].Value
if (-not $launcher -or (Get-PinHash ([IO.File]::ReadAllBytes($launcher))) -cne $env:STUDIO_LAUNCHER_PIN) { throw 'Launcher changed' }
$python = Join-Path (Split-Path -Parent $task.Actions[0].Execute) 'python.exe'
if ((Get-PinHash ([IO.File]::ReadAllBytes($python))) -cne $env:STUDIO_PYTHON_PIN) { throw 'Python changed' }
foreach ($scope in @('User', 'Machine')) {
    $db = [Environment]::GetEnvironmentVariable('GARMIN_DASHBOARD_DB_PATH',$scope)
    $port = [Environment]::GetEnvironmentVariable('GARMIN_DASHBOARD_PORT',$scope)
    $bind = [Environment]::GetEnvironmentVariable('GARMIN_DASHBOARD_HOST',$scope)
    if (($db -and $db -ne (Join-Path $root 'garmin-dashboard.sqlite3')) -or ($port -and $port -ne '8787') -or ($bind -and $bind -ne '127.0.0.1')) { throw 'Override' }
}
if ($task.State -ne 'Ready') { throw 'Task unavailable' }
if (@(Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 8787).Count) { throw 'Port in use' }
$children = Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='pythonw.exe'"
$runtime = (Get-Content -Raw -LiteralPath (Join-Path $root '.studio-load-ratio.json') -Encoding UTF8 | ConvertFrom-Json).launcher
if (-not $runtime) { throw 'Missing companion' }
foreach ($p in $children) {
    if ($p.CommandLine -and ($p.CommandLine.Contains($runtime) -or $p.CommandLine.Contains($launcher) -or
        $p.CommandLine -match '(?i)([ /\\"]|^)server\.py(\s|"|$)')) { throw 'Worker present' }
}
if ($env:STUDIO_ACTION -eq 'start') {
    if ((Get-ScheduledTask -TaskName 'Garmin Performance Studio' -TaskPath '\').State -ne 'Ready') { throw 'State changed' }
    Start-ScheduledTask -TaskName 'Garmin Performance Studio' -TaskPath '\'
    'starting'
} elseif ($env:STUDIO_ACTION -eq 'check') { 'stopped' }
else { throw 'Unsupported operation' }
