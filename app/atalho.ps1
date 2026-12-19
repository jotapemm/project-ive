# Cria o atalho "iVE" na area de trabalho, ate existir o instalador.
#   npm run atalho
# (Sem acento aqui dentro: o PowerShell 5 le .ps1 sem BOM como ANSI.)
param([string]$Destino = [Environment]::GetFolderPath('Desktop'))

$app = $PSScriptRoot
$electron = Join-Path $app 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) { throw "Falta instalar: rode npm install em $app" }

$lugar = Join-Path $Destino 'iVE.lnk'
# O Windows nao separa maiuscula de minuscula: por cima de um "IVE" antigo, o
# nome velho ficaria.
if (Test-Path $lugar) { Remove-Item $lugar }
$atalho = (New-Object -ComObject WScript.Shell).CreateShortcut($lugar)
$atalho.TargetPath = $electron
$atalho.Arguments = "`"$app`""
$atalho.WorkingDirectory = Split-Path $app
$atalho.IconLocation = Join-Path $app 'icones\rosto.ico'
$atalho.Description = 'iVE'
$atalho.Save()
"Atalho criado: $($atalho.FullName)"
