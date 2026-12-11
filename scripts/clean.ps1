# Repere les configurations orphelines et met de cote uniquement les groupes confirmes dans VS Code.
param([Parameter(Mandatory)][ValidateSet('Scan', 'Apply')][string]$Action,
    [Parameter(Mandatory)][string]$Instance, [Parameter(Mandatory)][string]$Work)
. "$PSScriptRoot\common.ps1"

$Instance = Resolve-Instance $Instance
$profile = Read-Json (Join-Path $Instance 'minecraftinstance.json')
$list = Get-ModList
if ($profile.gameVersion -ne $list.minecraft -or $profile.baseModLoader.name -ne $list.modLoader) {
    throw 'Le profil et la liste de mods doivent cibler le meme Minecraft et le meme modloader.'
}

$planFile = Join-Path $Work 'clean.json'
$roots = @{ profile = $Instance; overrides = Join-Path $RepoRoot 'overrides' }
$owners = Get-ConfigOwners (@($list.mods) + @(Get-InstanceMods $Instance)) (Get-ModFacts $Instance)
foreach ($key in $PlatformIds + @('fabric', 'quilt', 'quilt_loader', 'fml')) { $owners[$key] = 'platform' }
$modsDir = Join-Path $Instance 'mods'
foreach ($jar in Get-ChildItem -LiteralPath $modsDir -File | Where-Object Name -Match '\.jar(\.disabled)?$') {
    $owners[($jar.Name -replace '\.jar(\.disabled)?$', '')] = 'installed'
    try { $facts = Get-ModInfo $jar.FullName }
    catch { throw "Impossible de verifier les configurations de $($jar.Name) : $($_.Exception.Message)" }
    foreach ($id in @($facts.ids) + @($facts.bundled)) { if ($id) { $owners[$id] = 'installed' } }
}

$orphans = @{}
foreach ($area in 'profile', 'overrides') {
    foreach ($file in Get-ConfigFiles $roots[$area]) {
        if (Get-OwnerId $file.rel $owners) { continue }
        $orphans["$area/$($file.rel)"] = [pscustomobject]@{
            name = $file.name; area = $area; rel = $file.rel; path = $file.path; sha1 = Get-FileSha1 $file.path
        }
    }
}
if ($Action -eq 'Scan') {
    $groups = @($orphans.Values | Sort-Object area, rel | Group-Object name | Sort-Object Name | ForEach-Object {
        [ordered]@{ name = $_.Name; files = @($_.Group | Select-Object area, rel, sha1) }
    })
    Write-Utf8NoBom $planFile (@{ instance = $Instance; groups = $groups } | ConvertTo-Json -Depth 6)
    exit 0
}

$plan = Read-Json $planFile
if ($plan.instance -ne $Instance) { throw 'Le profil a change depuis la verification.' }
$backups = @{ profile = Join-Path $Instance 'config-removed'; overrides = Join-Path $MpDir 'config-removed' }
$batch = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$moved = 0
foreach ($group in $plan.groups | Where-Object { $_.name -in $plan.approved }) {
    foreach ($file in $group.files) {
        $current = $orphans["$($file.area)/$($file.rel)"]
        if (-not $current -or $current.sha1 -ne $file.sha1) { Write-Warning "$($file.rel) a change et a ete conserve."; continue }
        $root = $backups[$current.area]
        $backupDir = Get-Item -LiteralPath $root -ErrorAction SilentlyContinue
        if ($backupDir -and ($backupDir.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Dossier de sauvegarde redirige : $root" }
        $backup = Join-Path (Join-Path $root $batch) $current.rel
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $backup))
        [IO.File]::Move($current.path, $backup)
        $moved++
        Write-Host "$($current.path) -> $backup"
    }
}
Write-Host "$moved configuration(s) deplacee(s) dans config-removed/ ou .mp/config-removed/."
Write-Utf8NoBom $planFile (@{ moved = $moved } | ConvertTo-Json -Compress)
