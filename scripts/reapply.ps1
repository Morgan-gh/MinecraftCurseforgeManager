# Remet nos modifs d'un mod (configs, modeles/textures/recettes KubeJS, patch de code) dans le profil CurseForge
#   mp reapply -Mod create      mp reapply -All
param([string]$Mod, [switch]$All, [string]$Instance)
. "$PSScriptRoot\common.ps1"
if (-not $Mod -and -not $All) { throw 'Precise -Mod <mod> ou -All' }
$Instance = Resolve-Instance $Instance
$m = if ($Mod) { Find-ModEntry $Mod }
$files = @(Get-PackModifs (Get-ModFacts $Instance) | Where-Object { $All -or $_.owner -eq "$($m.projectID)" })
foreach ($x in $files) {
    $dst = Join-Path $Instance $x.rel
    New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
    Copy-Item -LiteralPath $x.path -Destination $dst -Force
    Write-Host "  $($x.rel)"
}
$n = 0
foreach ($p in Get-Patches | Where-Object { $All -or "$($_.meta.projectID)" -eq "$($m.projectID)" }) { [void](Sync-Patch $p $Instance); $n++ }
$who = if ($All) { 'tous les mods' } else { $m.name }
Write-Host "$who : $($files.Count) fichier(s) et $n patch(s) remis dans le profil."
