# Ajoute les JAR selectionnes depuis Google Drive au profil actif, sans remplacer de mod.
param([Parameter(Mandatory)][string]$Source, [string]$Instance, [switch]$Local)
. "$PSScriptRoot\common.ps1"
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }

$Instance = Resolve-Instance $Instance
$profile = Read-Json (Join-Path $Instance 'minecraftinstance.json')
$pack = Get-ModList
if ($profile.gameVersion -ne $pack.minecraft -or $profile.baseModLoader.name -ne $pack.modLoader) {
    throw 'La version de Minecraft ou du modloader du profil selectionne ne correspond pas au modpack du depot.'
}
$mods = Join-Path $Instance 'mods'
$installed = @{}
$known = @{}; foreach ($m in $pack.mods) { if ($m.folder -eq 'mods') { $known[$m.fileName] = $m } }
$item = Get-Item -LiteralPath $mods -Force -ErrorAction SilentlyContinue
if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Le dossier mods/ du profil est un lien : $mods" }
if ($item) {
    foreach ($file in Get-ChildItem -LiteralPath $mods -File | Where-Object Name -Match '\.jar(\.disabled)?$') {
        try {
            foreach ($id in (Get-ModInfo $file.FullName).ids) { $installed[$id] = $file.Name }
        } catch { Write-Warning "Impossible de lire les identifiants de $($file.Name)." }
    }
}

$added = [Collections.Generic.List[string]]::new()
foreach ($file in Get-ChildItem -LiteralPath $Source -File | Where-Object { $_.Extension -in '.jar', '.zip' } | Sort-Object Name) {
    if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
    $folder = if ($file.Extension -ieq '.jar') { 'mods' } else { 'shaderpacks' }
    $targetDir = Join-Path $Instance $folder
    if (Find-Jar $targetDir $file.Name) { Write-Host "Deja present : $($file.Name)"; continue }
    try { $facts = if ($folder -eq 'mods') { Read-JarFacts $file.FullName 'mods' } else { @{ loaders = @(); ids = @(); name = $file.BaseName } } }
    catch { Write-Warning "$($file.Name) ignore : JAR illisible."; continue }
    if ($folder -eq 'mods' -and -not @($facts.loaders).Count) { Write-Warning "$($file.Name) ignore : aucun mod Minecraft reconnu."; continue }
    $conflict = @($facts.ids | Where-Object { $installed.ContainsKey($_) } | Select-Object -First 1)
    if ($conflict.Count) {
        Write-Warning "$($file.Name) ignore : le profil contient deja $($installed[$conflict[0]])."
        continue
    }
    $why = if ($folder -eq 'mods') { Get-ModCompat $facts $pack } else { '' }
    if ($why) { Write-Warning "$($file.Name) ignore : $why."; continue }

    [void][IO.Directory]::CreateDirectory($targetDir)
    $name = $file.Name
    if ($folder -eq 'mods' -and $known[$name] -and -not $known[$name].enabled) { $name += '.disabled' }
    $part = Join-Path $targetDir (".mp-drive-" + [guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy($file.FullName, $part)
        if (Find-Jar $targetDir $file.Name) { continue }
        [IO.File]::Move($part, (Join-Path $targetDir $name))
    } finally { [IO.File]::Delete($part) }
    foreach ($id in $facts.ids) { $installed[$id] = $name }
    Write-Host "+ $name"
    $added.Add($file.Name)
}
Write-Host "$($added.Count) fichier(s) ajoute(s)."
if ($added.Count) { & "$PSScriptRoot\add.ps1" -Instance $Instance -FileNames $added.ToArray() -FromDrive:(-not $Local) }
exit 0
