# CurseForge <-> GitHub : envoie les modifs du profil, recupere celles des autres, met le profil a jour (-NoGit : sans GitHub)
#   -From github      : GitHub fait foi, le profil est mis a jour sans envoyer ses modifs
#   -From curseforge  : le profil fait foi, il est exporte et pousse meme apres un git pull a la main
param([string]$Instance, [switch]$NoGit, [ValidateSet('both', 'github', 'curseforge')][string]$From = 'both',
    [switch]$Prepared, [hashtable]$ApprovedRemovals = @{}, [switch]$KeepUnlisted)
. "$PSScriptRoot\common.ps1"
$Instance = Resolve-Instance $Instance
if (-not (Test-Path -LiteralPath (Join-Path $Instance 'mods'))) {
    throw "Instance introuvable : $Instance`nPremiere installation : lance mp pack et importe le zip dans CurseForge (ou passe -Instance)."
}
function Invoke-Git { git -C $RepoRoot @args; if ($LASTEXITCODE) { throw "git $args a echoue" } }
# Commit du repo au dernier sync : si le repo a bouge depuis (git pull a la main), le profil est en retard et l'exporter
# effacerait les modifs recues. On n'exporte donc que si le profil correspond au repo.
$marker = Join-Path $Instance '.repo-sync'

if (-not $NoGit) {
    $head = (git -C $RepoRoot rev-parse HEAD)
    $last = if (Test-Path -LiteralPath $marker) { (Get-Content -LiteralPath $marker -TotalCount 1).Trim() } else { '' }
    $dirty = git -C $RepoRoot status --porcelain
    if ($dirty -and $From -eq 'curseforge') {
        # base/, scripts... : l'export n'y touche pas. Ce qu'il remplace (mods.json, overrides/, mod-patches/) reste dans ce commit.
        Invoke-Git add -A
        Invoke-Git commit -q -m "Modifs du repo ($env:USERNAME)"
        $lost = @($dirty | ForEach-Object { $_.Substring(3).Trim('"') } | Where-Object { $_ -match '^(mods\.json|MODS\.md|overrides/|mod-patches/)' })
        Write-Host 'Tes modifs du repo sont commitees.'
        if ($lost) { Write-Warning "Le profil fait foi : ces fichiers modifies a la main vont etre remplaces par ceux du profil (recuperables dans le commit precedent) :`n  $($lost -join "`n  ")" }
        $dirty = $null
    }
    if ($dirty) {
        # Modifs faites a la main dans le repo (overrides/, mods.json...) : l'export les ecraserait avec le profil
        Invoke-Git add -A
        Invoke-Git commit -q -m "Modifs du repo ($env:USERNAME)"
        Write-Host 'Tes modifs du repo sont commitees (celles du profil CurseForge partiront au prochain mp sync)'
    } elseif ($From -eq 'github') {
        Write-Host 'GitHub -> profil : les modifs de ton profil CurseForge ne sont pas envoyees'
    } elseif ($last -eq $head -or $From -eq 'curseforge') {
        if ($last -ne $head) { Write-Warning 'Le profil fait foi : ce que le repo a recu depuis ton dernier sync est remplace par ton profil.' }
        # 1. Profil -> repo -> commit
        & "$PSScriptRoot\export.ps1" -Instance $Instance | Out-Null
        Invoke-Git add -A
        git -C $RepoRoot diff --cached --quiet
        if ($LASTEXITCODE) { Invoke-Git commit -q -m "Modifs du profil CurseForge ($env:USERNAME)"; Write-Host 'Tes modifs CurseForge sont commitees' }
        else { Write-Host 'Pas de modif dans ton profil CurseForge' }
    } else {
        Write-Warning 'Profil pas synchronise avec le repo depuis le dernier git pull : ses modifs ne sont pas envoyees cette fois (mp sync -From curseforge pour les envoyer quand meme).'
    }
    # 2. Recupere celles des autres
    git -C $RepoRoot pull -q --no-rebase
    if ($LASTEXITCODE) { throw "git pull a echoue (conflit ?). Regle-le (git status), puis relance mp sync." }
}

$list = Get-ModList

# 1. Mods : telecharge les manquants, active/desactive selon la liste
$added = 0
$need = [Collections.Generic.List[object]]::new()
$patchById = @{}
if ($Prepared) { foreach ($p in Get-Patches) { $patchById["$($p.meta.projectID)"] = $p } }
foreach ($m in $list.mods) {
    $dir = [IO.Directory]::CreateDirectory((Join-Path $Instance $m.folder)).FullName
    $on = [IO.Path]::Combine($dir, $m.fileName)
    $off = "$on.disabled"
    $want = if ($m.enabled) { $on } else { $off }
    $other = if ($m.enabled) { $off } else { $on }
    if ($Prepared -and (([IO.File]::Exists($want) -or [IO.File]::Exists($other)) -and -not (Test-ProfileAddon $m $Instance $patchById))) {
        if (Test-AddonCached $m) {
            $backup = Join-Path $Instance 'mods-backup'
            [void][IO.Directory]::CreateDirectory($backup)
            foreach ($old in @($want, $other)) {
                if ([IO.File]::Exists($old)) {
                    [IO.File]::Move($old, (Join-Path $backup "$([guid]::NewGuid().ToString('N').Substring(0, 8))-$([IO.Path]::GetFileName($old))"))
                }
            }
        } else {
            Write-Warning "$($m.fileName) : la version attendue est introuvable, le fichier local est conserve."
            continue
        }
    }
    if ([IO.File]::Exists($want)) { continue }
    if ([IO.File]::Exists($other)) { [IO.File]::Move($other, $want); continue }
    $need.Add(@{ m = $m; to = $want })
}
# Les mods sans URL viennent du dossier de synchronisation ou du cache.
$manual = @($need | Where-Object { $_.m.projectID -lt 0 -and -not $_.m.url })
$sharedAdded = 0
foreach ($n in $manual) {
    if ((Test-AddonCached $n.m) -or (-not $Prepared -and (Save-SharedAddon $n.m))) {
        Copy-Item -LiteralPath (Join-Path $CacheDir "$($n.m.fileID)") -Destination $n.to
        $sharedAdded++
        continue
    }
    Write-Warning "$($n.m.fileName) : version exacte introuvable. Verifie le dossier partage ou copie le jar dans $($n.m.folder)/ du profil."
}
$need = @($need | Where-Object { $manual -notcontains $_ })
if (-not $Prepared) { Save-AddonFiles @($need | ForEach-Object { $_.m }) }  # en parallele
foreach ($n in $need) {
    if (-not (Test-AddonCached $n.m)) {
        Write-Warning "$($n.m.fileName) : fichier introuvable."
        continue
    }
    Copy-Item -LiteralPath (Join-Path $CacheDir "$($n.m.fileID)") -Destination $n.to
    $added++
}
Write-Host "Mods : $added telecharge(s)"
if ($sharedAdded) { Write-Host "Mods locaux : $sharedAdded copie(s) depuis le dossier partage ou le cache" }
Register-ProfileAddons $Instance $list.mods  # mods hors CurseForge : visibles dans l'app CurseForge

# 2. Mods retires de la liste : deplaces (pas supprimes) dans mods-removed/
$trash = Join-Path $Instance 'mods-removed'
if (-not $KeepUnlisted) {
    foreach ($f in Get-RetiredModFiles $Instance $list.mods) {
        if ($Prepared -and (-not $ApprovedRemovals[$f.Name] -or $ApprovedRemovals[$f.Name] -ne (Get-Sha1 $f.FullName))) { continue }
        New-Item -ItemType Directory -Force $trash | Out-Null
        $target = Join-Path $trash $f.Name
        if ([IO.File]::Exists($target)) { $target = Join-Path $trash "$([guid]::NewGuid().ToString('N').Substring(0, 8))-$($f.Name)" }
        [IO.File]::Move($f.FullName, $target)
        Write-Host "  retire : $($f.Name) (dans mods-removed/)"
    }
}

# 3. Configs
$ov = Join-Path $RepoRoot 'overrides'
if (Test-Path $ov) { robocopy $ov $Instance /E /NJH /NJS /NFL /NDL /NP | Out-Null; Write-Host 'Configs (overrides/) copiees' }

# 4. Nos modifications de mods
$failed = 0
foreach ($p in Get-Patches) {
    $m = $list.mods | Where-Object { $_.projectID -eq $p.meta.projectID -and $_.fileID -eq $p.meta.fileID } | Select-Object -First 1
    if ($Prepared -and (-not $m -or -not (Find-Jar (Join-Path $Instance 'mods') $m.fileName))) { continue }
    if (-not (Sync-Patch $p $Instance)) { $failed++ }
}
Save-Sha1Cache
if ($failed) { Write-Warning "$failed patch(s) non applique(s)"; exit 1 }
Write-Host 'Instance a jour.'

if (-not $NoGit) {
    # 3. Envoie sur GitHub, et retient que le profil correspond a ce commit
    Invoke-Git push -q --recurse-submodules=on-demand  # pousse aussi les commits de vscode/ que ce commit reference
    Write-Utf8NoBom $marker (git -C $RepoRoot rev-parse HEAD)
    Write-Host 'GitHub a jour.'
}
if ($Prepared) { exit 0 }
