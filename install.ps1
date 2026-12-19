# Installs Voucher Entry for the current Windows user, from this source folder.
# Electron's own program file is copied unchanged (only renamed), so Smart App Control
# still recognises it. The app's code goes in resources\app beside it, started by loader.js,
# which also picks up updates installed later with "Update now".
# Voucher data is NOT stored here: it lives in %APPDATA%\Voucher Entry and is never touched.
# Run again after changing the app to update it. -Dest and -NoShortcuts are for testing.
param(
    [string]$Dest = (Join-Path $env:LOCALAPPDATA 'Programs\Voucher Entry'),
    [switch]$NoShortcuts
)

$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
$exe = Join-Path $Dest 'Voucher Entry.exe'

if (Get-Process -Name 'Voucher Entry' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
    throw 'Voucher Entry is open. Close it, then run this again.'
}
$electron = Join-Path $src 'node_modules\electron\dist'
if (-not (Test-Path (Join-Path $electron 'electron.exe'))) {
    throw 'Electron is missing. Run "npm install" in the voucher-app folder first.'
}
foreach ($f in 'main.js', 'preload.js', 'updater.js', 'loader.js') {
    if (-not (Test-Path (Join-Path $src $f))) { throw "$f is missing from $src." }
}

if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
New-Item -ItemType Directory -Force $Dest | Out-Null
Copy-Item -Recurse -Force (Join-Path $electron '*') $Dest
Rename-Item (Join-Path $Dest 'electron.exe') 'Voucher Entry.exe'
Remove-Item -Force (Join-Path $Dest 'resources\default_app.asar') -ErrorAction SilentlyContinue

$app = Join-Path $Dest 'resources\app'
New-Item -ItemType Directory -Force $app | Out-Null
Copy-Item (Join-Path $src 'main.js'), (Join-Path $src 'preload.js'), (Join-Path $src 'updater.js'), (Join-Path $src 'loader.js') $app
$pub = Join-Path $src 'update-public-key.pem'
if (Test-Path $pub) { Copy-Item $pub $app } else { Write-Warning 'update-public-key.pem not found: this install will not be able to update itself. Run "npm run keygen".' }
Copy-Item -Recurse (Join-Path $src 'renderer') $app
$pkg = Get-Content (Join-Path $src 'package.json') -Raw | ConvertFrom-Json
$min = [ordered]@{ name = $pkg.name; productName = $pkg.productName; version = $pkg.version; main = 'loader.js'; updates = $pkg.updates }
[IO.File]::WriteAllText((Join-Path $app 'package.json'), ($min | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))

if (-not $NoShortcuts) {
    $shell = New-Object -ComObject WScript.Shell
    $links = @(
        (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voucher Entry.lnk'),
        (Join-Path ([Environment]::GetFolderPath('Programs')) 'Voucher Entry.lnk')
    )
    foreach ($l in $links) {
        $s = $shell.CreateShortcut($l)
        $s.TargetPath = $exe
        $s.WorkingDirectory = $Dest
        $s.Description = 'Journal and check voucher entry'
        $s.Save()
    }
    Write-Host 'Shortcuts: Desktop and Start menu ("Voucher Entry").'
}

Write-Host "Installed version $($pkg.version) to $Dest"
Write-Host "Your vouchers are stored in $(Join-Path $env:APPDATA 'Voucher Entry')"
