# Compare, envoie ou recupere les dossiers mods/ et config/ du profil via Google Drive pour ordinateur.
param([ValidateSet('Compare', 'Push', 'Pull')][string]$Action = 'Compare', [string]$Instance)
. "$PSScriptRoot\common.ps1"
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }

function Test-Within([string]$Path, [string]$Root) {
    $a = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    $b = [IO.Path]::GetFullPath($Root).TrimEnd('\')
    return $a.Equals($b, [StringComparison]::OrdinalIgnoreCase) -or $a.StartsWith("$b\", [StringComparison]::OrdinalIgnoreCase)
}

function Test-SharedPath([string]$Path) {
    if ($Path -notmatch '^(mods|config|icons)/[^/]+') { return $false }
    $parts = $Path.Split('/')
    foreach ($part in $parts) {
        if (-not $part -or $part.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
            $part -match '[. ]$|^(CON|PRN|AUX|NUL|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:\.|$)') { return $false }
    }
    if ($parts[0] -eq 'mods') { return $parts.Count -eq 2 -and $parts[1] -match '\.jar(\.disabled)?$' }
    if ($parts[0] -eq 'icons') { return $parts.Count -eq 2 -and $parts[1] -match '^-?\d+\.(png|jpe?g|gif|webp|ico)$' }
    return $parts[-1] -notmatch '(^resourceful-config-web\.json$|\.bak($|\.)|\.log$|\.tmp$)'
}

function Get-ProfileFiles([string]$Dir, [string]$Prefix) {
    if (-not [IO.Directory]::Exists($Dir)) { return }
    if ((Get-Item -LiteralPath $Dir).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Le dossier du profil est un lien : $Dir"
    }
    foreach ($item in Get-ChildItem -LiteralPath $Dir -Force) {
        $relative = "$Prefix/$($item.Name)"
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Lien non pris en charge dans le profil : $relative"
        }
        if ($item.PSIsContainer -and $Prefix -like 'config*') { Get-ProfileFiles $item.FullName $relative }
        elseif (-not $item.PSIsContainer -and (Test-SharedPath $relative)) {
            [pscustomobject]@{ path = $relative; source = $item.FullName; sha1 = Get-Sha1 $item.FullName }
        }
    }
}

function Write-SharedFile([string]$Source, [string]$Target) {
    $parent = [IO.Directory]::CreateDirectory((Split-Path -Parent $Target)).FullName
    $part = [IO.Path]::Combine($parent, ".$([guid]::NewGuid().ToString('N')).mp-sync.tmp")
    try {
        [IO.File]::Copy($Source, $part)
        if ([IO.File]::Exists($Target)) {
            [IO.File]::Replace($part, $Target, [NullString]::Value)
        } else {
            [IO.File]::Move($part, $Target)
        }
    } finally { [IO.File]::Delete($part) }
}

function Get-Destination([string]$Root, [string]$Relative) {
    $path = $Root
    foreach ($part in $Relative.Split('/')) {
        $path = Join-Path $path $part
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Lien non pris en charge dans la destination : $path"
        }
    }
    return $path
}

$Instance = Resolve-Instance $Instance
$profile = Read-Json (Join-Path $Instance 'minecraftinstance.json')
if (-not [IO.Directory]::Exists((Join-Path $Instance 'mods'))) { throw "Dossier mods/ introuvable dans $Instance." }
$settings = Join-Path $MpDir 'shared-mods.json'
$drive = if ([IO.File]::Exists($settings)) { [string](Read-Json $settings).localPath }
if (-not $drive -or $drive -notmatch '^(?:[a-z]:[\\/]|\\\\[^\\])' -or -not [IO.Directory]::Exists($drive)) {
    throw 'Dans VS Code, ouvre Dossier de synchronisation et selectionne le dossier partage dans Google Drive pour ordinateur.'
}
foreach ($local in @($Instance, $RepoRoot)) {
    if ((Test-Within $drive $local) -or (Test-Within $local $drive)) {
        throw 'Choisis le dossier Google Drive partage. Le profil CurseForge et le depot doivent etre dans des dossiers distincts.'
    }
}
$pack = Get-ModList
if ($profile.gameVersion -ne $pack.minecraft -or $profile.baseModLoader.name -ne $pack.modLoader) {
    throw 'La version de Minecraft ou du modloader du profil selectionne ne correspond pas au modpack du depot.'
}
$sharedZip = Get-SharedProfileArchive $drive $pack
$localFiles = @{}
foreach ($folder in 'mods', 'config') {
    foreach ($f in Get-ProfileFiles (Join-Path $Instance $folder) $folder) { $localFiles[$f.path] = $f }
}

if ($Action -eq 'Push') {
    . "$PSScriptRoot\mod-icons.ps1"
    $known = @{}; foreach ($m in $pack.mods) { if ($m.folder -eq 'mods') { $known[$m.fileName] = $m } }
    $installed = @{}; foreach ($m in Get-InstanceMods $Instance) { if ($m.folder -eq 'mods') { $installed[$m.fileName] = $m } }
    $entries = @{}
    foreach ($f in $localFiles.Values | Where-Object { $_.path -like 'mods/*' }) {
        $name = [IO.Path]::GetFileName($f.path) -replace '\.disabled$'
        $m = $installed[$name]
        if (-not $m) { $m = $known[$name] }
        if (-not $m -or ($m.projectID -lt 0 -and $m.sha1 -ne $f.sha1)) {
            $facts = Read-JarFacts $f.source 'mods'
            $id = @($facts.ids)[0]
            $m = [pscustomobject]@{
                name = if ($facts.name) { $facts.name } else { $name -replace '\.jar$' }
                projectID = if ($m) { $m.projectID } else { Get-LocalId $(if ($id) { $id } else { $name }) }
                fileID = Get-LocalId $f.sha1
            }
        }
        $entries[$f.path] = [pscustomobject][ordered]@{
            name = $m.name; projectID = $m.projectID; fileID = $m.fileID; fileName = $name; folder = 'mods'
            enabled = $f.path -notlike '*.disabled'; sha1 = if ($m.sha1) { $m.sha1 } else { $f.sha1 }
            url = if ($m.url) { $m.url } else { $null }; page = if ($m.page) { $m.page } else { $null }
            side = if ($known[$name].side) { $known[$name].side } else { $null }
        }
    }
    $mods = @(foreach ($group in $entries.Values | Group-Object projectID) {
        $preferred = $group.Group | Sort-Object @{ Expression = { [bool]$_.enabled }; Descending = $true },
            @{ Expression = { $known.ContainsKey($_.fileName) }; Descending = $true }, fileName | Select-Object -First 1
        if ($group.Count -gt 1) {
            Write-Warning "Plusieurs JAR pour $($preferred.name) : $($group.Group.fileName -join ', '). La liste utilise $($preferred.fileName)."
        }
        $preferred
    })
    $mods = @(Sort-ByName $mods)
    $sharedFiles = @{} + $localFiles
    foreach ($m in @($mods) + @($pack.mods | Where-Object { $_.folder -ne 'mods' })) {
        $icon = Get-ProfileModIcon $m
        if ($icon) {
            $relative = 'icons/' + [IO.Path]::GetFileName($icon)
            $sharedFiles[$relative] = [pscustomobject]@{ path = $relative; source = $icon; sha1 = Get-Sha1 $icon }
        }
    }
    $fileList = @($sharedFiles.Values | Sort-Object path | Select-Object path, sha1)
    $manifest = [ordered]@{ format = 1; pack = $pack.name; minecraft = $pack.minecraft; loader = $pack.modLoader; mods = $mods; files = $fileList }
    $tempZip = Join-Path ([IO.Path]::GetTempPath()) ("mp-drive-$([guid]::NewGuid()).zip")
    try {
        $zip = [IO.Compression.ZipFile]::Open($tempZip, 'Create')
        try {
            $writer = New-Object IO.StreamWriter($zip.CreateEntry('manifest.json').Open(), (New-Object Text.UTF8Encoding $false))
            try { $writer.Write(($manifest | ConvertTo-Json -Depth 6)) } finally { $writer.Dispose() }
            foreach ($f in $sharedFiles.Values) {
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.source, $f.path)
                if ((Get-FileSha1 $f.source) -ne $f.sha1) { throw "Fichier modifie pendant la copie : $($f.path). Ferme Minecraft et reessaie." }
            }
        } finally { $zip.Dispose() }
        Write-SharedFile $tempZip $sharedZip
    } finally { [IO.File]::Delete($tempZip) }
    Save-Sha1Cache
    Write-Host "Profil envoye dans le dossier Google Drive : $($localFiles.Count) fichiers de mods/config et $($sharedFiles.Count - $localFiles.Count) icones."
    Write-Host 'Attends la fin du transfert de Google Drive pour ordinateur avant de recuperer le profil sur un autre PC.'
    exit 0
}

if (-not [IO.File]::Exists($sharedZip)) {
    if ($Action -eq 'Compare') {
        foreach ($file in $localFiles.Keys | Sort-Object) { Write-Host "Local seulement  $file" }
        Write-Host "Aucun profil partage sur Drive. $($localFiles.Count) fichier(s) locaux."
        exit 0
    }
    throw "Aucun profil partage sur Google Drive pour $($pack.name)."
}

$zip = [IO.Compression.ZipFile]::OpenRead($sharedZip)
$staged = Join-Path $MpDir ('drive-import-' + [guid]::NewGuid().ToString('N'))
try {
    $manifestEntry = $zip.GetEntry('manifest.json')
    if (-not $manifestEntry -or $manifestEntry.Length -gt 16MB) { throw 'Manifeste du profil Drive absent ou invalide.' }
    $reader = New-Object IO.StreamReader($manifestEntry.Open(), [Text.Encoding]::UTF8)
    try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    if ($manifest.format -ne 1 -or $manifest.pack -ne $pack.name -or
        $manifest.minecraft -ne $pack.minecraft -or $manifest.loader -ne $pack.modLoader) {
        throw 'Le profil partage ne correspond pas a ce modpack, a sa version de Minecraft ou a son modloader.'
    }
    $remoteFiles = @{}
    foreach ($f in $manifest.files) {
        if (-not (Test-SharedPath $f.path) -or $f.sha1 -notmatch '^[a-f0-9]{40}$' -or
            $remoteFiles.ContainsKey($f.path) -or -not $zip.GetEntry($f.path)) {
            throw "Fichier invalide dans le profil Drive : $($f.path)"
        }
        $remoteFiles[$f.path] = $f
    }
    $localOnly = @($localFiles.Keys | Where-Object { -not $remoteFiles.ContainsKey($_) } | Sort-Object)
    $driveOnly = @($remoteFiles.Keys | Where-Object { $_ -notlike 'icons/*' -and -not $localFiles.ContainsKey($_) } | Sort-Object)
    $different = @($localFiles.Keys | Where-Object { $remoteFiles.ContainsKey($_) -and $localFiles[$_].sha1 -ne $remoteFiles[$_].sha1 } | Sort-Object)
    foreach ($file in $localOnly) { Write-Host "Local seulement  $file" }
    foreach ($file in $driveOnly) { Write-Host "Drive seulement  $file" }
    foreach ($file in $different) { Write-Host "Contenu different  $file" }
    Write-Host "Comparaison : $($localOnly.Count) local seulement, $($driveOnly.Count) Drive seulement, $($different.Count) avec un contenu different."
    if ($Action -eq 'Compare') { Save-Sha1Cache; exit 0 }

    $incomingMods = @{}
    $projectIds = @{}
    foreach ($m in $manifest.mods) {
        $relative = 'mods/' + $m.fileName
        if (-not $m.enabled) { $relative += '.disabled' }
        if (-not (Test-SharedPath $relative) -or $m.fileName -notmatch '^[^/]+\.jar$' -or $m.folder -ne 'mods' -or
            "$($m.projectID)" -notmatch '^-?[1-9][0-9]{0,9}$' -or "$($m.fileID)" -notmatch '^-?[1-9][0-9]{0,9}$' -or $m.sha1 -notmatch '^[a-f0-9]{40}$' -or
            $projectIds.ContainsKey("$($m.projectID)") -or $incomingMods.ContainsKey($relative)) {
            throw "Entree de mod invalide dans le profil Drive : $relative"
        }
        $projectIds["$($m.projectID)"] = $true
        $incomingMods[$relative] = $m
    }
    if (@($incomingMods.Keys | Where-Object { -not $remoteFiles.ContainsKey($_) }).Count) {
        throw "La liste des mods Drive ne correspond pas au contenu de l'archive."
    }
    $wanted = @($driveOnly) + @($different) + @($remoteFiles.Keys | Where-Object { $_ -like 'icons/*' })
    $targets = @{}
    foreach ($file in $wanted) {
        $root = if ($file -like 'icons/*') { $MpDir } else { $Instance }
        $targets[$file] = Get-Destination $root $file
        $out = Join-Path $staged $file
        [void][IO.Directory]::CreateDirectory((Split-Path -Parent $out))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($file), $out)
        if ((Get-FileSha1 $out) -ne $remoteFiles[$file].sha1) { throw "Copie Drive incomplete ou alteree : $file." }
    }
    $backupRelative = '.mp-drive-backups/' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
    $backup = Join-Path $Instance $backupRelative
    Write-SharedFile $ModsJson (Get-Destination $Instance "$backupRelative/mods.json")
    foreach ($file in @($localOnly) + @($different)) {
        Write-SharedFile $localFiles[$file].source (Get-Destination $Instance "$backupRelative/$file")
    }
    foreach ($file in $wanted) { Write-SharedFile (Join-Path $staged $file) $targets[$file] }
    foreach ($file in $localOnly) { [IO.File]::Delete($localFiles[$file].source) }
    $pack.mods = @(Sort-ByName (@($manifest.mods) + @($pack.mods | Where-Object { $_.folder -ne 'mods' })))
    $newList = Join-Path $staged 'mods.json'
    [void][IO.Directory]::CreateDirectory($staged)
    Write-Utf8NoBom $newList ($pack | ConvertTo-Json -Depth 8)
    Write-SharedFile $newList $ModsJson
    Write-ModsDoc
    Register-ProfileAddons $Instance $manifest.mods
    Save-Sha1Cache
    Write-Host 'Profil Drive applique. La liste des mods et les icones ont ete mises a jour.'
    if ([IO.Directory]::Exists($backup)) { Write-Host "Sauvegarde des fichiers precedents : $backup" }
} finally {
    $zip.Dispose()
    if ([IO.Directory]::Exists($staged) -and (Test-Within $staged $MpDir) -and (Split-Path -Leaf $staged) -like 'drive-import-*') {
        Remove-Item -LiteralPath $staged -Recurse -Force
    }
}
