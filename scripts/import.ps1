# Un modpack installe dans CurseForge devient le pack, nos modifs par-dessus, et part sur GitHub
#   mp import "All of Create Aeronautics"     (nom du profil dans CurseForge, ou chemin de son dossier ; -NoGit : sans commit ni push)
# Le profil tel quel est garde comme reference dans base/ (c'est ce qui permet de voir nos modifs mod par mod).
# Puis on lui remet nos modifs : fichiers changes par rapport a l'ancienne reference, mods ajoutes/retires/changes
# de version, patchs de code. Ensuite, mp sync travaille avec ce profil.
param([Parameter(Mandatory, Position = 0)][string]$From, [switch]$NoGit, [switch]$PreserveProfileFiles)
. "$PSScriptRoot\common.ps1"

$dir = Find-Profile $From

if (-not $NoGit) {
    if (git -C $RepoRoot status --porcelain) { throw 'Le repo a des modifs pas encore envoyees : lance d''abord mp sync.' }
    git -C $RepoRoot pull -q --no-rebase
    if ($LASTEXITCODE) { throw 'git pull a echoue.' }
}

# La reference doit etre le modpack d'ou vient notre pack (meme Minecraft, meme modloader). Si mp base l'a remplacee
# par un autre pack, on reprend dans git la derniere qui correspondait : sinon tout notre pack passerait pour nos modifs.
$baseMods = Join-Path $BaseRoot 'mods.json'
$before = Get-ModList
if (Test-Path -LiteralPath $baseMods) {
    $b = Read-Json $baseMods
    if ($b.minecraft -ne $before.minecraft -or $b.modLoader -ne $before.modLoader) {
        $sha = git -C $RepoRoot log --format=%H -- base/mods.json | Where-Object {
            $j = (git -C $RepoRoot show "${_}:base/mods.json" 2>$null | Out-String) -replace '^﻿', ''
            if ($j.Trim()) { $j = $j | ConvertFrom-Json; $j.minecraft -eq $before.minecraft -and $j.modLoader -eq $before.modLoader }
        } | Select-Object -First 1
        Remove-Item -Recurse -Force -LiteralPath $BaseRoot
        if ($sha) {
            git -C $RepoRoot checkout $sha -- base
            Write-Host "Reference de notre pack reprise du commit $($sha.Substring(0, 7)) ($($b.name) n'est pas Minecraft $($before.minecraft), $($before.modLoader))"
        } else { Write-Warning "Aucune reference Minecraft $($before.minecraft), $($before.modLoader) dans l'historique : tout overrides/ et tous nos mods seront gardes." }
    }
}

# 1. Nos modifs, mesurees contre l'ancienne reference. Sans reference, tout overrides/ est considere comme a nous.
$hadBase = Test-Path -LiteralPath (Join-Path $BaseRoot 'overrides')
$ov = Join-Path $RepoRoot 'overrides'
$mine = if ($hadBase) { @(Get-ModifiedOverrides) }
elseif (Test-Path $ov) { $root = (Resolve-Path $ov).Path; @(Get-ChildItem -LiteralPath $ov -Recurse -File | ForEach-Object { [pscustomobject]@{ rel = $_.FullName.Substring($root.Length + 1); path = $_.FullName } }) }
$oldBase = @{}; if (Test-Path -LiteralPath $baseMods) { foreach ($b in (Read-Json $baseMods).mods) { $oldBase["$($b.projectID)"] = $b } }
$oldMc = $before.minecraft
$ours = @{}; foreach ($m in $before.mods) { $ours["$($m.projectID)"] = $m }

# Autre modloader (neoforge -> fabric...) : nos jars ne marchent pas dans le nouveau pack, et ce qu'on avait retire
# de l'ancien ne dit rien du nouveau. On garde son contenu tel quel et on liste nos mods a reprendre a la main.
$switch = ((Read-Json (Join-Path $dir 'minecraftinstance.json')).baseModLoader.name -split '-')[0] -ne ($before.modLoader -split '-')[0]
# Configs de l'ancien pack laissees dans ce profil (un mp sync vers lui) : identiques a l'ancienne reference, inutiles ici
if ($switch -and $hadBase -and -not $PreserveProfileFiles) {
    $bov = Join-Path $BaseRoot 'overrides'; $n = 0
    foreach ($d in $OverrideDirs) {
        $p = Join-Path $dir $d
        if (-not (Test-Path -LiteralPath $p)) { continue }
        foreach ($f in Get-ChildItem -LiteralPath $p -Recurse -File) {
            $b = Join-Path $bov $f.FullName.Substring($dir.Length + 1)
            if ((Test-Path -LiteralPath $b) -and (Test-SameFile $b $f.FullName)) { Remove-Item -LiteralPath $f.FullName; $n++ }
        }
    }
    if ($n) { Write-Host "$n fichier(s) de l'ancien pack retires du profil (identiques a l'ancienne reference, recuperables dans git)" }
}

# 2. Nouvelle reference : le profil tel quel
Save-Base $dir

# 3. Nos fichiers par-dessus (ecrasent ceux du profil)
foreach ($x in $mine) {
    $dst = Join-Path $dir $x.rel
    New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
    Copy-Item -LiteralPath $x.path -Destination $dst -Force
}
Write-Host "$(@($mine).Count) fichier(s) a nous remis dans le profil"

# 4. Profil -> repo, puis nos changements de la liste de mods
& "$PSScriptRoot\export.ps1" -Instance $dir | Out-Null
$list = Get-ModList
$new = @{}; foreach ($m in $list.mods) { $new["$($m.projectID)"] = $m }
$mods = [Collections.Generic.List[object]]::new()
foreach ($m in $list.mods) {
    $k = "$($m.projectID)"; $o = $oldBase[$k]; $u = $ours[$k]
    if ($o -and -not $u -and -not $switch) { Write-Host "  retire (comme avant) : $($m.name)"; continue }
    # Ce qu'on avait change (version, activation) est garde, sauf si le nouveau modpack l'a change aussi
    if ($o -and $u -and $u.fileID -ne $o.fileID -and $m.fileID -eq $o.fileID) { foreach ($p in 'fileID', 'fileName', 'sha1') { $m.$p = $u.$p }; Write-Host "  notre version gardee : $($m.name)" }
    if ($o -and $u -and $u.enabled -ne $o.enabled -and $m.enabled -eq $o.enabled) { $m.enabled = $u.enabled }
    if ($u.side) { $m | Add-Member side $u.side -Force }
    $mods.Add($m)
}
# Nos mods ajoutes (sans ancienne reference : tous ceux que le nouveau modpack n'a pas)
foreach ($k in $ours.Keys) {
    if ($new[$k] -or ($oldBase.Count -and $oldBase[$k])) { continue }
    if ($switch) { Write-Warning "$($ours[$k].name) (ajoute par nous, pour $($before.modLoader)) n'est pas repris : ajoute sa version $($list.modLoader) dans CurseForge si elle existe, puis mp sync"; continue }
    $mods.Add($ours[$k]); Write-Host "  ajoute (comme avant) : $($ours[$k].name)"
    if ($list.minecraft -ne $oldMc -or $list.modLoader -ne $before.modLoader) { Write-Warning "$($ours[$k].name) etait pour Minecraft $oldMc, $($before.modLoader) : mets-le a jour dans CurseForge (ou retire-le) puis mp sync" }
}
$list.mods = @(Sort-ByName $mods)
Write-Utf8NoBom $ModsJson ($list | ConvertTo-Json -Depth 5)
Write-ModsDoc

# 5. Profil a jour : mods ajoutes telecharges, retires mis de cote, patchs de code appliques
& "$PSScriptRoot\sync.ps1" -Instance $dir -NoGit -KeepUnlisted:$PreserveProfileFiles | Out-Host
Write-Utf8NoBom $LocalProfile $dir
Write-Host "Profil du pack : $dir (Minecraft $($list.minecraft), $($list.modLoader))"

if (-not $NoGit) {
    git -C $RepoRoot add -A
    git -C $RepoRoot diff --cached --stat | Select-Object -Last 1 | Write-Host
    git -C $RepoRoot commit -q -m "Import du modpack $(Split-Path -Leaf $dir) : Minecraft $($list.minecraft), $($list.modLoader)"
    git -C $RepoRoot push -q
    if ($LASTEXITCODE) { throw 'git push a echoue.' }
    Write-Utf8NoBom (Join-Path $dir '.repo-sync') (git -C $RepoRoot rev-parse HEAD)  # mp sync pourra exporter ce profil
    Write-Host 'GitHub a jour. Les autres : mp sync, puis mettre le meme modloader dans CurseForge (Profile Options) ou importer le zip de mp pack.'
}
