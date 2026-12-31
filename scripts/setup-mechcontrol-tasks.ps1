#Requires -RunAsAdministrator
<#
.SYNOPSIS
    ACKDeck MechControl Gorev Zamanlayici gorevlerini guvenli izinlerle kurar.
.DESCRIPTION
    scripts\ackdeck-apply.ps1 dosyasini C:\ProgramData\ACKDeck\ackdeck-apply.ps1
    konumuna kopyalar, klasor ve dosya ACL izinlerini yalnizca SYSTEM ve
    Administrators yazabilecek sekilde (Users: Read+Execute) kilitler ve
    5 adet yonetici yetkili (RunLevel Highest) Gorev Zamanlayici gorevi olusturur.
#>

$ErrorActionPreference = 'Stop'

$sourceScript = Join-Path $PSScriptRoot 'ackdeck-apply.ps1'
$secureDir = 'C:\ProgramData\ACKDeck'
$applyScript = Join-Path $secureDir 'ackdeck-apply.ps1'
$legacyScript = 'C:\Tools\MechControl\ackdeck-apply.ps1'
$mechDir = 'C:\Tools\MechControl'

if (-not (Test-Path -LiteralPath $sourceScript)) {
    throw "Kaynak script bulunamadi: $sourceScript"
}
if (-not (Test-Path -LiteralPath (Join-Path $mechDir 'MechControl.exe'))) {
    throw "MechControl.exe bulunamadi: $mechDir"
}

if (-not (Test-Path -LiteralPath $secureDir)) {
    New-Item -ItemType Directory -Path $secureDir -Force | Out-Null
}

Copy-Item -LiteralPath $sourceScript -Destination $applyScript -Force

# Klasor ve script ACL kilitleme: yalnizca SYSTEM/Administrators yazabilir, Users sadece okuyup calistirabilir
$dirAcl = New-Object System.Security.AccessControl.DirectorySecurity
$dirAcl.SetAccessRuleProtection($true, $false)
$dirAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(
    'NT AUTHORITY\SYSTEM', 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
$dirAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(
    'BUILTIN\Administrators', 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
$dirAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(
    'BUILTIN\Users', 'ReadAndExecute', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
Set-Acl -LiteralPath $secureDir -AclObject $dirAcl

$fileAcl = New-Object System.Security.AccessControl.FileSecurity
$fileAcl.SetAccessRuleProtection($true, $false)
$fileAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(
    'NT AUTHORITY\SYSTEM', 'FullControl', 'Allow')))
$fileAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(
    'BUILTIN\Administrators', 'FullControl', 'Allow')))
$fileAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule(
    'BUILTIN\Users', 'ReadAndExecute', 'Allow')))
Set-Acl -LiteralPath $applyScript -AclObject $fileAcl

# Eski konumda kalan yazilabilir script varsa temizle
if (Test-Path -LiteralPath $legacyScript) {
    Remove-Item -LiteralPath $legacyScript -Force -ErrorAction SilentlyContinue
    Write-Host "[TEMIZLENDI] Eski konum silindi: $legacyScript" -ForegroundColor Yellow
}

# MechControl klasorunu de kilitle: once klasore (OI)(CI) izinlerini ver, sonra alt dosyalari kalitima sifirla
icacls $mechDir /inheritance:r /grant:r "NT AUTHORITY\SYSTEM:(OI)(CI)F" "BUILTIN\Administrators:(OI)(CI)F" "BUILTIN\Users:(OI)(CI)RX" | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "MechControl klasor izinleri kilitlenemedi: $mechDir"
}
icacls "$mechDir\*" /reset /T /C | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "MechControl alt dosya izinleri sifirlanamadi: $mechDir"
}
Write-Host "[OK] MechControl klasoru kilitlendi: $mechDir (SYSTEM/Administrators: Full, Users: RX)" -ForegroundColor Green

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$userAccount = $identity.Name
$userSid = $identity.User.Value

$tasks = @(
    @{ Name = 'ACKDeck-Battery-80';   Args = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$applyScript`" -ChargeLimit 80" }
    @{ Name = 'ACKDeck-Battery-Full'; Args = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$applyScript`" -ChargeLimit 100" }
    @{ Name = 'ACKDeck-Profile-3';    Args = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$applyScript`" -ProfileSlot 3" }
    @{ Name = 'ACKDeck-Profile-4';    Args = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$applyScript`" -ProfileSlot 4" }
    @{ Name = 'ACKDeck-Profile-5';    Args = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$applyScript`" -ProfileSlot 5" }
)

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 1)

$principal = New-ScheduledTaskPrincipal `
    -UserId $userAccount `
    -LogonType Interactive `
    -RunLevel Highest

$scheduler = New-Object -ComObject 'Schedule.Service'
$scheduler.Connect()
$rootFolder = $scheduler.GetFolder('\')

foreach ($t in $tasks) {
    $action = New-ScheduledTaskAction `
        -Execute 'powershell.exe' `
        -Argument $t.Args `
        -WorkingDirectory $mechDir

    Register-ScheduledTask `
        -TaskName $t.Name `
        -Action $action `
        -Principal $principal `
        -Settings $settings `
        -Force | Out-Null

    # Normal (medium-integrity) kullanicinin schtasks /run ile calistirabilmesi icin GRGX izni ekle
    $comTask = $rootFolder.GetTask($t.Name)
    $sddl = $comTask.GetSecurityDescriptor(0xF)
    $ace = "(A;;GRGX;;;$userSid)"
    if ($sddl -notlike "*$ace*") {
        if ($sddl -match 'S:') {
            $sddl = $sddl -replace 'S:', "${ace}S:"
        } else {
            $sddl = "$sddl$ace"
        }
        $comTask.SetSecurityDescriptor($sddl, 0)
    }

    Write-Host "[OK] $($t.Name) hazirlandi ($userAccount)" -ForegroundColor Green
}

Write-Host ''
Write-Host "Guvenli script konumu: $applyScript (yalnizca SYSTEM/Administrators yazabilir)" -ForegroundColor Cyan
Write-Host 'Tum ACKDeck MechControl gorevleri basariyla kuruldu.' -ForegroundColor Cyan
