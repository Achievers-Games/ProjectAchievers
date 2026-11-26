$ErrorActionPreference = 'Stop'
$atelierInstall = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Achievers\Atelier\Application'
$atelierProject = Join-Path $PSScriptRoot 'Atelier.Desktop.csproj'

$atelierExe = Join-Path $atelierInstall 'AtelierDesCartes.exe'
if (Get-Process -Name AtelierDesCartes -ErrorAction SilentlyContinue) {
    throw "Fermez l'Atelier des cartes avant de le mettre à jour."
}

dotnet publish $atelierProject --configuration Release --runtime win-x64 --self-contained true --output $atelierInstall --nologo
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $atelierExe)) {
    throw "La compilation de l'Atelier des cartes a échoué."
}

$atelierMenu = [Environment]::GetFolderPath('Programs')
$atelierShortcuts = New-Object -ComObject WScript.Shell
$atelierShortcut = $atelierShortcuts.CreateShortcut((Join-Path $atelierMenu 'Atelier des cartes.lnk'))
$atelierShortcut.TargetPath = $atelierExe
$atelierShortcut.WorkingDirectory = $atelierInstall
$atelierShortcut.Description = 'Création et retouche de cartes animées'
$atelierShortcut.Save()
Write-Output $atelierExe
