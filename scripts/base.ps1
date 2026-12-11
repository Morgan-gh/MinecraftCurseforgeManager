# Change la reference du modpack (base/) : nos modifs = ce qui differe de ce profil CurseForge
#   mp base "All of Create Aeronautics"   (nom ou dossier d'un profil installe ; le repo et notre profil ne bougent pas)
#   mp base -Clear                         (plus de reference : seuls kubejs/assets|data comptent comme modifs)
# A envoyer ensuite sur GitHub avec mp sync.
param([Parameter(Position = 0)][string]$From, [switch]$Clear)
. "$PSScriptRoot\common.ps1"
if ($Clear) {
    if (Test-Path -LiteralPath $BaseRoot) { Remove-Item -Recurse -Force -LiteralPath $BaseRoot }
    Write-Host 'Reference retiree (base/ supprime).'
} else {
    if (-not $From) { throw 'Indique le profil CurseForge : mp base "<nom du profil>" (ou -Clear).' }
    Save-Base (Find-Profile $From)
}
& "$PSScriptRoot\index.ps1" | Out-Host
