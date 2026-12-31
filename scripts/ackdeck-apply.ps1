param(
    [ValidateSet(80, 100)]
    [int]$ChargeLimit,

    [ValidateSet(3, 4, 5)]
    [int]$ProfileSlot
)

$ErrorActionPreference = 'Stop'

if (-not $PSBoundParameters.ContainsKey('ChargeLimit') -and -not $PSBoundParameters.ContainsKey('ProfileSlot')) {
    throw 'En az bir parametre gerekli: -ChargeLimit <80|100> veya -ProfileSlot <3|4|5>'
}

$mechDir = 'C:\Tools\MechControl'
$settingsPath = Join-Path $mechDir 'settings.json'
$exePath = Join-Path $mechDir 'MechControl.exe'

if (-not (Test-Path -LiteralPath $settingsPath)) {
    throw "settings.json bulunamadi: $settingsPath"
}
if (-not (Test-Path -LiteralPath $exePath)) {
    throw "MechControl.exe bulunamadi: $exePath"
}

$mutex = New-Object System.Threading.Mutex($false, 'Global\ACKDeckMechControlApply')
$acquired = $false

try {
    $acquired = $mutex.WaitOne([TimeSpan]::FromSeconds(10))
    if (-not $acquired) {
        throw 'Baska bir MechControl degisikligi suruyor.'
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $raw = [System.IO.File]::ReadAllText($settingsPath, $utf8NoBom)
    $parsed = $raw | ConvertFrom-Json

    if ($PSBoundParameters.ContainsKey('ChargeLimit')) {
        $parsed | Add-Member -NotePropertyName 'chargeLimit' -NotePropertyValue $ChargeLimit -Force
    }
    if ($PSBoundParameters.ContainsKey('ProfileSlot')) {
        $parsed | Add-Member -NotePropertyName 'lastProfile' -NotePropertyValue $ProfileSlot -Force
    }

    $updated = ($parsed | ConvertTo-Json -Depth 10) + "`r`n"

    # Normal kapatma bellekteki eski ayarlari diske geri yazabilecegi icin -Force ile kapat
    Get-Process -Name 'MechControl' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

    $stopDeadline = (Get-Date).AddSeconds(3)
    while ((Get-Process -Name 'MechControl' -ErrorAction SilentlyContinue) -and (Get-Date) -lt $stopDeadline) {
        Start-Sleep -Milliseconds 100
    }
    if (Get-Process -Name 'MechControl' -ErrorAction SilentlyContinue) {
        throw 'MechControl.exe kapatilamadi; settings.json degistirilmedi.'
    }

    $tempPath = "$settingsPath.ackdeck.tmp"
    [System.IO.File]::WriteAllText($tempPath, $updated, $utf8NoBom)
    Move-Item -LiteralPath $tempPath -Destination $settingsPath -Force

    $proc = Start-Process -FilePath $exePath -WorkingDirectory $mechDir -PassThru

    $startDeadline = (Get-Date).AddSeconds(4)
    $started = $false
    while ((Get-Date) -lt $startDeadline) {
        if ($proc -and (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue)) {
            $started = $true
            break
        }
        Start-Sleep -Milliseconds 150
    }
    if (-not $started) {
        throw 'MechControl.exe yeniden baslatilamadi.'
    }
}
finally {
    if ($acquired) {
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
