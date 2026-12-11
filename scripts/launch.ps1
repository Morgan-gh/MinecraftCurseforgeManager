# Lance Minecraft sur le profil du pack, ou seulement sur quelques mods et leurs dependances : mp launch -Mod create,jei
#   Comme CurseForge : ajoute le profil au launcher officiel, puis l'ouvre. Il reste a cliquer sur Jouer.
#   -Mod : dans un dossier a part (.mp/lancement-test), avec les configs du profil ; le profil CurseForge n'est pas touche.
param([string]$Instance, [string[]]$Mod)
. "$PSScriptRoot\common.ps1"
$Instance = Resolve-Instance $Instance
$inst = Read-Json (Join-Path $Instance 'minecraftinstance.json')
$install = [IO.Path]::GetFullPath($CfInstall)

# CurseForge note fabric-0.20.1-1.20.1 ce que le launcher range sous versions/fabric-loader-0.20.1-1.20.1
$loader = $inst.baseModLoader.name
$version = @($loader, ($loader -replace '^fabric-', 'fabric-loader-')) | Where-Object { [IO.Directory]::Exists("$install\versions\$_") } | Select-Object -First 1
if (-not $version) { throw "Version $loader absente de $install\versions : lance ce profil une fois depuis CurseForge, puis relance." }

$gameDir = $Instance.TrimEnd('\')
$name = $inst.name
$Mod = @($Mod -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($Mod) {
    # Les mods choisis + ce dont ils ont besoin (ids lus dans les jars), pris parmi les mods actifs du pack
    $facts = Get-ModFacts $Instance
    $provider = @{}
    foreach ($m in (Get-ModList).mods) {
        if (-not $m.enabled -or $m.folder -ne 'mods') { continue }
        $i = $facts["$($m.projectID)"]
        foreach ($id in @($i.ids) + @($i.bundled)) { if ($id -and -not $provider[$id]) { $provider[$id] = $m } }
    }
    $keep = [ordered]@{}; $missing = @()
    $todo = New-Object Collections.Queue
    foreach ($q in $Mod) { $todo.Enqueue((Find-ModEntry $q)) }
    while ($todo.Count) {
        $m = $todo.Dequeue()
        if ($keep.Contains("$($m.projectID)")) { continue }
        $keep["$($m.projectID)"] = $m
        foreach ($id in @($facts["$($m.projectID)"].clientNeeds)) {
            if (-not $id -or $PlatformIds -contains $id) { continue }
            if ($provider[$id]) { $todo.Enqueue($provider[$id]) } else { $missing += "$($m.name) a besoin de '$id'" }
        }
    }
    foreach ($x in $missing | Select-Object -Unique) { Write-Warning "$x, absent du pack : le jeu risque de refuser de demarrer" }

    $gameDir = Join-Path $MpDir 'lancement-test'
    $name = "$($inst.name) (test mp)"
    $md = Join-Path $gameDir 'mods'
    if ([IO.Directory]::Exists($md)) { Remove-Item -Recurse -Force -LiteralPath $md }
    New-Item -ItemType Directory -Force $md | Out-Null
    foreach ($m in $keep.Values) {
        $jar = Find-Jar (Join-Path $Instance $m.folder) $m.fileName
        if (-not $jar) { throw "$($m.fileName) absent du profil : lance mp sync -NoGit." }
        Copy-Item -LiteralPath $jar -Destination (Join-Path $md $m.fileName)
    }
    # Configs du profil a chaque lancement ; mondes, options et serveurs du dossier de test gardes d'une fois sur l'autre
    foreach ($d in $OverrideDirs) {
        $src = Join-Path $Instance $d
        if ([IO.Directory]::Exists($src)) { robocopy $src (Join-Path $gameDir $d) /MIR /NJH /NJS /NFL /NDL /NP | Out-Null }
    }
    foreach ($f in 'options.txt', 'servers.dat') {
        $src = Join-Path $Instance $f; $dst = Join-Path $gameDir $f
        if ([IO.File]::Exists($src) -and -not [IO.File]::Exists($dst)) { Copy-Item -LiteralPath $src $dst }
    }
    $gameDir = [IO.Path]::GetFullPath($gameDir)
    Write-Host "Mods lances ($($keep.Count)) :"; $keep.Values | ForEach-Object { Write-Host "  $($_.name)" }
}

# Le launcher ne relit pas ses profils une fois ouvert
$launcher = "$install\minecraft.exe"
if (Get-Process minecraft -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $launcher }) {
    throw 'Le launcher Minecraft est deja ouvert : ferme-le, puis relance.'
}

# Meme entree que celle que CurseForge ecrit (cle = nom du profil)
$lp = "$install\launcher_profiles.json"
if (-not [IO.File]::Exists("$lp.bak-mp")) { Copy-Item -LiteralPath $lp "$lp.bak-mp" }
$profiles = Read-Json $lp
$mem = if ($inst.allocatedMemory) { $inst.allocatedMemory } else { 4096 }
$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$profiles.profiles | Add-Member -Force -NotePropertyName $name -NotePropertyValue ([pscustomobject][ordered]@{
    created       = $now
    gameDir       = "$gameDir\"
    javaArgs      = "-Xmx${mem}m -Xms256m -Dminecraft.applet.TargetDirectory=`"$gameDir`" -Dfml.ignorePatchDiscrepancies=true -Dfml.ignoreInvalidMinecraftCertificates=true -DlibraryDirectory=`"$install\libraries`""
    lastUsed      = $now
    lastVersionId = $version
    name          = $name
    type          = 'custom'
})
Write-Utf8NoBom $lp ($profiles | ConvertTo-Json -Depth 10)

Start-Process -FilePath $launcher -ArgumentList '--workDir', "`"$install`""
Write-Host "Launcher ouvert sur '$name' ($version) : clique sur Jouer."
exit 0
