# Lance les commandes embarquees dans l'extension sur le depot du modpack.
param([string]$RepoRoot, [string]$Script)

# Le script d'entree n'utilise pas CmdletBinding : les options de la commande restent dans $args.
if (-not $RepoRoot) { throw 'Dossier du modpack manquant.' }
$env:CURSEFORGE_MOD_MANAGER_REPO_ROOT = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($RepoRoot)
if (-not [IO.File]::Exists((Join-Path $env:CURSEFORGE_MOD_MANAGER_REPO_ROOT 'mods.json'))) {
    Write-Error 'mods.json introuvable dans le dossier du modpack.'
    exit 1
}
$file = Join-Path $PSScriptRoot "$Script.ps1"
if (-not $Script -or $Script -in 'common', 'run', 'mod-icons' -or -not (Test-Path -LiteralPath $file)) {
    if ($Script) { Write-Host "Commande inconnue : $Script" -ForegroundColor Red }
    Write-Host "Utilisation : mp <commande> [options]`n"
    foreach ($f in Get-ChildItem -LiteralPath $PSScriptRoot -Filter *.ps1 | Where-Object { $_.BaseName -notin 'common', 'run', 'mod-icons' }) {
        Write-Host ('  {0,-10} {1}' -f $f.BaseName, ((Get-Content -LiteralPath $f.FullName -TotalCount 1) -replace '^#\s*'))
    }
    exit 1
}
# Processus separe : son code de sortie est celui du script (en direct, on recupererait celui du dernier robocopy)
powershell -NoProfile -ExecutionPolicy Bypass -File $file @args
exit $LASTEXITCODE
