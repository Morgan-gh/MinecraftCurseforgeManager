# Ecrit .mp/index.json (lu par l'extension VS Code) : le pack, chaque mod avec son cote, ses modifs et son patch
param([string]$Instance)
. "$PSScriptRoot\common.ps1"
$Instance = Resolve-Instance $Instance
$list = Get-ModList
$facts = Get-ModFacts $Instance
$by = @{}
foreach ($x in Get-PackModifs $facts) { $k = if ($x.owner) { $x.owner } else { '' }; if (-not $by[$k]) { $by[$k] = @() }; $by[$k] += $x }
$patches = @{}; foreach ($p in Get-Patches) { $patches["$($p.meta.projectID)"] = $p }
$baseFile = Join-Path $BaseRoot 'mods.json'
$base = @{}; if (Test-Path -LiteralPath $baseFile) { foreach ($b in (Read-Json $baseFile).mods) { $base["$($b.projectID)"] = $b } }
$baseInfo = if (Test-Path -LiteralPath (Join-Path $BaseRoot 'base.json')) { Read-Json (Join-Path $BaseRoot 'base.json') } else { $null }
$orig = Join-Path $MpDir 'orig'
if (Test-Path -LiteralPath $orig) { Remove-Item -Recurse -Force -LiteralPath $orig }

# Fichier a comparer : celui de base/, sinon celui du jar que kubejs/assets|data remplace (extrait dans .mp/orig/)
function Get-FileEntries($Files, $m) {
    $Files = @($Files | Where-Object { $_ })
    if (-not $Files) { return }
    $jar = if ($m) { Find-Jar (Join-Path $Instance $m.folder) $m.fileName }
    $zip = if ($jar) { [IO.Compression.ZipFile]::OpenRead($jar) }
    try {
        foreach ($x in $Files) {
            $left = $x.base
            if (-not $left -and $zip -and $x.rel -match '^kubejs/((assets|data)/.+)$') {
                $e = $zip.GetEntry($Matches[1])
                if ($e) {
                    $left = Join-Path $orig $Matches[1]
                    New-Item -ItemType Directory -Force (Split-Path $left) | Out-Null
                    [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $left, $true)
                }
            }
            [ordered]@{ rel = $x.rel; path = $x.path; left = $left; change = $(if ($left) { 'modifie' } else { 'ajoute' }) }
        }
    } finally { if ($zip) { $zip.Dispose() } }
}

# Cote de chaque mod. Un mod "client" requis par un mod qui tourne sur le serveur doit aussi y etre.
$side = @{}; $why = @{}; $owner = @{}; $manual = @{}; $auto = @{}
$tags = Get-CurseForgeSides $Instance
foreach ($m in $list.mods) {
    $k = "$($m.projectID)"; $fa = $facts[$k]
    $manual[$k] = [bool]$m.side
    $auto[$k] = Get-ModSide $fa $tags[$k]
    $side[$k] = if ($m.side) { $m.side } else { $auto[$k][0] }
    $why[$k] = if ($m.side) { 'choisi a la main (mp side)' } else { $auto[$k][1] }
    foreach ($i in @($fa.ids)) { if ($i) { $owner[$i] = $k } }
}
do {
    $changed = $false
    foreach ($m in $list.mods | Where-Object enabled) {
        $k = "$($m.projectID)"
        if ($side[$k] -eq 'client') { continue }
        foreach ($d in @($facts[$k].needs)) {
            $t = $owner["$d"]
            if ($t -and $side[$t] -eq 'client' -and -not $manual[$t]) { $side[$t] = 'both'; $why[$t] = "requis par $($m.name), qui tourne sur le serveur"; $changed = $true }
        }
    }
} while ($changed)

# Compatibilite de chaque mod actif : Minecraft / loader (Get-ModCompat), mods requis absents, meme mod en double
$provided = @{}; foreach ($id in $PlatformIds) { $provided[$id] = $true }
$first = @{}; $warn = @{}
foreach ($m in $list.mods | Where-Object { $_.enabled -and $_.folder -eq 'mods' }) {
    $fa = $facts["$($m.projectID)"]
    foreach ($id in @($fa.bundled)) { if ($id) { $provided[$id] = $true } }
    foreach ($id in @($fa.ids)) { if (-not $id) { continue }; $provided[$id] = $true; if ($first[$id]) { $warn["$($m.projectID)"] += @("meme mod ($id) que $($first[$id])") } else { $first[$id] = $m.name } }
}
foreach ($m in $list.mods | Where-Object { $_.enabled -and $_.folder -eq 'mods' }) {
    $k = "$($m.projectID)"; $fa = $facts[$k]
    $c = Get-ModCompat $fa $list
    if ($c) { $warn[$k] = @($c) + @($warn[$k]) }
    $miss = @($fa.clientNeeds | Where-Object { $_ -and -not $provided[$_] })
    if ($miss) { $warn[$k] += @("il manque $($miss -join ', ')") }
}

. "$PSScriptRoot\mod-icons.ps1"

$statusPath = Join-Path $MpDir 'sync-status.json'
$syncStatus = if ([IO.File]::Exists($statusPath)) { try { Read-Json $statusPath } catch { } }
$missing = @{}
if ($syncStatus.instance -eq $Instance) {
    foreach ($item in $syncStatus.missing) { if ($item) { $missing["$($item.fileID)"] = $item.reason } }
}
$configOwners = Get-ConfigOwners $list.mods $facts
$configByMod = @{}
$unmatched = @{}
foreach ($file in Get-ConfigFiles $Instance) {
    $owner = Get-OwnerId $file.rel $configOwners
    $row = @{ rel = $file.rel; path = $file.path }
    if ($owner) { $configByMod[$configOwners[$owner]] += @($row); continue }
    if ($file.name -in 'fabric', 'forge', 'neoforge', 'quilt', 'fml') { continue }
    $unmatched[$file.name] += @($row)
}
$seen = @{}
$mods = @(foreach ($m in Sort-ByName $list.mods) {
        $k = "$($m.projectID)"; $seen[$k] = $true
        $fa = $facts[$k]; $b = $base[$k]
        $status = if (-not $base.Count) { '' } elseif (-not $b) { 'ajoute' } elseif ($b.fileID -ne $m.fileID) { "version changee (avant : $($b.fileName))" }
        elseif ([bool]$b.enabled -ne [bool]$m.enabled) { if ($m.enabled) { 'active' } else { 'desactive' } } else { '' }
        $pn = Get-PatchName $m
        $dev = [IO.Path]::Combine($RepoRoot, 'dev', $pn)
        [ordered]@{
            name = $m.name; projectID = $m.projectID; patchName = $pn; fileName = $m.fileName; folder = $m.folder; enabled = [bool]$m.enabled; page = $m.page
            ids = @($fa.ids | Where-Object { $_ })
            side = $side[$k]
            sideWhy = $why[$k]
            autoSide = $(if ($manual[$k]) { $auto[$k][0] } else { $side[$k] })  # ce que dirait mp side -Side auto
            autoWhy = $(if ($manual[$k]) { $auto[$k][1] } else { $why[$k] })
            curseforge = @($tags[$k])
            source = $(if ($m.projectID -gt 0) { 'curseforge' } elseif ($m.url) { 'modrinth' } else { 'local' })
            driveImported = [bool]$m.driveImported
            driveShared = [bool]$m.driveId
            configFiles = @($configByMod[$k] | Where-Object { $_ })
            missing = $(if ($missing["$($m.fileID)"] -and -not (Test-ProfileAddon $m $Instance $patches)) { $missing["$($m.fileID)"] }
                elseif (Find-Jar (Join-Path $Instance $m.folder) $m.fileName) { $null }
                else { 'Fichier absent de ce profil. Lance Synchroniser pour verifier les sources.' })
            compat = (@($warn[$k] | Where-Object { $_ }) -join ' ; ')
            icon = $(
                $icon = @(Get-ProfileModIcon $m) | Where-Object { $_ -is [string] } | Select-Object -First 1
                if ($icon) { [string]$icon } else { $null }
            )
            status = $status
            patch = $(if ($patches[$k]) { $patches[$k].dir } else { $null })  # sans else, PowerShell 5.1 ecrit {} au lieu de null
            files = @(if ($by[$k]) { Get-FileEntries @($by[$k]) $m })
            devDir = $(if ([IO.Directory]::Exists($dev)) { $dev } else { $null })
        }
    })
$mods += @(foreach ($name in $unmatched.Keys | Sort-Object) {
    [ordered]@{
        name = $name; projectID = Get-LocalId "configuration:$name"; fileName = ''; folder = 'mods'; enabled = $false
        source = 'config'; side = 'both'; configFiles = @($unmatched[$name]); files = @(); ids = @()
        missing = 'Configuration presente, mais aucun mod correspondant identifie dans la liste ou le profil. Le nom de la configuration ne suffit pas a trouver un JAR.'
    }
})
$removed = @($base.Values | Where-Object { -not $seen["$($_.projectID)"] } | ForEach-Object { [ordered]@{ name = $_.name; projectID = $_.projectID; page = $_.page } })
$profiles = @(Get-ChildItem -LiteralPath $InstancesRoot -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'minecraftinstance.json') } |
    ForEach-Object { [ordered]@{ name = (Read-Json (Join-Path $_.FullName 'minecraftinstance.json')).name; dir = $_.FullName } })

$index = [ordered]@{
    pack     = [ordered]@{
        name = $list.name; version = $list.version; minecraft = $list.minecraft; modLoader = $list.modLoader; profile = $Instance; hasBase = [bool]$base.Count
        base = $(if ($baseInfo) { $baseInfo } elseif ($base.Count) { [ordered]@{ name = '(ancienne reference, sans nom)'; profile = $null; date = $null } } else { $null })
    }
    mods     = $mods
    removed  = $removed
    other    = @(Get-FileEntries @($by['']) $null)
    profiles = $profiles
}
Write-Utf8NoBom (Join-Path $MpDir 'index.json') ($index | ConvertTo-Json -Depth 6)
$mod = @($mods | Where-Object { $_.files.Count -or $_.patch -or $_.status }).Count
Write-Host "Index : $($mods.Count) mods, $mod modifie(s), $(@($mods | Where-Object side -eq 'client').Count) client seulement, $(@($mods | Where-Object side -eq 'server').Count) serveur seulement."
