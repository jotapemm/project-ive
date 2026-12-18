# Cria o atalho "IVE" na area de trabalho, ate existir o instalador.
#   npm run atalho
# (Sem acento aqui dentro: o PowerShell 5 le .ps1 sem BOM como ANSI.)
param([string]$Destino = [Environment]::GetFolderPath('Desktop'))

$app = $PSScriptRoot
$electron = Join-Path $app 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) { throw "Falta instalar: rode npm install em $app" }

$atalho = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $Destino 'IVE.lnk'))
$atalho.TargetPath = $electron
$atalho.Arguments = "`"$app`""
$atalho.WorkingDirectory = Split-Path $app
$atalho.IconLocation = Join-Path $app 'icones\ive.ico'
$atalho.Description = 'IVE'
$atalho.Save()
"Atalho criado: $($atalho.FullName)"
