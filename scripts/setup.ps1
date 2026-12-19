# Installer that ships inside the setup zip (next to the "Voucher Entry" folder).
# Copies the app to the user's Programs folder and creates shortcuts. No admin rights needed.
# Voucher data in %APPDATA%\Voucher Entry is never touched.

$ErrorActionPreference = 'Stop'
$src  = Join-Path $PSScriptRoot 'Voucher Entry'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\Voucher Entry'
$exe  = Join-Path $dest 'Voucher Entry.exe'

try {
    if (-not (Test-Path (Join-Path $src 'Voucher Entry.exe'))) {
        throw 'The "Voucher Entry" folder is missing. Extract the whole zip first, then run the installer from the extracted folder.'
    }
    if (Get-Process -Name 'Voucher Entry' -ErrorAction SilentlyContinue) {
        throw 'Voucher Entry is open. Close it, then run the installer again.'
    }
    Write-Host 'Installing Voucher Entry...'
    if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
    New-Item -ItemType Directory -Force $dest | Out-Null
    Copy-Item -Recurse -Force (Join-Path $src '*') $dest
    # Files from a downloaded zip carry an "from the internet" mark; remove it from the installed copy.
    Get-ChildItem -Recurse -File $dest | Unblock-File

    $shell = New-Object -ComObject WScript.Shell
    foreach ($l in @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voucher Entry.lnk'),
                     (Join-Path ([Environment]::GetFolderPath('Programs')) 'Voucher Entry.lnk'))) {
        $s = $shell.CreateShortcut($l)
        $s.TargetPath = $exe
        $s.WorkingDirectory = $dest
        $s.Description = 'Journal and check voucher entry'
        $s.Save()
    }
    Write-Host ''
    Write-Host 'Done. Open "Voucher Entry" from the desktop or the Start menu.'
    Write-Host 'Updates will be offered inside the app ("Update now").'
} catch {
    Write-Host ''
    Write-Host ('Install failed: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
