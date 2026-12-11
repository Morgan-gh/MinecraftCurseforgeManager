# mods.json et les mods locaux du profil -> dist/<nom>.zip a importer dans CurseForge.
param([string]$Instance)
. "$PSScriptRoot\common.ps1"
$list = Get-ModList
$profile = if ($Instance) { Resolve-Instance $Instance } else { try { Resolve-Instance } catch { } }
$addons = @($list.mods)
if ($profile -and [IO.Directory]::Exists($profile)) {
    $info = Read-Json (Join-Path $profile 'minecraftinstance.json')
    if ($info.gameVersion -ne $list.minecraft -or $info.baseModLoader.name -ne $list.modLoader) {
        throw 'Le profil actif et la liste du modpack utilisent des versions differentes.'
    }
    $knownIds = @{}; foreach ($m in $addons) { $knownIds["$($m.projectID)"] = $true }
    foreach ($m in Get-UnlistedMods $profile $addons) {
        if ($m.projectID -lt 0 -and -not $knownIds["$($m.projectID)"]) {
            $addons += $m
            $knownIds["$($m.projectID)"] = $true
        } elseif ($m.projectID -lt 0) {
            Write-Warning "$($m.fileName) : une autre version du meme mod est deja dans la liste. Synchronise le pack pour changer la version exportee."
        }
    }
}
$local = @(foreach ($m in $addons | Where-Object { $_.projectID -lt 0 }) {
    if ($m.folder -notin $AddonFolders -or -not $m.fileName -or $m.fileName.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
        $m.fileName -match '[. ]$' -or "$($m.fileID)" -notmatch '^-?[0-9]+$') {
        throw "Entree invalide pour l'export : $($m.fileName)."
    }
    $source = if ($profile) { Find-Jar (Join-Path $profile $m.folder) $m.fileName }
    if (-not $source -or ($m.sha1 -and (Get-Sha1 $source) -ne $m.sha1)) {
        try { $source = Get-AddonFile $m }
        catch { throw "Impossible d'inclure $($m.fileName) : version exacte introuvable. Synchronise le profil avant de creer le ZIP." }
    }
    $entry = "overrides/$($m.folder)/$($m.fileName)"
    if (-not $m.enabled) { $entry += '.disabled' }
    [pscustomobject]@{ source = $source; entry = $entry }
})
$manifest = [ordered]@{
    minecraft       = [ordered]@{ version = $list.minecraft; modLoaders = @([ordered]@{
        id = Get-CurseForgeManifestLoader $list.modLoader $list.minecraft
        primary = $true
    }) }
    manifestType    = 'minecraftModpack'
    manifestVersion = 1
    name            = $list.name
    version         = $list.version
    author          = $list.author
    files           = @($addons | Where-Object { $_.projectID -gt 0 -and $_.enabled } | ForEach-Object { [ordered]@{ projectID = $_.projectID; fileID = $_.fileID; required = $true } })
    overrides       = 'overrides'
}
$dist = Join-Path $RepoRoot 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$name = ($list.name -replace '[<>:"/\\|?*\x00-\x1f]', '_').TrimEnd('.', ' ')
if (-not $name -or $name -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') { $name = 'Modpack-' + $name }
$zipPath = Join-Path $dist "$name.zip"
$pending = Join-Path $dist "$([guid]::NewGuid().ToString('N')).tmp"

# Entrees ecrites a la main pour garantir des '/' (Compress-Archive de PS 5.1 met des '\')
try {
    $zip = [IO.Compression.ZipFile]::Open($pending, 'Create')
    try {
        $w = New-Object IO.StreamWriter($zip.CreateEntry('manifest.json').Open(), (New-Object Text.UTF8Encoding $false))
        try { $w.Write(($manifest | ConvertTo-Json -Depth 6)) } finally { $w.Dispose() }
        [void]$zip.CreateEntry('overrides/')
        $embedded = @{}
        foreach ($file in $local) {
            if ($embedded.ContainsKey($file.entry)) { throw "Fichier duplique dans le ZIP : $($file.entry)." }
            $embedded[$file.entry] = $true
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.source, $file.entry, [IO.Compression.CompressionLevel]::NoCompression)
        }
        $ov = Join-Path $RepoRoot 'overrides'
        if (Test-Path -LiteralPath $ov) {
            foreach ($f in Get-ChildItem -Recurse -File -LiteralPath $ov | Where-Object {
                $_.Name -notmatch '^resourceful-config-web\.json$|\.bak($|\.)|\.log$|\.jar(\.disabled)?$'
            }) {
                $entry = 'overrides/' + (Get-RelPath $ov $f.FullName)
                if (-not $embedded.ContainsKey($entry)) {
                    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $entry)
                }
            }
        }
    } finally { $zip.Dispose() }
    if ([IO.File]::Exists($zipPath)) { [IO.File]::Replace($pending, $zipPath, [NullString]::Value) }
    else { [IO.File]::Move($pending, $zipPath) }
} finally { [IO.File]::Delete($pending) }
Save-Sha1Cache
Write-Host "Modpack : $($manifest.files.Count) fichiers de CurseForge et $($local.Count) fichiers locaux integres."
Write-Host "Pret : $zipPath"
Write-Host 'CurseForge > Minecraft > Import > Choose .zip file. Le ZIP cree un profil separe.'
