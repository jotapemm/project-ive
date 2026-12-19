# Cria o atalho "iVE" na area de trabalho, ate existir o instalador.
#   npm run atalho
#   npm run atalho-demonstracao    (o do escritorio ficticio)
# (Sem acento aqui dentro: o PowerShell 5 le .ps1 sem BOM como ANSI.)
param([string]$Destino = [Environment]::GetFolderPath('Desktop'), [switch]$Demonstracao)

$app = $PSScriptRoot
$electron = Join-Path $app 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) { throw "Falta instalar: rode npm install em $app" }

$nome = if ($Demonstracao) { 'iVE demonstracao' } else { 'iVE' }
$lugar = Join-Path $Destino "$nome.lnk"
# O Windows nao separa maiuscula de minuscula: por cima de um "IVE" antigo, o
# nome velho ficaria.
if (Test-Path $lugar) { Remove-Item $lugar }
$atalho = (New-Object -ComObject WScript.Shell).CreateShortcut($lugar)
$atalho.TargetPath = $electron
$atalho.Arguments = "`"$app`""
if ($Demonstracao) { $atalho.Arguments += ' --demonstracao' }
$atalho.WorkingDirectory = Split-Path $app
$atalho.IconLocation = Join-Path $app 'icones\rosto.ico'
$atalho.Description = $nome
$atalho.Save()
"Atalho criado: $($atalho.FullName)"
