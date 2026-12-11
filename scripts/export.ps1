# Instance CurseForge -> repo : mods.json, MODS.md, overrides/ et mod-patches/ (fichiers modifies dans les jars)
param([string]$Instance)
. "$PSScriptRoot\common.ps1"
$Instance = Resolve-Instance $Instance
if (-not (Test-Path -LiteralPath $Instance)) { throw "Instance introuvable : $Instance" }

$inst = Read-Json (Join-Path $Instance 'minecraftinstance.json')

# 1. mods.json : la liste des mods (source de verite du repo). Le cote choisi a la main (mp side) est garde.
$previous = @{}
if (Test-Path -LiteralPath $ModsJson) { foreach ($p in (Get-ModList).mods) { $previous["$($p.projectID)"] = $p } }
$mods = @(foreach ($o in Get-InstanceMods $Instance) {
        $p = $previous["$($o.projectID)"]
        if ($p.side) { $o['side'] = $p.side }
        if ($p.fileID -eq $o.fileID) {
            foreach ($prop in 'driveId', 'driveImported', 'drivePending') {
                if ($p.PSObject.Properties[$prop]) { $o[$prop] = $p.$prop }
            }
        }
        $o
    })
# Mods hors CurseForge (Modrinth, locaux) : gardes tant que leur jar est dans le profil ; les jars poses a la main sont ajoutes
$cfFiles = @{}; foreach ($o in $mods) { $cfFiles[$o.fileName] = $true }
if (Test-Path -LiteralPath $ModsJson) {
    foreach ($p in (Get-ModList).mods | Where-Object { $_.projectID -lt 0 -and -not $cfFiles[$_.fileName] }) {
        $jar = Find-Jar (Join-Path $Instance $p.folder) $p.fileName
        if ($jar) { $p.enabled = -not $jar.EndsWith('.disabled'); $mods += $p }
    }
}
$mods = @(Sort-ByName ($mods + @(Get-UnlistedMods $Instance $mods)))
# Nom, version et auteur appartiennent au repo (c'est le nom du profil cree a l'import) : on garde ceux de mods.json
$pack = if (Test-Path -LiteralPath $ModsJson) { Get-ModList } else { $inst.manifest }
$list = [ordered]@{
    name      = if ($pack.name) { $pack.name } else { $inst.name }
    version   = if ($pack.version) { $pack.version } else { '1.0' }
    author    = if ($pack.author) { $pack.author } else { '' }
    minecraft = $inst.gameVersion
    modLoader = $inst.baseModLoader.name
    mods      = @($mods)
}
Write-Utf8NoBom $ModsJson ($list | ConvertTo-Json -Depth 5)
Register-ProfileAddons $Instance $mods  # jars poses a la main : visibles dans l'app CurseForge
Write-Host "mods.json : $($mods.Count) addons"

# 2. overrides/ (configs, scripts KubeJS...), sans les sauvegardes .bak et les logs que les mods y laissent
foreach ($d in $OverrideDirs) {
    $src = Join-Path $Instance $d
    $dst = Join-Path $RepoRoot "overrides/$d"
    if (Test-Path -LiteralPath $src) { robocopy $src $dst /MIR /XF *.bak *.bak.* *.log /NJH /NJS /NFL /NDL /NP | Out-Null }
    elseif (Test-Path -LiteralPath $dst) { Remove-Item -Recurse -Force -LiteralPath $dst }
}
Write-Host "overrides/ : $($OverrideDirs -join ', ')"

# 3. mod-patches/ : pour chaque jar different de CurseForge, on garde seulement les entrees modifiees
$modsDir = Join-Path $Instance 'mods'
$seen = @{}
foreach ($m in $mods | Where-Object { $_.folder -eq 'mods' -and $_.sha1 -and ($_.projectID -gt 0 -or $_.url) }) {  # sans lien : pas d'original a comparer
    $m = [pscustomobject]$m
    $jar = Find-Jar $modsDir $m.fileName
    if (-not $jar -or (Get-Sha1 $jar) -eq $m.sha1) { continue }

    $name = Get-PatchName $m
    $seen[$name] = $true
    $dir = Join-Path $PatchRoot $name
    $before = Get-ZipEntryHashes (Get-AddonFile $m)
    $after = Get-ZipEntryHashes $jar
    $changed = @($after.Keys | Where-Object { $before[$_] -ne $after[$_] })
    $removed = @($before.Keys | Where-Object { -not $after.ContainsKey($_) })

    # files/ et removed.txt sont regeneres ; src/ (sources modifiees) et NOTES.md sont conserves
    $filesDir = Join-Path $dir 'files'
    if (Test-Path -LiteralPath $filesDir) { Remove-Item -Recurse -Force -LiteralPath $filesDir }
    New-Item -ItemType Directory -Force $filesDir | Out-Null
    $zip = [IO.Compression.ZipFile]::OpenRead($jar)
    try {
        foreach ($e in $zip.Entries | Where-Object { $changed -contains $_.FullName }) {
            $out = Join-Path $filesDir $e.FullName
            New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
            [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $out, $true)
        }
    } finally { $zip.Dispose() }
    Write-Utf8NoBom (Join-Path $dir 'removed.txt') (($removed | Sort-Object) -join "`n")
    Write-Utf8NoBom (Join-Path $dir 'patch.json') ([ordered]@{
            name = $m.name; projectID = $m.projectID; fileID = $m.fileID; fileName = $m.fileName; originalSha1 = $m.sha1
        } | ConvertTo-Json)
    Write-Host "patch $name : $($changed.Count) fichier(s) modifie(s), $($removed.Count) supprime(s)"
}
foreach ($p in Get-Patches | Where-Object { -not $seen[$_.name] }) {
    Write-Warning "$($p.name) : le jar de l'instance n'a pas ce patch (pas encore applique, ou mod mis a jour). Lance sync.ps1, ou supprime le dossier si le patch est obsolete."
}

# Ni CurseForge ni Modrinth : impossibles a telecharger automatiquement
foreach ($m in $mods | Where-Object { $_.projectID -lt 0 -and -not $_.url }) {
    Write-Warning "$($m.fileName) : depose le jar original dans le dossier de synchronisation, ou ajoute une URL de telechargement dans mods.json."
}

Save-Sha1Cache
Write-ModsDoc
Write-Host 'Export termine. Verifie avec git status puis commit.'
