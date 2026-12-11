# Compile ce qui a change dans dev/<mod>/src, ecrit le patch dans mod-patches/<mod>/ et l'applique a l'instance
# Exemple : mp dev-build -Mod create
param([Parameter(Mandatory)][string]$Mod, [string]$Instance, [switch]$NoApply)
. "$PSScriptRoot\common.ps1"
$Instance = Resolve-Instance $Instance

$m = Find-ModEntry $Mod
$name = Get-PatchName $m
$dev = Join-Path $RepoRoot "dev/$name"
$orig = Join-Path $dev 'original'
$src = Join-Path $dev 'src'
if (-not (Test-Path -LiteralPath $src)) { throw "Lance d'abord mp dev-setup -Mod $Mod" }

function Get-TreeHashes($Root) {
    $map = @{}
    foreach ($f in Get-ChildItem -LiteralPath $Root -Recurse -File) { $map[(Get-RelPath $Root $f.FullName)] = (Get-FileHash -Algorithm SHA1 -LiteralPath $f.FullName).Hash }
    return $map
}
$before = Get-TreeHashes $orig
$after = Get-TreeHashes $src
$changed = @($after.Keys | Where-Object { $before[$_] -ne $after[$_] } | Sort-Object)
$deleted = @($before.Keys | Where-Object { -not $after.ContainsKey($_) } | Sort-Object)
$java = @($changed | Where-Object { $_.EndsWith('.java') })
if (-not $changed -and -not $deleted) { throw 'Aucune modification dans src/' }

# 1. Compilation d'abord : en cas d'erreur, le patch du repo reste intact
$out = Join-Path ([IO.Path]::GetTempPath()) "modpack-build-$name"
if (Test-Path -LiteralPath $out) { Remove-Item -Recurse -Force -LiteralPath $out }
$classes = Join-Path $out 'classes'
New-Item -ItemType Directory -Force $classes | Out-Null
if ($java) {
    $cpLine = (Get-DevClasspath $m $Instance) -join ';'
    $argLines = @('-encoding', 'UTF-8', '--release', '21', '-nowarn', '-proc:none', '-d', "`"$($classes.Replace('\', '/'))`"", '-cp', "`"$cpLine`"")
    $argLines += $java | ForEach-Object { "`"$((Join-Path $src $_).Replace('\', '/'))`"" }
    $argFile = Join-Path $out 'javac.args'
    Write-Utf8NoBom $argFile ($argLines -join "`n")
    Write-Host "Compilation de $($java.Count) fichier(s) Java..."
    & (Get-JavaTool 'javac') "@$argFile"
    if ($LASTEXITCODE) { Write-Host 'Erreur de compilation (voir ci-dessus). Rien n''a ete modifie.' -ForegroundColor Red; exit 1 }
}

# 2. Ecriture du patch : sources .java -> src/, ressources + .class compilees -> files/
$patchDir = Join-Path $PatchRoot $name
foreach ($sub in 'files', 'src') { $d = Join-Path $patchDir $sub; if (Test-Path -LiteralPath $d) { Remove-Item -Recurse -Force -LiteralPath $d } }
$filesDir = Join-Path $patchDir 'files'
New-Item -ItemType Directory -Force $filesDir | Out-Null
foreach ($rel in $changed) {
    $to = if ($rel.EndsWith('.java')) { Join-Path $patchDir "src/$rel" } else { Join-Path $filesDir $rel }
    New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
    Copy-Item -LiteralPath (Join-Path $src $rel) -Destination $to
}
robocopy $classes $filesDir /E /NJH /NJS /NFL /NDL /NP | Out-Null
Write-Utf8NoBom (Join-Path $patchDir 'removed.txt') (($deleted | Where-Object { -not $_.EndsWith('.java') }) -join "`n")
Write-Utf8NoBom (Join-Path $patchDir 'patch.json') ([ordered]@{
        name = $m.name; projectID = $m.projectID; fileID = $m.fileID; fileName = $m.fileName; originalSha1 = $m.sha1
    } | ConvertTo-Json)
Write-Host "Patch ecrit : mod-patches/$name ($($java.Count) source(s) Java, $($changed.Count - $java.Count) ressource(s))"
Write-ModsDoc

if (-not $NoApply) {
    $p = Get-Patches | Where-Object name -eq $name
    if (-not (Sync-Patch $p $Instance)) { exit 1 }
    Write-Host 'Lance le jeu depuis CurseForge, puis mp test'
}
