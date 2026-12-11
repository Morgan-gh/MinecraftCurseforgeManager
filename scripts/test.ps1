# Verifie le repo, l'instance, et les logs de la derniere partie. Code de sortie 1 si un probleme est trouve.
#   mp test            -> tout (a lancer apres avoir joue/quitte le jeu)
#   mp test -RepoOnly  -> seulement le repo
param([string]$Instance, [switch]$RepoOnly)
. "$PSScriptRoot\common.ps1"
$script:problems = 0
function Fail($msg) { $script:problems++; Write-Host "ECHEC  $msg" -ForegroundColor Red }
function Ok($msg) { Write-Host "ok     $msg" -ForegroundColor Green }

# ---------- repo ----------
$list = Get-ModList
$mods = @($list.mods)
$byId = @{}
foreach ($m in $mods) {
    foreach ($k in 'name', 'projectID', 'fileID', 'fileName', 'folder') { if (-not $m.$k) { Fail "mods.json : '$k' manquant pour $($m.name) $($m.projectID)" } }
    if ($AddonFolders -notcontains $m.folder) { Fail "mods.json : dossier '$($m.folder)' inconnu pour $($m.name)" }
    if ($byId.ContainsKey("$($m.projectID)")) { Fail "mods.json : $($m.name) ($($m.projectID)) est en double" }
    $byId["$($m.projectID)"] = $m
}
Ok "mods.json : $($mods.Count) addons"

$manifestLoaders = @(
    (Get-CurseForgeManifestLoader 'fabric-0.20.1-1.20.1' '1.20.1'),
    (Get-CurseForgeManifestLoader 'fabric-0.20.1' '1.20.1'),
    (Get-CurseForgeManifestLoader 'quilt-0.26.3-1.20.1' '1.20.1'),
    (Get-CurseForgeManifestLoader 'neoforge-21.1.267' '1.21.1'),
    (Get-CurseForgeManifestLoader 'forge-47.4.0' '1.20.1')
) -join ','
if ($manifestLoaders -ne 'fabric-0.20.1,fabric-0.20.1,quilt-0.26.3,neoforge-21.1.267,forge-47.4.0') {
    Fail "Identifiants de modloaders pour les ZIP CurseForge : $manifestLoaders"
} else { Ok 'identifiants de modloaders pour les ZIP CurseForge' }

$patches = @(Get-Patches)
foreach ($p in $patches) {
    $m = $byId["$($p.meta.projectID)"]
    if (-not $m) { Fail "$($p.name) : le mod n'est plus dans mods.json" }
    elseif ($m.fileID -ne $p.meta.fileID) { Fail "$($p.name) : patch fait pour $($p.meta.fileName), mais mods.json utilise $($m.fileName). Refais le patch sur la nouvelle version." }
}
Ok "$($patches.Count) patch(s) coherents avec mods.json"

$sorted = (Sort-ByName @([pscustomobject]@{ name = 'b' }, [pscustomobject]@{ name = 'A' }, [pscustomobject]@{ name = 'Jade x' }, [pscustomobject]@{ name = 'Jade' })).name -join ','
if ($sorted -ne 'A,b,Jade,Jade x') { Fail "tri des mods incorrect sur cette machine : $sorted" } else { Ok 'tri des mods identique partout' }

$jf = @{ side = 'client'; why = 'mixins'; sure = $false; content = $false; art = $true }
$jc = $jf.Clone(); $jc.content = $true
$sides = @(
    (Get-ModSide $jf @('Client'))[0], (Get-ModSide $jf @('Server'))[0], (Get-ModSide $jf @('Client', 'Server'))[0], (Get-ModSide $jf @())[0],
    (Get-ModSide $jc @('Client'))[0], (Get-ModSide (@{ side = 'server'; why = 'x'; sure = $true }) @('Client'))[0]
) -join ','
if ($sides -ne 'client,both,both,client,both,server') { Fail "detection client/serveur : $sides" } else { Ok 'detection client/serveur' }

$vr = @(
    (Test-VersionRange '~1.20.1' '1.20.1' $false), (Test-VersionRange '>=1.20 <1.21' '1.20.1' $false), (Test-VersionRange '1.20.x' '1.20.1' $false),
    (Test-VersionRange '1.21||1.20.1' '1.20.1' $false), (Test-VersionRange '[1.20,1.21)' '1.20.1' $true), (Test-VersionRange '1.21' '1.20.1' $true),
    (-not (Test-VersionRange '1.21' '1.20.1' $false)), (-not (Test-VersionRange '>=0.21' '0.20.1' $false)), (-not (Test-VersionRange '[1.21,)' '1.20.1' $true)),
    (-not (Test-VersionRange '(,1.20.1)' '1.20.1' $true)), ((Get-ModCompat @{ loaders = @('neoforge') } ([pscustomobject]@{ minecraft = '1.20.1'; modLoader = 'fabric-0.20.1-1.20.1' })) -ne '')
)
if ($vr -contains $false) { Fail "lecture des versions demandees par les mods : $($vr -join ',')" } else { Ok 'lecture des versions demandees par les mods' }

$jars = @()
if (Test-Path (Join-Path $RepoRoot '.git')) { $jars = @(git -C $RepoRoot ls-files '*.jar' '*.jar.disabled') }
if ($jars) { Fail "jars dans git (interdit) : $($jars -join ', ')" } else { Ok 'aucun jar dans git' }
if ($RepoOnly) { if ($problems) { exit 1 }; exit 0 }

# ---------- instance ----------
$Instance = Resolve-Instance $Instance
if (-not (Test-Path -LiteralPath $Instance)) { Fail "instance introuvable : $Instance"; exit 1 }
$missing = 0; $unexpected = 0
$patchedIds = @{}; foreach ($p in $patches) { $patchedIds["$($p.meta.projectID)"] = $true }
foreach ($m in $mods) {
    $f = Find-Jar (Join-Path $Instance $m.folder) $m.fileName
    if (-not $f) { $missing++; Fail "manquant dans l'instance : $($m.fileName)"; continue }
    if ($f.EndsWith('.disabled') -eq [bool]$m.enabled) { Fail "$($m.fileName) devrait etre $(if ($m.enabled) {'actif'} else {'desactive'})" }
    if (-not $patchedIds["$($m.projectID)"] -and $m.sha1 -and (Get-Sha1 $f) -ne $m.sha1) { $unexpected++; Write-Warning "$($m.fileName) modifie sans patch dans le repo (lance export.ps1 si c'est voulu)" }
}
if (-not $missing) { Ok 'tous les mods de mods.json sont dans l''instance' }
if (-not $unexpected) { Ok 'aucun jar modifie en dehors des patchs' }

# Chaque mod actif doit trouver ses mods requis parmi les mods actifs, sinon le jeu refuse de demarrer
$provided = @{}; foreach ($id in $PlatformIds) { $provided[$id] = 1 }
$needs = @()
$active = @($mods | Where-Object { $_.enabled -and $_.folder -eq 'mods' })
$facts = Get-ModFacts $Instance  # ids, librairies embarquees et dependances de chaque jar, en cache dans .mp/
foreach ($m in $active) {
    $info = $facts["$($m.projectID)"]
    if (-not $info) { continue }
    foreach ($id in @($info.ids) + @($info.bundled)) { if ($id) { $provided[$id] = 1 } }
    $needs += @($info.clientNeeds | Where-Object { $_ } | ForEach-Object { [pscustomobject]@{ mod = $m.name; id = $_ } })
}
$broken = @($needs | Where-Object { -not $provided[$_.id] })
foreach ($b in $broken) { Fail "$($b.mod) a besoin du mod '$($b.id)', absent ou desactive dans mods.json" }
if (-not $broken) { Ok "dependances des $($active.Count) mods actifs presentes" }
$bad = @(foreach ($m in $active) { $c = Get-ModCompat $facts["$($m.projectID)"] $list; if ($c) { Write-Warning "$($m.name) probablement incompatible : $c"; $m } })
if (-not $bad) { Ok 'versions de Minecraft et du loader compatibles' }

$ids = @()
foreach ($p in $patches) {
    $jar = Find-Jar (Join-Path $Instance 'mods') $p.meta.fileName
    if (-not $jar) { continue }
    $state = Get-PatchState $p $jar
    if ($state -eq 'patched') { Ok "$($p.name) applique" } else { Fail "$($p.name) non applique ($state) : lance sync.ps1" }
    $ids += (Get-ModInfo $jar).ids
}

# ---------- logs de la derniere partie ----------
$log = Join-Path $Instance 'logs/latest.log'
if (-not (Test-Path -LiteralPath $log)) { Write-Warning 'pas de logs/latest.log : lance le jeu une fois puis relance ce test' }
else {
    $logItem = Get-Item -LiteralPath $log
    Write-Host "Analyse de latest.log ($($logItem.LastWriteTime))"
    $errors = @(Select-String -LiteralPath $log -Pattern '/(ERROR|FATAL)\]')
    $mixin = @(Select-String -LiteralPath $log -Pattern 'Mixin apply .*failed|MixinApplyError|InvalidMixinException')
    Write-Host "  $($errors.Count) ligne(s) ERROR/FATAL au total (beaucoup de mods en ont, c'est normal)"
    foreach ($l in $mixin) { Fail "mixin : $($l.Line.Trim())" }
    foreach ($id in $ids | Select-Object -Unique) {
        $mine = @($errors | Where-Object { $_.Line -match "\b$([regex]::Escape($id))\b" })
        if ($mine) { Fail "$($mine.Count) erreur(s) qui citent '$id' (mod patche), ex : $($mine[0].Line.Trim())" } else { Ok "aucune erreur qui cite '$id'" }
    }
    # shortcut: "crash de la derniere partie" = crash-report ecrit moins de 2 min avant la fin du log
    $crash = Get-ChildItem -LiteralPath (Join-Path $Instance 'crash-reports') -Filter *.txt -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 1
    if ($crash -and $crash.LastWriteTime -gt $logItem.LastWriteTime.AddMinutes(-2)) {
        $desc = (Select-String -LiteralPath $crash.FullName -Pattern '^Description:' | Select-Object -First 1).Line
        Fail "le jeu a crashe : $($crash.Name) $desc"
    } else { Ok 'pas de crash a la derniere partie' }
}

Save-Sha1Cache
if ($problems) { Write-Host "`n$problems probleme(s)" -ForegroundColor Red; exit 1 }
Write-Host "`nTout est bon." -ForegroundColor Green
