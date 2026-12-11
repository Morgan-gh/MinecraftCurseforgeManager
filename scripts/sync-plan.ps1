# Prepare une liste de mods et ses telechargements, puis applique la liste verifiee par VS Code.
param([ValidateSet('Plan', 'Apply', 'Select', 'Upload', 'RecordUploads')][string]$Action, [ValidateSet('local', 'github', 'curseforge')][string]$From = 'local',
    [Parameter(Mandatory)][string]$Instance, [string]$Work, [switch]$ExactList)
. "$PSScriptRoot\common.ps1"
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }

$Instance = Resolve-Instance $Instance
$profile = Read-Json (Join-Path $Instance 'minecraftinstance.json')
$before = Get-ModList
if ($Action -eq 'RecordUploads') {
    $plan = Read-Json (Join-Path $Work 'plan.json')
    if ($plan.instance -ne $Instance -or (Get-FileSha1 $ModsJson) -ne $plan.beforeHash) {
        throw 'Le profil ou la liste locale a change pendant l''envoi. Relance la verification Drive.'
    }
    $confirmed = @{}
    foreach ($m in $plan.list.mods | Where-Object { $_.driveId -and $_.projectID -lt 0 }) {
        $confirmed["$($m.projectID)"] = $m
    }
    $list = Convert-ModList ([IO.File]::ReadAllText($ModsJson))
    foreach ($m in $list.mods) {
        $match = $confirmed["$($m.projectID)"]
        if ($match -and $match.fileID -eq $m.fileID -and $match.sha1 -eq $m.sha1) {
            $m | Add-Member driveId $match.driveId -Force
            $m.PSObject.Properties.Remove('drivePending')
        }
        $confirmed.Remove("$($m.projectID)")
    }
    $list.mods += @($confirmed.Values)
    Write-PlanList $list $before
    exit 0
}
if ($Action -eq 'Apply') {
    $plan = Read-Json (Join-Path $Work 'plan.json')
    if ($plan.instance -ne $Instance) { throw 'Le profil selectionne a change pendant la synchronisation.' }
    if ((Get-FileSha1 $ModsJson) -ne $plan.beforeHash) { throw 'La liste locale a change pendant la synchronisation. Relance la commande.' }
    foreach ($m in $plan.list.mods | Where-Object { $_.driveImported }) {
        $staged = Join-Path $Work "$($m.fileID).jar"
        if (-not [IO.File]::Exists($staged)) { continue }
        if ((Get-FileSha1 $staged) -ne $m.sha1) { throw "Empreinte invalide pour $($m.fileName)." }
        [void][IO.Directory]::CreateDirectory($CacheDir)
        Copy-Item -LiteralPath $staged -Destination (Join-Path $CacheDir "$($m.fileID)") -Force
    }
    Write-PlanList $plan.list $before
    $approved = @{}
    foreach ($r in $plan.removals | Where-Object { $_.name -in $plan.approvedRemovals }) { $approved[$r.name] = $r.sha1 }
    & "$PSScriptRoot\sync.ps1" -Instance $Instance -NoGit -Prepared -ApprovedRemovals $approved
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    Write-Utf8NoBom (Join-Path $MpDir 'sync-status.json') (@{ instance = $Instance; missing = @($plan.reasons) } | ConvertTo-Json -Depth 4)
    exit 0
}

$beforeHash = Get-FileSha1 $ModsJson
$list = $before
if ($From -eq 'github' -and $Action -ne 'Select') {
    git -C $RepoRoot fetch -q
    if ($LASTEXITCODE) { throw 'Impossible de recuperer la liste GitHub.' }
    $remoteList = git -C $RepoRoot -c core.quotepath=false show '@{upstream}:mods.json' | Out-String
    if ($LASTEXITCODE) { throw 'Liste mods.json introuvable sur la branche GitHub suivie.' }
    $list = Convert-ModList $remoteList
}
if ($From -eq 'curseforge' -or $Action -eq 'Select') {
    $list = [pscustomobject]@{
        name = $before.name; version = $before.version; author = $before.author
        minecraft = $profile.gameVersion; modLoader = $profile.baseModLoader.name
        mods = @((Get-InstanceMods $Instance) | ForEach-Object { [pscustomobject]$_ })
    }
}
if ($profile.gameVersion -ne $list.minecraft -or $profile.baseModLoader.name -ne $list.modLoader) {
    throw 'La liste et le profil selectionne ne ciblent pas la meme version Minecraft ou le meme modloader.'
}

$old = @{}; foreach ($m in $before.mods) { $old["$($m.projectID)"] = $m }
$ids = @{}; foreach ($m in $list.mods) { $ids["$($m.projectID)"] = $true }
$new = @(if (-not $ExactList) {
    Get-UnlistedMods $Instance @($list.mods) | Where-Object { ($From -ne 'github' -and $Action -ne 'Upload') -or $_.projectID -lt 0 }
})
foreach ($raw in $new) {
    $m = [pscustomobject]$raw
    $id = "$($m.projectID)"
    if ($ids[$id]) { continue }
    $ids[$id] = $true
    if ($m.projectID -lt 0 -and ($old[$id].sha1 -ne $m.sha1 -or $old[$id].drivePending)) { $m | Add-Member drivePending $true }
    $list.mods += $m
}
foreach ($m in $list.mods) {
    if ($m.folder -notin $AddonFolders -or -not $m.fileName -or $m.fileName.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
        $m.fileName -match '[. ]$' -or "$($m.fileID)" -notmatch '^-?[0-9]+$') { throw "Entree invalide dans la liste : $($m.fileName)." }
    $prev = $old["$($m.projectID)"]
    if ($prev -and $prev.fileID -eq $m.fileID) {
        foreach ($prop in 'side', 'driveId', 'driveImported', 'drivePending') {
            if ($prev.PSObject.Properties[$prop] -and (-not $m.PSObject.Properties[$prop] -or $From -eq 'curseforge')) {
                $m | Add-Member $prop $prev.$prop -Force
            }
        }
    }
}
if ($Action -eq 'Select') {
    # Un changement de profil lit la liste sans appliquer de fichiers au profil.
    Write-PlanList $list $before
    Write-Utf8NoBom $LocalProfile $Instance
    exit 0
}

$missing = @()
if ($Action -ne 'Upload') {
    $patches = @{}; foreach ($p in Get-Patches) { $patches["$($p.meta.projectID)"] = $p }
    $missing = @($list.mods | Where-Object { -not (Test-ProfileAddon $_ $Instance $patches) })
    $official = @($missing | Where-Object { $_.projectID -gt 0 -or $_.url })
    if ($official.Count) {
        try { Save-AddonFiles $official } catch { Write-Warning $_.Exception.Message }
    }
    $missing = @($missing | Where-Object { -not (Test-AddonCached $_) })
}
$uploads = @(foreach ($m in $list.mods | Where-Object { $_.projectID -lt 0 -and $_.folder -eq 'mods' -and ($Action -eq 'Upload' -or ($_.drivePending -and -not $_.driveId)) }) {
    $jar = Find-Jar (Join-Path $Instance 'mods') $m.fileName
    if ($jar -and $m.sha1 -and (Get-Sha1 $jar) -eq $m.sha1) {
        [ordered]@{ fileID = $m.fileID; fileName = $m.fileName; sha1 = $m.sha1; path = $jar; bytes = ([IO.FileInfo]$jar).Length }
    }
})
$removals = @(if ($Action -eq 'Plan') {
    foreach ($file in Get-RetiredModFiles $Instance $list.mods | Sort-Object Name) {
        [ordered]@{ name = $file.Name; sha1 = Get-Sha1 $file.FullName }
    }
})
Save-Sha1Cache
Write-Utf8NoBom (Join-Path $Work 'plan.json') (@{ instance = $Instance; beforeHash = $beforeHash; list = $list; missing = $missing; uploads = $uploads; removals = $removals } | ConvertTo-Json -Depth 8)
