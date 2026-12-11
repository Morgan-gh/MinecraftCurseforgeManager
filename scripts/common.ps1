$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # sinon Invoke-WebRequest est tres lent sous PowerShell 5.1
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$RepoRoot = $env:CURSEFORGE_MOD_MANAGER_REPO_ROOT
if (-not $RepoRoot) { throw 'Lance cette commande via mp ou le tableau de bord VS Code.' }
# Nos scripts ecrivent en LF, Git pour Windows (autocrlf) previendrait a chaque git add : sans danger, on le fait taire
$gitConfig = Join-Path $RepoRoot '.git/config'  # lu directement : lancer git a chaque commande coute ~50 ms
$gitText = if ([IO.File]::Exists($gitConfig)) { [IO.File]::ReadAllText($gitConfig) } else { '' }
if ($gitText -notmatch 'safecrlf\s*=\s*false') { git -C $RepoRoot config --local core.safecrlf false }
# Dans le depot du modpack, git pull met aussi a jour le sous-module des commandes mp.
if ($gitText -notmatch 'recurse\s*=\s*true') { git -C $RepoRoot config --local submodule.recurse true }
$ModsJson = Join-Path $RepoRoot 'mods.json'
$PatchRoot = Join-Path $RepoRoot 'mod-patches'
$InstancesRoot = Join-Path $HOME 'curseforge/minecraft/Instances'
$CfInstall = Join-Path $HOME 'curseforge/minecraft/Install'
$CacheDir = Join-Path ([IO.Path]::GetTempPath()) 'modpack-cache'
# Dossiers de l'instance versionnes dans overrides/ (jamais mods/, saves/, logs/...)
$OverrideDirs = @('config', 'defaultconfigs', 'kubejs', 'configureddefaults', 'fancymenu_data')
$AddonFolders = @('mods', 'resourcepacks', 'shaderpacks', 'datapacks')

function Write-Utf8NoBom($Path, $Text) { [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding $false)) }
function Read-Json($Path) {
    try { Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json -ErrorAction Stop }
    catch { throw "Fichier JSON illisible : $Path`n($($_.Exception.Message))" }
}
$Sha1 = [Security.Cryptography.SHA1]::Create()
function Get-FileSha1($Path) { $s = [IO.File]::OpenRead($Path); try { ([BitConverter]::ToString($Sha1.ComputeHash($s)) -replace '-').ToLower() } finally { $s.Dispose() } }
# SHA1 d'un jar, retenu dans .mp/sha1.json tant que sa taille et sa date ne changent pas (1 Go de jars = 2-3 s a chaque fois sinon).
# Les scripts qui hachent beaucoup appellent Save-Sha1Cache a la fin.
$Sha1Cache = $null; $Sha1Dirty = $false
function Get-Sha1($Path) {
    $f = [IO.FileInfo](Convert-Path -LiteralPath $Path)
    if ($null -eq $script:Sha1Cache) {
        $script:Sha1Cache = @{}
        $c = Join-Path $MpDir 'sha1.json'
        if ([IO.File]::Exists($c)) { try { (Read-Json $c).PSObject.Properties | ForEach-Object { $script:Sha1Cache[$_.Name] = $_.Value } } catch { } }
    }
    $k = "$($f.FullName)|$($f.Length)|$($f.LastWriteTimeUtc.Ticks)"
    $h = $script:Sha1Cache[$k]
    if (-not $h) { $h = Get-FileSha1 $f.FullName; $script:Sha1Cache[$k] = $h; $script:Sha1Dirty = $true }
    return $h
}
function Save-Sha1Cache {
    if (-not $script:Sha1Dirty) { return }
    New-Item -ItemType Directory -Force $MpDir | Out-Null
    # Seulement les fichiers qui existent encore : le cache ne grossit pas a chaque mise a jour de mod
    $keep = [ordered]@{}; foreach ($k in $script:Sha1Cache.Keys) { if ([IO.File]::Exists(($k -split '\|')[0])) { $keep[$k] = $script:Sha1Cache[$k] } }
    Write-Utf8NoBom (Join-Path $MpDir 'sha1.json') ([pscustomobject]$keep | ConvertTo-Json -Compress)
    $script:Sha1Dirty = $false
}
function Get-BytesHash([byte[]]$Bytes) { [BitConverter]::ToString([Security.Cryptography.SHA1]::Create().ComputeHash($Bytes)) }
function Get-RelPath($Base, $Full) { $Full.Substring((Resolve-Path -LiteralPath $Base).Path.Length).TrimStart('\', '/').Replace('\', '/') }
# Tri par nom identique sous Windows et Linux (Sort-Object depend de la culture : la CI et les PC trieraient differemment)
function Sort-ByName($Items) {
    [object[]]$a = @($Items)
    [string[]]$keys = @($a | ForEach-Object { $_.name })
    # Casts explicites : sinon PowerShell prend la surcharge generique, qui trie une copie et laisse $a intact
    [Array]::Sort([Array]$keys, [Array]$a, [Collections.IComparer][StringComparer]::OrdinalIgnoreCase)
    return $a
}
# Profil choisi par mp import sur ce PC (fichier local, pas dans git)
$LocalProfile = Join-Path $RepoRoot '.mp-profile'
# Le profil CurseForge choisi par mp import, sinon celui qui porte le nom du pack (celui de mods.json), sauf si -Instance est donne
function Resolve-Instance($Instance) {
    if ($Instance) { return $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Instance) }
    if (Test-Path -LiteralPath $LocalProfile) {
        $p = (Get-Content -LiteralPath $LocalProfile -TotalCount 1).Trim()
        if (Test-Path -LiteralPath (Join-Path $p 'minecraftinstance.json')) { return $p }
    }
    $name = (Get-ModList).name
    $direct = Join-Path $InstancesRoot $name
    if (Test-Path -LiteralPath (Join-Path $direct 'minecraftinstance.json')) { return $direct }
    # Profil renomme dans CurseForge : le dossier peut garder son ancien nom, seul minecraftinstance.json change
    $found = @()
    foreach ($d in Get-ChildItem -LiteralPath $InstancesRoot -Directory -ErrorAction SilentlyContinue) {
        $j = Join-Path $d.FullName 'minecraftinstance.json'
        if (-not (Test-Path -LiteralPath $j)) { continue }
        $n = (Read-Json $j).name
        if ($n -eq $name) { return $d.FullName }
        $found += "  $n"
    }
    throw "Aucun profil CurseForge nomme '$name'.`nProfils trouves :`n$($found -join "`n")`nImporte le pack (README, etape 1), renomme ton profil en '$name' dans CurseForge, ou passe -Instance `"<dossier du profil>`"."
}

# Chemin du fichier dans l'instance (actif ou .disabled), $null si absent
function Find-Jar($Dir, $FileName) {
    foreach ($p in @([IO.Path]::Combine($Dir, $FileName), [IO.Path]::Combine($Dir, "$FileName.disabled"))) {
        if ([IO.File]::Exists($p)) { return $p }
    }
    return $null
}

function Get-RetiredModFiles($Instance, $Mods) {
    $keep = @{}
    foreach ($m in $Mods) { $keep[$m.fileName] = $true; $keep["$($m.fileName).disabled"] = $true }
    Get-ChildItem -LiteralPath (Join-Path $Instance 'mods') -File | Where-Object {
        $_.Name -match '\.jar(\.disabled)?$' -and -not $keep[$_.Name]
    }
}

# SHA1 de chaque entree d'un zip : nom -> hash
function Get-ZipEntryHashes($ZipPath) {
    $sha = [Security.Cryptography.SHA1]::Create()
    $map = @{}
    $zip = [IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        foreach ($e in $zip.Entries) {
            if ($e.FullName.EndsWith('/')) { continue }
            $s = $e.Open()
            try { $map[$e.FullName] = [BitConverter]::ToString($sha.ComputeHash($s)) } finally { $s.Dispose() }
        }
    } finally { $zip.Dispose() }
    return $map
}

# ---------- liste des mods (mods.json) ----------
# Une ligne de mods.json commencee par // est ignoree (mod retire). PowerShell 5.1 ne connait pas les commentaires JSON : on les enleve.
# Lu une fois par commande (relu si mods.json change) : index, test, sync... l'appellent plusieurs fois
$ModListCache = $null
function Convert-ModList([string]$Text) {
    ($Text -replace '(?m)^\s*//.*$' -replace ',(\s*\])', '$1') | ConvertFrom-Json
}

# Le profil CurseForge suffixe Fabric/Quilt avec la version de Minecraft.
# L'archive la declare dans minecraft.version, separement du chargeur.
function Get-CurseForgeManifestLoader([string]$Loader, [string]$Minecraft) {
    if (-not $Minecraft) { return $Loader }
    return ($Loader -replace "^((?:fabric|quilt)-.+)-$([regex]::Escape($Minecraft))$", '$1')
}

function Write-PlanList($List, $Before) {
    $new = $List | ConvertTo-Json -Depth 8 -Compress
    if ($new -ceq ($Before | ConvertTo-Json -Depth 8 -Compress)) { return }
    Write-Utf8NoBom $ModsJson ($List | ConvertTo-Json -Depth 8)
    $script:ModListCache = $null
    Write-ModsDoc
}
function Get-ModList {
    $f = [IO.FileInfo]$ModsJson
    $k = "$($f.Length)|$($f.LastWriteTimeUtc.Ticks)"
    if ($script:ModListCache -and $script:ModListCache.k -eq $k) { return $script:ModListCache.v }
    $v = Convert-ModList ([IO.File]::ReadAllText($ModsJson))
    $script:ModListCache = @{ k = $k; v = $v }
    return $v
}
function Get-Slug($m) {
    if ($m.page) { return ($m.page.TrimEnd('/') -split '/')[-1] }
    return ($m.name -replace '[^A-Za-z0-9]+', '-').ToLower().Trim('-')
}
function Get-PatchName($m) { "$($m.projectID)-$(Get-Slug $m)" }

# Un mod par id CurseForge, slug, nom de dossier de patch, ou bout de nom
function Find-ModEntry($Query) {
    $mods = @((Get-ModList).mods)
    $hit = @($mods | Where-Object { "$($_.projectID)" -eq $Query -or (Get-Slug $_) -eq $Query -or (Get-PatchName $_) -eq $Query })
    if (-not $hit) { $hit = @($mods | Where-Object { $_.name -like "*$Query*" -or $_.fileName -like "*$Query*" }) }
    if ($hit.Count -ne 1) {
        $names = ($hit | ForEach-Object { "  $(Get-PatchName $_)  ($($_.name))" }) -join "`n"
        throw "'$Query' correspond a $($hit.Count) mod(s). Precise avec l'id ou le slug :`n$names"
    }
    return $hit[0]
}

# Fichier original CurseForge (cache local, SHA1 verifie). Pas besoin de cle API : le CDN est public.
function Get-AddonUrl($m) {
    if ($m.url) { return $m.url }  # mod Modrinth, ou lien mis a la main dans mods.json
    if ($m.projectID -lt 0) { throw "$($m.fileName) n'est ni sur CurseForge ni sur Modrinth : copie le jar a la main dans $($m.folder)/ (ou mets un lien de telechargement dans ""url"" de mods.json)" }
    "https://mediafilez.forgecdn.net/files/$([math]::Floor($m.fileID / 1000))/$($m.fileID % 1000)/$([uri]::EscapeDataString($m.fileName))" }
function Test-AddonCached($m) { $p = Join-Path $CacheDir "$($m.fileID)"; [IO.File]::Exists($p) -and (-not $m.sha1 -or (Get-Sha1 $p) -eq $m.sha1) }
function Test-ProfileAddon($Mod, $Instance, $Patches) {
    $jar = Find-Jar (Join-Path $Instance $Mod.folder) $Mod.fileName
    if (-not $jar) { return $false }
    if (-not $Mod.sha1 -or (Get-Sha1 $jar) -eq $Mod.sha1) { return $true }
    $patch = $Patches["$($Mod.projectID)"]
    return $patch -and $patch.meta.fileID -eq $Mod.fileID -and (Get-PatchState $patch $jar) -eq 'patched'
}

function Get-SharedProfileArchive($Root, $Pack) {
    $name = $Pack.name -replace '[^a-zA-Z0-9._-]', '_'
    Join-Path $Root "$name-$(Get-LocalId $Pack.name).mp-profile.zip"
}

# Copie un mod local exact vers le cache. Le dossier Drive est lu comme un dossier local.
function Save-SharedAddon($m) {
    if ($m.projectID -ge 0 -or $m.url -or $m.sha1 -notmatch '^[a-f0-9]{40}$' -or
        "$($m.fileID)" -notmatch '^-[0-9]+$') { return $false }
    if (Test-AddonCached $m) { return $true }
    $name = [string]$m.fileName
    if (-not $name -or $name.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
        $name -in @('.', '..')) { return $false }

    $config = Join-Path $MpDir 'shared-mods.json'
    if (-not [IO.File]::Exists($config)) { return $false }
    $part = $null
    try {
        $root = [string](Read-Json $config).localPath
        if ($root -notmatch '^(?:[a-z]:[\\/]|\\\\[^\\])') { return $false }
        $source = Join-Path $root $name
        [void][IO.Directory]::CreateDirectory($CacheDir)
        $part = Join-Path $CacheDir "$($m.fileID)-$([guid]::NewGuid()).part"
        if ([IO.File]::Exists($source)) {
            [IO.File]::Copy($source, $part)
        } elseif ($m.folder -eq 'mods' -and [IO.File]::Exists($ModsJson)) {
            $archive = Get-SharedProfileArchive $root (Get-ModList)
            if (-not [IO.File]::Exists($archive)) { return $false }
            $zip = [IO.Compression.ZipFile]::OpenRead($archive)
            try {
                $entry = $zip.GetEntry("mods/$name")
                if (-not $entry) { $entry = $zip.GetEntry("mods/$name.disabled") }
                if (-not $entry) { return $false }
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $part)
            } finally { $zip.Dispose() }
        } else { return $false }
        if ((Get-FileSha1 $part) -ne $m.sha1) {
            Write-Warning "$($name) : empreinte SHA1 differente dans le dossier partage. Fichier ignore."
            return $false
        }
        $cached = Join-Path $CacheDir "$($m.fileID)"
        if ([IO.File]::Exists($cached)) {
            [IO.File]::Replace($part, $cached, [NullString]::Value)
        } else {
            try { [IO.File]::Move($part, $cached) }
            catch { if (-not (Test-AddonCached $m)) { throw } }
        }
        Write-Host "  dossier partage : $name"
        return $true
    } catch {
        Write-Warning "$($name) : lecture du dossier partage impossible ($($_.Exception.Message))."
        return $false
    } finally {
        if ($part -and [IO.File]::Exists($part)) { Remove-Item -LiteralPath $part -ErrorAction SilentlyContinue }
    }
}

function Get-AddonFile($m) {
    $path = Join-Path $CacheDir "$($m.fileID)"
    if (-not (Test-AddonCached $m) -and -not (Save-SharedAddon $m)) { Save-AddonFiles @($m) }
    return $path
}
# Telecharge en parallele (8 a la fois) ceux qui ne sont pas deja dans le cache
function Save-AddonFiles($Mods) {
    New-Item -ItemType Directory -Force $CacheDir | Out-Null
    $todo = [Collections.Generic.Queue[object]]::new()
    foreach ($m in $Mods) { if (-not (Test-AddonCached $m)) { $todo.Enqueue($m) } }
    $running = @{}
    $failed = @()
    while ($todo.Count -or $running.Count) {
        while ($todo.Count -and $running.Count -lt 8) {
            $m = $todo.Dequeue()
            Write-Host "  telechargement $($m.fileName)"
            $wc = New-Object Net.WebClient
            $running[$wc] = @{ m = $m; task = $wc.DownloadFileTaskAsync((Get-AddonUrl $m), (Join-Path $CacheDir "$($m.fileID).part")) }
        }
        [void][Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($running.Values | ForEach-Object { $_.task }))
        foreach ($wc in @($running.Keys)) {
            $r = $running[$wc]
            if (-not $r.task.IsCompleted) { continue }
            $running.Remove($wc); $wc.Dispose()
            $m = $r.m; $part = Join-Path $CacheDir "$($m.fileID).part"; $path = Join-Path $CacheDir "$($m.fileID)"
            if ($r.task.IsFaulted) { $failed += "$($m.fileName) : $($r.task.Exception.InnerException.Message)"; Remove-Item -LiteralPath $part -ErrorAction SilentlyContinue; continue }
            if ($m.sha1 -and (Get-FileSha1 $part) -ne $m.sha1) { Remove-Item -LiteralPath $part; $failed += "$($m.fileName) : SHA1 different de CurseForge"; continue }
            Move-Item -LiteralPath $part -Destination $path -Force
        }
    }
    if ($failed) { throw "Telechargement impossible :`n  $($failed -join "`n  ")" }
}

# ---------- patches (mod-patches/<id>-<slug>/) ----------
function Get-Patches {
    if (-not (Test-Path $PatchRoot)) { return @() }
    @(Get-ChildItem -LiteralPath $PatchRoot -Recurse -Filter patch.json | ForEach-Object {
            [pscustomobject]@{ meta = (Read-Json $_.FullName); dir = $_.DirectoryName; name = $_.Directory.Name }
        })
}
function Get-Removed($Patch) {
    $f = Join-Path $Patch.dir 'removed.txt'
    if (Test-Path -LiteralPath $f) { @(Get-Content -LiteralPath $f | Where-Object { $_ }) } else { @() }
}

# 'original' | 'patched' | 'other' (autre version, ou modifie a la main sans export)
function Get-PatchState($Patch, $Jar) {
    if ((Get-Sha1 $Jar) -eq $Patch.meta.originalSha1) { return 'original' }
    $inJar = Get-ZipEntryHashes $Jar
    $filesDir = Join-Path $Patch.dir 'files'
    if (Test-Path -LiteralPath $filesDir) {
        foreach ($f in Get-ChildItem -LiteralPath $filesDir -Recurse -File) {
            if ($inJar[(Get-RelPath $filesDir $f.FullName)] -ne (Get-BytesHash ([IO.File]::ReadAllBytes($f.FullName)))) { return 'other' }
        }
    }
    foreach ($n in Get-Removed $Patch) { if ($inJar.ContainsKey($n)) { return 'other' } }
    return 'patched'
}

function Invoke-ApplyPatch($Patch, $Jar) {
    $zip = [IO.Compression.ZipFile]::Open($Jar, 'Update')
    try {
        foreach ($n in Get-Removed $Patch) { $e = $zip.GetEntry($n); if ($e) { $e.Delete() } }
        $filesDir = Join-Path $Patch.dir 'files'
        if (Test-Path -LiteralPath $filesDir) {
            foreach ($f in Get-ChildItem -LiteralPath $filesDir -Recurse -File) {
                $rel = Get-RelPath $filesDir $f.FullName
                $e = $zip.GetEntry($rel); if ($e) { $e.Delete() }
                [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $rel)
            }
        }
    } finally { $zip.Dispose() }
}

# Remet le jar d'origine (sauvegarde l'ancien dans mods-backup/) puis applique le patch
function Sync-Patch($Patch, $Instance) {
    $jar = Find-Jar (Join-Path $Instance 'mods') $Patch.meta.fileName
    if (-not $jar) { Write-Warning "$($Patch.name) : $($Patch.meta.fileName) absent de l'instance (mod mis a jour ?), patch ignore"; return $false }
    $state = Get-PatchState $Patch $jar
    if ($state -eq 'patched') { Write-Host "  $($Patch.name) deja applique"; return $true }
    if ($state -eq 'other') {
        $m = [pscustomobject]@{
            projectID = $Patch.meta.projectID; fileID = $Patch.meta.fileID
            fileName = $Patch.meta.fileName; sha1 = $Patch.meta.originalSha1
        }
        if ($m.projectID -lt 0) {
            $entry = (Get-ModList).mods | Where-Object { $_.projectID -eq $m.projectID -and $_.fileID -eq $m.fileID -and $_.sha1 -eq $m.sha1 } | Select-Object -First 1
            if ($entry) { $m = $entry }
        }
        $original = Get-AddonFile $m
        $backup = Join-Path $Instance 'mods-backup'
        New-Item -ItemType Directory -Force $backup | Out-Null
        Copy-Item -LiteralPath $jar -Destination (Join-Path $backup "$(Get-Date -Format yyyyMMdd-HHmmss)-$(Split-Path -Leaf $jar)")
        Copy-Item -LiteralPath $original -Destination $jar -Force
        Write-Host "  $($Patch.name) : ancien jar sauvegarde dans mods-backup/"
    }
    Invoke-ApplyPatch $Patch $jar
    Write-Host "  $($Patch.name) applique"
    return $true
}

# modIds d'un jar (ids), de ses librairies embarquees META-INF/jarjar (bundled), et mods requis (needs)
function Get-ModInfo($Jar) {
    $info = @{ ids = @(); bundled = @(); needs = @() }
    $zip = [IO.Compression.ZipFile]::OpenRead($Jar)
    try { Add-ModInfo $zip $info $true } finally { $zip.Dispose() }
    return $info
}
# Ids fournis par le jeu et le loader : aucun mod ne les apporte
$PlatformIds = @('minecraft', 'java', 'neoforge', 'forge', 'fabricloader', 'fabric-loader')
function Read-ModsToml($Zip) {  # NeoForge, sinon Forge (meme format)
    $t = Read-ZipText $Zip 'META-INF/neoforge.mods.toml'
    if (-not $t) { $t = Read-ZipText $Zip 'META-INF/mods.toml' }
    if ($t) { $t -replace '(?m)^\s*#.*$' }
}
function Read-FabricJson($Zip) {
    $t = Read-ZipText $Zip 'fabric.mod.json'
    if ($t) { try { $t | ConvertFrom-Json } catch { $null } }  # certains auteurs y laissent des retours a la ligne non echappes
}
function Add-ModInfo($Zip, $Info, $Top) {
    $toml = Read-ModsToml $Zip
    $fab = Read-FabricJson $Zip
    if ($fab.id) {
        if ($Top) { $Info.ids += $fab.id } else { $Info.bundled += $fab.id }
        $Info.bundled += @($fab.provides | Where-Object { $_ -is [string] })
        if ($Top -and $fab.depends) { $Info.needs += @($fab.depends.PSObject.Properties.Name) }
    }
    if ($toml) {
        foreach ($sec in $toml -split '(?m)^\s*(?=\[)') {
            if ($sec -notmatch 'modId\s*=\s*"([^"]+)"') { continue }
            $id = $Matches[1]
            if ($sec.StartsWith('[[mods]]')) { if ($Top) { $Info.ids += $id } else { $Info.bundled += $id } }
            elseif ($Top -and $sec.StartsWith('[[dependencies') -and $sec -notmatch 'side\s*=\s*"SERVER"' -and
                ($sec -match 'type\s*=\s*"required"' -or $sec -match 'mandatory\s*=\s*true')) { $Info.needs += $id }
        }
    }
    foreach ($n in $Zip.Entries) {  # META-INF/jarjar/ ou META-INF/jars/ selon le mod
        if (-not ($n.FullName.StartsWith('META-INF/') -and $n.FullName.EndsWith('.jar'))) { continue }
        $ms = New-Object IO.MemoryStream
        $s = $n.Open(); try { $s.CopyTo($ms) } finally { $s.Dispose() }
        $inner = New-Object IO.Compression.ZipArchive($ms)
        try { Add-ModInfo $inner $Info $false } finally { $inner.Dispose() }
    }
}

# ---------- MODS.md (genere depuis mods.json) ----------
function Write-ModsDoc {
    $list = Get-ModList
    $patched = @{}; foreach ($p in Get-Patches) { $patched["$($p.meta.projectID)"] = $p.name }
    $mods = @($list.mods)
    $on = @($mods | Where-Object enabled).Count
    $lines = @(
        "# Mods de $($list.name) $($list.version)", '',
        "Minecraft $($list.minecraft), $($list.modLoader). $on actifs, $($mods.Count - $on) desactives, $($patched.Count) modifies par nous.", '',
        '> Fichier genere depuis `mods.json` par `mp export` ou la synchronisation. Ne pas l''editer a la main.', '',
        '| Mod | Type | Fichier | Actif | Notre patch |', '|---|---|---|---|---|'
    )
    foreach ($m in Sort-ByName $mods) {
        $name = $m.name -replace '\|', '/' -replace '([\[\]])', '\$1'
        $link = if ($m.page) { "[$name]($($m.page))" } else { $name }
        $act = if ($m.enabled) { 'oui' } else { 'non' }
        $p = if ($patched["$($m.projectID)"]) { "[$($patched["$($m.projectID)"])](mod-patches/$($patched["$($m.projectID)"]))" } else { '' }
        $lines += "| $link | $($m.folder) | ``$($m.fileName)`` | $act | $p |"
    }
    Write-Utf8NoBom (Join-Path $RepoRoot 'MODS.md') (($lines -join "`n") + "`n")
}

# ---------- Java (celui fourni par CurseForge, sinon JAVA_HOME / PATH) ----------
function Get-JavaTool($Tool) {
    $cf = Get-ChildItem -LiteralPath (Join-Path $CfInstall 'runtime') -Recurse -Filter "$Tool.exe" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like '*java-runtime-delta*' } | Select-Object -First 1  # delta = Java 21
    if ($cf) { return $cf.FullName }
    if ($env:JAVA_HOME) { return (Join-Path $env:JAVA_HOME "bin/$Tool") }
    return $Tool
}

# Classpath pour compiler (ou pour l'IDE) le code d'un mod : le mod d'origine, Minecraft + NeoForge (mappings Mojang),
# leurs librairies, et tous les mods de l'instance
function Get-DevClasspath($m, $Instance) {
    $list = Get-ModList
    $nfVersion = $list.modLoader -replace '^neoforge-', ''
    $libs = Join-Path $CfInstall 'libraries'
    $nfJson = Join-Path $CfInstall "versions/neoforge-$nfVersion/neoforge-$nfVersion.json"
    $mcJson = Join-Path $CfInstall "versions/$($list.minecraft)/$($list.minecraft).json"
    foreach ($vj in $nfJson, $mcJson) { if (-not (Test-Path -LiteralPath $vj)) { throw "$vj introuvable : lance le modpack une fois depuis CurseForge" } }
    $nf = Read-Json $nfJson
    $gameArgs = @($nf.arguments.game)
    $neoForm = $gameArgs[[array]::IndexOf($gameArgs, '--fml.neoFormVersion') + 1]
    $libPaths = @(@($nf.libraries) + @((Read-Json $mcJson).libraries) | Where-Object { $_.downloads.artifact.path } | ForEach-Object { Join-Path $libs $_.downloads.artifact.path })
    $asm = $libPaths | Where-Object { $_ -match '[\\/]org[\\/]ow2[\\/]asm[\\/]asm[\\/]' } | Select-Object -First 1
    # Les mods ouvrent des membres prives de Minecraft avec des access transformers : on compile contre des copies "tout public"
    function Get-PublicJar($Jar) {
        $item = Get-Item -LiteralPath $Jar
        $pubJar = Join-Path $CacheDir "public-$($item.Length)-$($item.Name -replace '[^\w.-]', '_')"
        if (-not (Test-Path -LiteralPath $pubJar)) {
            Write-Host "  preparation de $($item.Name) pour la compilation (une seule fois)"
            & (Get-JavaTool 'java') -cp $asm (Join-Path $PSScriptRoot 'tools/Publicize.java') $Jar "$pubJar.part"
            if ($LASTEXITCODE) { throw "Publicize a echoue sur $Jar" }
            Move-Item -LiteralPath "$pubJar.part" -Destination $pubJar
        }
        return $pubJar
    }
    $cp = New-Object System.Collections.Generic.List[string]
    $cp.Add((Get-PublicJar (Get-AddonFile $m)))
    $cp.Add((Get-PublicJar (Join-Path $libs "net/neoforged/neoforge/$nfVersion/neoforge-$nfVersion-client.jar")))  # classes Minecraft patchees par NeoForge
    $cp.Add((Get-PublicJar (Join-Path $libs "net/minecraft/client/$($list.minecraft)-$neoForm/client-$($list.minecraft)-$neoForm-srg.jar")))  # le reste de Minecraft
    $cp.Add((Join-Path $libs "net/neoforged/neoforge/$nfVersion/neoforge-$nfVersion-universal.jar"))
    $libPaths | ForEach-Object { $cp.Add($_) }
    # shortcut: les librairies embarquees (META-INF/jarjar) des mods ne sont pas dans le classpath ; a ajouter si javac ne trouve pas une classe
    Get-ChildItem -LiteralPath (Join-Path $Instance 'mods') -Filter *.jar | ForEach-Object { $cp.Add($_.FullName) }
    return @($cp | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -Unique | ForEach-Object { $_.Replace('\', '/') })
}

# ---------- base/ : le modpack d'origine (profil pris par mp import), pour savoir ce qu'on a change ----------
$BaseRoot = Join-Path $RepoRoot 'base'
$MpDir = Join-Path $RepoRoot '.mp'  # genere sur ce PC (index pour VS Code, cache), pas dans git

function Test-SameFile($A, $B) { ([IO.FileInfo]$A).Length -eq ([IO.FileInfo]$B).Length -and (Get-FileSha1 $A) -eq (Get-FileSha1 $B) }

# Nos modifs dans overrides/ : fichiers absents de base/overrides ou differents. Sans base/, seuls kubejs/assets et
# kubejs/data comptent (ils remplacent des fichiers des mods) : on ne sait pas quelles configs viennent du modpack d'origine.
function Get-ModifiedOverrides {
    $ov = Join-Path $RepoRoot 'overrides'
    $bov = Join-Path $BaseRoot 'overrides'
    $hasBase = Test-Path -LiteralPath $bov
    if (-not (Test-Path -LiteralPath $ov)) { return }
    $root = (Resolve-Path -LiteralPath $ov).Path
    if ($hasBase) { $bov = (Resolve-Path -LiteralPath $bov).Path }
    foreach ($f in [IO.Directory]::EnumerateFiles($root, '*', 'AllDirectories')) {
        $native = $f.Substring($root.Length + 1)
        $rel = $native.Replace('\', '/')
        $b = if ($hasBase) { [IO.Path]::Combine($bov, $native) }
        $inBase = $hasBase -and [IO.File]::Exists($b)
        if ($hasBase) {
            # Test-SameFile en ligne : ~1000 fichiers, l'appel de fonction PowerShell coute plus cher que le hash
            if ($inBase -and ([IO.FileInfo]$b).Length -eq ([IO.FileInfo]$f).Length -and
                [Convert]::ToBase64String($Sha1.ComputeHash([IO.File]::ReadAllBytes($b))) -eq [Convert]::ToBase64String($Sha1.ComputeHash([IO.File]::ReadAllBytes($f)))) { continue }
        }
        elseif ($rel -notmatch '^kubejs/(assets|data)/') { continue }
        [pscustomobject]@{ rel = $rel; path = $f; base = $(if ($inBase) { $b } else { $null }); owner = $null }
    }
}

function Read-ZipText($Zip, $Name) {
    $e = $Zip.GetEntry($Name)
    if (-not $e) { return $null }
    $r = New-Object IO.StreamReader($e.Open())
    try { return $r.ReadToEnd() } finally { $r.Dispose() }
}
function Get-Count($Value) { @($Value | Where-Object { $_ }).Count }

# modIds d'un jar et ce qu'il dit de son cote : client (inutile sur le serveur), server, ou both.
# sure = indice certain (dossier, displayTest) ; content = ajoute blocs/recettes/monde ; art = modeles/textures/sons.
# Get-ModSide (index.ps1) les combine avec les tags CurseForge.
function Read-JarFacts($Jar, $Folder) {
    $f = [ordered]@{ ids = @(); needs = @(); side = 'both'; why = 'rien ne le limite a un cote'; sure = $false; content = $false; art = $false; bundled = @(); clientNeeds = @(); name = ''; loaders = @(); reqs = @() }
    if ($Folder -in 'resourcepacks', 'shaderpacks') { $f.side = 'client'; $f.why = "dans $Folder/"; $f.sure = $true; return $f }
    if ($Folder -eq 'datapacks') { $f.side = 'server'; $f.why = 'datapack'; $f.sure = $true; return $f }
    $zip = [IO.Compression.ZipFile]::OpenRead($Jar)
    try {
        # Pour mp test : librairies embarquees et mods requis par le client (Get-ModInfo), lus une fois et gardes en cache
        $mi = @{ ids = @(); bundled = @(); needs = @() }; Add-ModInfo $zip $mi $true
        $f.ids = $mi.ids; $f.bundled = $mi.bundled; $f.clientNeeds = $mi.needs
        # Pour Get-ModCompat : nom, loaders du jar, versions de Minecraft et du loader demandees (reqs)
        $fab = Read-FabricJson $zip
        $tomls = [ordered]@{ neoforge = Read-ZipText $zip 'META-INF/neoforge.mods.toml'; forge = Read-ZipText $zip 'META-INF/mods.toml' }
        $f.loaders = @($(if ($fab) { 'fabric' }); $(if ($zip.GetEntry('quilt.mod.json')) { 'quilt' }); @($tomls.Keys | Where-Object { $tomls[$_] }))
        if ($fab) {
            $f.name = "$($fab.name)"
            # une liste = l'une ou l'autre
            foreach ($d in 'minecraft', 'fabricloader') { if ($fab.depends.$d) { $f.reqs += @{ on = $d; loader = 'fabric'; range = @($fab.depends.$d) -join '||' } } }
        }
        foreach ($l in @($tomls.Keys)) {
            $t = $tomls[$l] -replace '(?m)^\s*#.*$'
            if (-not $t) { continue }
            if (-not $f.name -and $t -match 'displayName\s*=\s*"([^"]+)"') { $f.name = $Matches[1] }
            foreach ($sec in $t -split '(?m)^\s*(?=\[)') {
                if ($sec.StartsWith('[[dependencies') -and $sec -match 'modId\s*=\s*"(minecraft|forge|neoforge)"') {
                    $on = $Matches[1]
                    if ($sec -match 'versionRange\s*=\s*"([^"]+)"') { $f.reqs += @{ on = $on; loader = $l; range = $Matches[1] } }
                }
            }
        }
        $names = $zip.Entries.FullName
        $content = $names -match '^(assets/[^/]+/blockstates/|data/[^/]+/(recipes?|loot_tables?|worldgen|advancements?|structures?)/)' | Select-Object -First 1
        $f.content = [bool]$content
        $f.art = [bool]($names -match '^assets/[^/]+/(blockstates|models|textures|sounds)/' | Select-Object -First 1)
        if ($fab.environment -in 'client', 'server') { $f.side = $fab.environment; $f.why = "fabric.mod.json : environment = $($fab.environment)"; $f.sure = $true; return $f }
        if ($fab) { $f.needs = @($fab.depends.PSObject.Properties.Name) }
        $toml = Read-ModsToml $zip
        if (-not $toml) { if (-not $fab) { $f.why = 'pas de mods.toml ni fabric.mod.json (librairie ?)' }; return $f }
        foreach ($sec in $toml -split '(?m)^\s*(?=\[)') {
            if ($sec -notmatch 'modId\s*=\s*"([^"]+)"') { continue }
            $id = $Matches[1]  # les -match suivants ecrasent $Matches
            if ($sec.StartsWith('[[dependencies') -and $sec -notmatch 'side\s*=\s*"CLIENT"' -and ($sec -match 'type\s*=\s*"required"' -or $sec -match 'mandatory\s*=\s*true')) { $f.needs += $id }
        }
        if ($toml -match 'displayTest\s*=\s*"(IGNORE_SERVER_VERSION|IGNORE_ALL_VERSION)"') {
            $f.side = 'client'; $f.why = "displayTest = $($Matches[1]) : le serveur n'en a pas besoin"; $f.sure = $true; return $f
        }
        $n = @{ common = 0; client = 0; server = 0 }
        foreach ($c in [regex]::Matches($toml, 'config\s*=\s*"([^"]+\.json)"')) {
            $j = Read-ZipText $zip $c.Groups[1].Value
            if (-not $j) { continue }
            try { $mx = $j | ConvertFrom-Json } catch { continue }
            $n.common += Get-Count $mx.mixins; $n.client += Get-Count $mx.client; $n.server += Get-Count $mx.server
        }
        # Des blocs ou des recettes : le serveur doit les connaitre, meme si les mixins sont tous cote client
        if ($content -and $n.client -and -not $n.common -and -not $n.server) { $f.why = "mixins client, mais ajoute du contenu ($content)" }
        elseif ($n.client -and -not $n.common -and -not $n.server) { $f.side = 'client'; $f.why = "seulement des mixins client ($($n.client))" }
        elseif ($n.server -and -not $n.common -and -not $n.client) { $f.side = 'server'; $f.why = "seulement des mixins serveur ($($n.server))" }
    } finally { $zip.Dispose() }
    return $f
}

# Mods d'un profil CurseForge, au format de mods.json
function Get-InstanceMods($Instance) {
    $inst = Read-Json (Join-Path $Instance 'minecraftinstance.json')
    $addons = @($inst.installedAddons | Where-Object { $_.installedFile -and ($AddonFolders -contains (Split-Path -Leaf $_.modFolderPath)) })
    foreach ($a in Sort-ByName $addons) {
        $f = $a.installedFile
        $folder = Split-Path -Leaf $a.modFolderPath
        # Retire par sync.ps1 (deplace dans mods-removed/) : CurseForge le liste encore, mais il n'est plus dans le pack
        # Nom sur le disque : CurseForge le change parfois ("A [Alpha].jar" pour le fichier "A-Alpha.jar" du CDN)
        $disk = if ($a.fileNameOnDisk) { $a.fileNameOnDisk -replace '\.disabled$' } else { $f.fileName }
        if (-not (Find-Jar (Join-Path $Instance $folder) $disk)) { continue }
        $o = [ordered]@{
            name      = $a.name
            projectID = [int]$a.addonID
            fileID    = [int]$f.id
            fileName  = $disk
            folder    = $folder
            enabled   = [bool]($a.isEnabled -and [IO.File]::Exists([IO.Path]::Combine($Instance, $folder, $disk)))
            sha1      = $(foreach ($h in $f.hashes) { if ($h.type -eq 1) { $h.value } })
            page      = $a.webSiteURL
        }
        # mod hors CurseForge inscrit par Register-ProfileAddons, ou fichier renomme : Get-AddonUrl ne peut pas deviner le lien
        if ($o.projectID -lt 0 -or $disk -ne $f.fileName) { $o.url = $f.downloadUrl }
        $o
    }
}

# Inscrit les mods hors CurseForge de $Mods (projectID negatif) dans la liste du profil (minecraftinstance.json), pour que l'app
# CurseForge les affiche. Entree copiee d'un mod CurseForge du profil, videe de ce qui le relie a CurseForge (auteur, mises a jour...).
function Register-ProfileAddons($Instance, $Mods) {
    $file = Join-Path $Instance 'minecraftinstance.json'
    $inst = Read-Json $file
    $have = @{}; foreach ($a in $inst.installedAddons) { $have[$a.installedFile.fileName] = $true; if ($a.fileNameOnDisk) { $have[$a.fileNameOnDisk -replace '\.disabled$'] = $true } }
    $todo = @($Mods | Where-Object { $_.projectID -lt 0 -and $_.folder -eq 'mods' -and -not $have[$_.fileName] })
    $template = @($inst.installedAddons | Where-Object { $_.addonID -gt 0 -and $_.categorySection.path -eq 'mods' })[0]
    if (-not $todo -or -not $template) { return }
    $now = (Get-Date).ToUniversalTime().ToString('o')
    $added = foreach ($m in $todo) {
        $jar = Find-Jar (Join-Path $Instance 'mods') $m.fileName
        if (-not $jar) { continue }
        $e = $template | ConvertTo-Json -Depth 20 | ConvertFrom-Json  # copie profonde
        $e.instanceID = [guid]::NewGuid().ToString(); $e.addonID = $m.projectID; $e.name = $m.name
        $e.fileNameOnDisk = [IO.Path]::GetFileName($jar); $e.filePaths = @($jar); $e.isEnabled = [bool]$m.enabled
        $e.webSiteURL = $m.page; $e.issuesURL = $null; $e.wikiURL = $null; $e.thumbnailUrl = $null
        $e.authors = @(); $e.primaryAuthor = ''; $e.categoryIds = @(); $e.tags = @(); $e.latestFile = $null
        $e.dateInstalled = $now; $e.dateUpdated = $now; $e.isModified = $false; $e.isFuzzyMatch = $false; $e.manifestName = $null
        $f = $e.installedFile
        $f.id = $m.fileID; $f.projectId = $m.projectID; $f.fileName = $m.fileName; $f.fileNameOnDisk = $e.fileNameOnDisk; $f.fileDate = $now
        $f.fileLength = ([IO.FileInfo]$jar).Length; $f.downloadUrl = $m.url; $f.dependencies = @(); $f.modules = @(); $f.packageFingerprint = 0
        $f.gameVersion = @(); $f.sortableGameVersion = @(); $f.hashes = @([pscustomobject]@{ type = 1; value = $m.sha1 })
        $e
    }
    if (-not $added) { return }
    $bak = "$file.bak-mp"
    if (-not [IO.File]::Exists($bak)) { Copy-Item -LiteralPath $file -Destination $bak }  # une fois : l'etat avant notre premiere ecriture
    $inst.installedAddons = @($inst.installedAddons) + @($added)
    Write-Utf8NoBom $file ($inst | ConvertTo-Json -Depth 30)
    foreach ($e in $added) { Write-Host "  ajoute a la liste du profil CurseForge : $($e.name)" }
}

# Dossier d'un profil CurseForge, par son chemin, le nom de son dossier ou son nom dans l'app
function Find-Profile($From) {
    if (Test-Path -LiteralPath (Join-Path $From 'minecraftinstance.json')) { return (Resolve-Path -LiteralPath $From).Path }
    $names = @()
    foreach ($d in Get-ChildItem -LiteralPath $InstancesRoot -Directory -ErrorAction SilentlyContinue) {
        $j = Join-Path $d.FullName 'minecraftinstance.json'
        if (-not (Test-Path -LiteralPath $j)) { continue }
        $n = (Read-Json $j).name
        if ($d.Name -eq $From -or $n -eq $From) { return $d.FullName }
        $names += "  $n"
    }
    throw "Aucun modpack '$From' dans CurseForge. Installe-le dans l'app, puis relance. Profils trouves :`n$($names -join "`n")"
}

# base/ = copie du profil tel quel (configs + liste de mods) : la reference contre laquelle on mesure nos modifs
function Save-Base($Dir) {
    New-Item -ItemType Directory -Force $BaseRoot | Out-Null
    foreach ($d in $OverrideDirs) {
        $src = Join-Path $Dir $d; $dst = Join-Path $BaseRoot "overrides/$d"
        if (Test-Path -LiteralPath $src) { robocopy $src $dst /MIR /XF *.bak *.bak.* *.log resourceful-config-web.json /NJH /NJS /NFL /NDL /NP | Out-Null }
        elseif (Test-Path -LiteralPath $dst) { Remove-Item -Recurse -Force -LiteralPath $dst }
    }
    $inst = Read-Json (Join-Path $Dir 'minecraftinstance.json')
    $mods = @(Get-InstanceMods $Dir)
    Write-Utf8NoBom (Join-Path $BaseRoot 'mods.json') ([ordered]@{ name = $inst.name; minecraft = $inst.gameVersion; modLoader = $inst.baseModLoader.name; mods = $mods } | ConvertTo-Json -Depth 5)
    Write-Utf8NoBom (Join-Path $BaseRoot 'base.json') ([ordered]@{ name = $inst.name; profile = Split-Path -Leaf $Dir; date = (Get-Date -Format 'yyyy-MM-dd HH:mm') } | ConvertTo-Json)
    Write-Host "Reference (base/) : $($inst.name), $($mods.Count) mods, Minecraft $($inst.gameVersion), $($inst.baseModLoader.name)"
}

# Tags d'environnement mis par l'auteur sur CurseForge (cle : projectID) : @('Client'), @('Server'), les deux ou rien
function Get-CurseForgeSides($Instance) {
    $t = @{}
    foreach ($a in (Read-Json (Join-Path $Instance 'minecraftinstance.json')).installedAddons) {
        $g = @($a.installedFile.gameVersion)
        $t["$($a.addonID)"] = @('Client', 'Server' | Where-Object { $g -contains $_ })
    }
    return $t
}

# Cote auto d'un mod : indice certain du jar > tags CurseForge (verifies contre le contenu du jar) > devinette du jar
function Get-ModSide($Facts, $Tags) {
    if (-not $Facts) { return 'both', 'jar absent du profil' }
    if ($Facts.sure) { return $Facts.side, $Facts.why }
    $c = $Tags -contains 'Client'; $s = $Tags -contains 'Server'
    if ($c -and $s) { return 'both', 'CurseForge : client et serveur' }
    if ($c -and $Facts.content) { return 'both', 'CurseForge : client seulement, mais le jar ajoute des blocs / recettes / structures' }
    if ($c) { return 'client', 'CurseForge : client seulement' }
    if ($s -and $Facts.art) { return 'both', 'CurseForge : serveur seulement, mais le jar a des modeles / textures / sons' }
    if ($s) { return 'server', 'CurseForge : serveur seulement' }
    return $Facts.side, "$($Facts.why) (pas de tag CurseForge)"
}

# Faits de chaque mod (cle : projectID), lus dans les jars du profil, avec un cache par fileID dans .mp/
function Get-ModFacts($Instance) {
    $cacheFile = Join-Path $MpDir 'jar-facts-7.json'  # changer le numero quand Read-JarFacts change
    $cache = @{}
    # Cache abime (conflit git, PC coupe pendant l'ecriture) : on le refait
    if (Test-Path -LiteralPath $cacheFile) { try { (Read-Json $cacheFile).PSObject.Properties | ForEach-Object { $cache[$_.Name] = $_.Value } } catch { Write-Warning "Cache $cacheFile illisible, refait." } }
    $out = @{}
    foreach ($m in (Get-ModList).mods) {
        $k = "$($m.fileID)"
        if (-not $cache[$k]) {
            $jar = Find-Jar (Join-Path $Instance $m.folder) $m.fileName
            if (-not $jar) { continue }
            $cache[$k] = Read-JarFacts $jar $m.folder
        }
        $out["$($m.projectID)"] = $cache[$k]
    }
    New-Item -ItemType Directory -Force $MpDir | Out-Null
    Write-Utf8NoBom $cacheFile ([pscustomobject]$cache | ConvertTo-Json -Depth 4 -Compress)
    return $out
}

# 1.20.1 contre 1.20 : -1, 0 ou 1 (parties manquantes = 0, -pre1 / +build ignores)
function Compare-Version($A, $B) {
    $x = @(("$A" -replace '[-+].*') -split '\.'); $y = @(("$B" -replace '[-+].*') -split '\.')
    for ($i = 0; $i -lt [Math]::Max($x.Count, $y.Count); $i++) {
        $p = 0; $q = 0; [void][int]::TryParse("$($x[$i])", [ref]$p); [void][int]::TryParse("$($y[$i])", [ref]$q)
        if ($p -ne $q) { return [Math]::Sign($p - $q) }
    }
    return 0
}
function Test-SamePrefix($A, $B, $N) { (Compare-Version ((@("$A" -split '\.') + '0', '0')[0..($N - 1)] -join '.') ((@("$B" -split '\.') + '0', '0')[0..($N - 1)] -join '.')) -eq 0 }

# $Version dans la plage demandee par un mod ? Syntaxe inconnue = oui (on ne previent que si on est sur)
#   Fabric : "~1.20.1", "^1.20", ">=1.20 <1.21", "1.20.x", "*", "1.20||1.21"   Maven (Forge, NeoForge) : "[1.20,1.21)", "[1.20.1]", "[1.20,)"
function Test-VersionRange($Range, $Version, $Maven) {
    $Range = "$Range".Trim()
    if ($Maven) {
        $sets = [regex]::Matches($Range, '([\[(])\s*([^,\])]*?)\s*(,\s*([^\])]*?)\s*)?([\])])')
        if (-not $sets.Count) { return $true }  # "1.20.1" seul = version conseillee, pas exigee ; ou ${...} pas remplace
        foreach ($s in $sets) {
            $lo = $s.Groups[2].Value; $hi = if ($s.Groups[3].Success) { $s.Groups[4].Value } else { $lo }
            $c = if ($lo) { Compare-Version $Version $lo } else { 1 }
            $d = if ($hi) { Compare-Version $Version $hi } else { -1 }
            if (($c -gt 0 -or ($c -eq 0 -and $s.Groups[1].Value -eq '[')) -and ($d -lt 0 -or ($d -eq 0 -and $s.Groups[5].Value -eq ']'))) { return $true }
        }
        return $false
    }
    foreach ($alt in $Range -split '\|\|') {
        $all = $true
        foreach ($t in -split $alt) {
            if ($t -notmatch '^(>=|<=|>|<|=|~|\^)?v?(\d[\w.+-]*|[*xX])$') { return $true }
            $op = $Matches[1]; $v = $Matches[2]
            if ($v -in '*', 'x', 'X') { continue }
            $wild = $v -match '\.[xX*]'
            $v = $v -replace '\.[xX*].*$'  # 1.20.x -> 1.20
            $c = Compare-Version $Version $v
            $n = @($v -split '\.').Count
            $ok = switch ("$op") {
                '>=' { $c -ge 0 } '>' { $c -gt 0 } '<=' { $c -le 0 } '<' { $c -lt 0 }
                '~' { $c -ge 0 -and (Test-SamePrefix $Version $v ([Math]::Min(2, $n))) }
                '^' { $c -ge 0 -and (Test-SamePrefix $Version $v 1) }
                default { if ($wild) { Test-SamePrefix $Version $v $n } else { $c -eq 0 } }
            }
            if (-not $ok) { $all = $false }
        }
        if ($all) { return $true }
    }
    return $false
}

# Pourquoi un jar ne marchera pas avec le pack (Minecraft, loader) : '' = compatible, ou on ne sait pas
function Get-ModCompat($Facts, $List) {
    if (-not $Facts -or -not @($Facts.loaders).Count) { return '' }  # resourcepack, librairie sans metadonnees
    $kind, $lver, $null = "$($List.modLoader)" -split '-'  # fabric-0.20.1-1.20.1, neoforge-21.1.250, forge-47.2.0
    $ok = switch ($kind) { 'quilt' { 'quilt', 'fabric' } 'neoforge' { @('neoforge') + @(if ($List.minecraft -eq '1.20.1') { 'forge' }) } default { $kind } }
    $use = @($Facts.loaders | Where-Object { $ok -contains $_ })
    if (-not $use) { return "fait pour $(@($Facts.loaders) -join '/'), le pack est en $kind" }
    $loaderDep = @{ fabric = 'fabricloader'; forge = 'forge'; neoforge = 'neoforge' }[$kind]
    $why = foreach ($r in @($Facts.reqs | Where-Object { $use -contains $_.loader })) {
        if ($r.on -eq 'minecraft') { $v = $List.minecraft; $what = 'Minecraft' } elseif ($r.on -eq $loaderDep) { $v = $lver; $what = $r.on } else { continue }
        if (-not (Test-VersionRange $r.range $v ($r.loader -ne 'fabric'))) { "demande $what $($r.range) (pack : $v)" }
    }
    return (@($why) -join ', ')
}

# Fichier connu de Modrinth (par son sha1) : nom, page et lien de telechargement. $null s'il n'y est pas.
function Find-ModrinthFile($Sha1) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 'Tls12'
    $api = 'https://api.modrinth.com/v2'
    $wc = New-Object Net.WebClient
    $wc.Encoding = [Text.Encoding]::UTF8  # Invoke-RestMethod de PS 5.1 lirait les accents et emojis en Latin-1
    $wc.Headers['User-Agent'] = 'modpack-tools/1.0'
    try {
        try { $v = $wc.DownloadString("$api/version_file/$($Sha1)?algorithm=sha1") | ConvertFrom-Json }
        catch {
            if ("$($_.Exception.InnerException.Response.StatusCode)" -ne 'NotFound') { Write-Warning "Modrinth injoignable ($($_.Exception.InnerException.Message)) : mod garde comme local" }
            return $null
        }
        $p = try { $wc.DownloadString("$api/project/$($v.project_id)") | ConvertFrom-Json } catch { $null }
    } finally { $wc.Dispose() }
    $file = @($v.files | Where-Object { $_.hashes.sha1 -eq $Sha1 })[0]
    @{ name = $(if ($p) { $p.title } else { $v.name }); page = $(if ($p) { "https://modrinth.com/mod/$($p.slug)" } else { $null }); url = $file.url }
}

# Id des mods hors CurseForge : negatif (jamais celui d'un projet CurseForge) et le meme sur tous les PC
function Get-LocalId($Text) { 0 - [Convert]::ToInt32((Get-BytesHash ([Text.Encoding]::UTF8.GetBytes("$Text"))).Replace('-', '').Substring(0, 7), 16) }

# Jars poses a la main dans mods/ du profil et absents de $Mods, au format de mods.json.
# Infos de CurseForge si l'app le connait, sinon de Modrinth (avec lien de telechargement), sinon du jar seul (url = $null : ce PC seulement).
function Get-UnlistedMods($Instance, $Mods, [string[]]$FileNames) {
    $known = @{}; foreach ($m in $Mods) { $known["$($m.folder)|$($m.fileName)".ToLowerInvariant()] = $true }
    $cf = @{}; foreach ($o in Get-InstanceMods $Instance) { $cf["$($o.folder)|$($o.fileName)".ToLowerInvariant()] = $o }
    foreach ($folder in 'mods', 'shaderpacks', 'resourcepacks', 'datapacks') {
        $dir = Join-Path $Instance $folder
        if (-not [IO.Directory]::Exists($dir)) { continue }
        foreach ($jar in [IO.Directory]::GetFiles($dir)) {
        $file = [IO.Path]::GetFileName($jar) -replace '\.disabled$'
        $valid = if ($folder -eq 'mods') { $file -match '\.jar$' } else { $file -match '\.zip$' }
        if (-not $valid -or $known["$folder|$file".ToLowerInvariant()] -or ($FileNames -and $file -notin $FileNames)) { continue }
        $known["$folder|$file".ToLowerInvariant()] = $true
        if ($cf["$folder|$file".ToLowerInvariant()]) { $cf["$folder|$file".ToLowerInvariant()]; continue }
        $sha = Get-Sha1 $jar
        $fa = if ($folder -eq 'mods') { Read-JarFacts $jar 'mods' } else { @{ ids = @(); name = ''; loaders = @() } }
        $mr = Find-ModrinthFile $sha
        $id = @($fa.ids)[0]
        [ordered]@{
            name      = $(if ($mr.name) { $mr.name } elseif ($fa.name) { $fa.name } else { $file -replace '\.(jar|zip)$' })
            projectID = Get-LocalId $(if ($id) { $id } else { "$folder`:$file" })  # par modId : garde ses reglages (side, patch) quand on change de version
            fileID    = Get-LocalId $sha
            fileName  = $file
            folder    = $folder
            enabled   = -not $jar.EndsWith('.disabled')
            sha1      = $sha
            page      = $mr.page
            url       = $mr.url
        }
        }
    }
}

# A quel modId appartient un fichier de overrides/ : config/create-client.toml -> create, kubejs/assets/create/... -> create
function Get-OwnerId($Rel, $Ids) {
    $p = $Rel -split '/'
    $n = $null
    if ($p[0] -eq 'kubejs') { if ($p[1] -in 'assets', 'data' -and $p.Count -gt 3) { $n = $p[2] } }  # scripts KubeJS : a aucun mod
    elseif ($p[0] -in 'config', 'defaultconfigs') { $n = if ($p.Count -gt 2) { $p[1] } else { $p[1] -replace '\.[^.]*$' } }
    else { $n = $p[0] }  # fancymenu_data/...
    if (-not $n) { return $null }
    $n = $n.ToLower()
    if ($Ids.ContainsKey($n)) { return $n }
    $best = ''  # create-client, alexscaves_biome_generation : le plus long modId suivi de - _ ou .
    foreach ($id in $Ids.Keys) {
        if ($id.Length -gt $best.Length -and $n.Length -gt $id.Length -and $n.StartsWith($id) -and '-_.'.Contains($n[$id.Length])) { $best = $id }
    }
    if ($best) { return $best } else { return $null }
}

function Get-ConfigOwners($Mods, $Facts) {
    $owners = @{}
    foreach ($m in $Mods | Where-Object folder -eq 'mods') {
        $key = "$($m.projectID)"
        $names = @($Facts[$key].ids) + @($Facts[$key].bundled) + @((Get-Slug $m), ($m.name -replace '[^a-zA-Z0-9_]+', ''))
        foreach ($id in $names) { if ($id) { $owners[$id.ToLowerInvariant()] = $key } }
    }
    return $owners
}

function Get-ConfigFiles($Root) {
    $item = Get-Item -LiteralPath $Root -ErrorAction SilentlyContinue
    if (-not $item -or -not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return }
    foreach ($folder in 'config', 'defaultconfigs') {
        $dir = Get-Item -LiteralPath (Join-Path $Root $folder) -ErrorAction SilentlyContinue
        if (-not $dir -or -not $dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
        $pending = [Collections.Generic.Stack[string]]::new()
        $pending.Push($dir.FullName)
        while ($pending.Count) {
            foreach ($item in Get-ChildItem -LiteralPath ($pending.Pop())) {
                if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
                if ($item.PSIsContainer) { $pending.Push($item.FullName); continue }
                if ($item.Name -match '\.log$|\.bak($|\.)|\.tmp$|^resourceful-config-web\.json$' -or
                    $item.Extension -notin '.json', '.json5', '.toml', '.cfg', '.conf', '.properties', '.yml', '.yaml') { continue }
                $rel = $folder + '/' + $item.FullName.Substring($dir.FullName.Length + 1).Replace('\', '/')
                $parts = $rel.Split('/')
                $name = if ($parts.Count -gt 2) { $parts[1] } else { $item.BaseName -replace '[-_.](client|common|server)$' }
                [pscustomobject]@{ rel = $rel; path = $item.FullName; name = $name }
            }
        }
    }
}

# Nos modifs de overrides/, avec owner = projectID du mod concerne (ou $null)
function Get-PackModifs($Facts) {
    $ids = @{}
    foreach ($k in $Facts.Keys) { foreach ($i in @($Facts[$k].ids)) { if ($i) { $ids[$i.ToLower()] = $k } } }
    foreach ($x in Get-ModifiedOverrides) {
        $o = Get-OwnerId $x.rel $ids
        if ($o) { $x.owner = $ids[$o] }
        $x
    }
}
