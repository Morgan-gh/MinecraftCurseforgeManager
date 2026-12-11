# Prepare un espace de dev pour un mod : dev/<id>-<slug>/original (decompile, lecture seule), src (a modifier) et la config VS Code
# Exemple : mp dev-setup -Mod create   (relance sans -Force : met seulement a jour la config VS Code)
param([Parameter(Mandatory)][string]$Mod, [string]$Instance, [switch]$Force)
. "$PSScriptRoot\common.ps1"
$Instance = Resolve-Instance $Instance
$VineflowerVersion = '1.11.1'

$m = Find-ModEntry $Mod
$name = Get-PatchName $m
$dev = Join-Path $RepoRoot "dev/$name"
$orig = Join-Path $dev 'original'
$src = Join-Path $dev 'src'
if ((Test-Path -LiteralPath $src) -and -not $Force) {
    Write-Host "$src existe deja : je mets seulement a jour la config VS Code (-Force pour tout redecompiler, tes modifs dans src/ seraient perdues)"
} else {
    if (Test-Path -LiteralPath $dev) { Remove-Item -Recurse -Force -LiteralPath $dev }

    $tools = Join-Path $RepoRoot 'tools'
    $vf = Join-Path $tools "vineflower-$VineflowerVersion.jar"
    if (-not (Test-Path -LiteralPath $vf)) {
        New-Item -ItemType Directory -Force $tools | Out-Null
        Write-Host "Telechargement du decompilateur Vineflower $VineflowerVersion (Maven Central)"
        Invoke-WebRequest -UseBasicParsing -OutFile $vf -Uri "https://repo1.maven.org/maven2/org/vineflower/vineflower/$VineflowerVersion/vineflower-$VineflowerVersion.jar"
    }

    $jar = Get-AddonFile $m
    Write-Host "Decompilation de $($m.fileName)..."
    New-Item -ItemType Directory -Force $orig | Out-Null
    & (Get-JavaTool 'java') -jar $vf --silent $jar $orig
    if ($LASTEXITCODE) { throw 'Vineflower a echoue' }
    # Selon la version, Vineflower ecrit un dossier ou une archive : on ramene tout a un dossier
    foreach ($a in Get-ChildItem -LiteralPath $orig -File | Where-Object { $_.Extension -in '.jar', '.zip', '' }) {
        [IO.Compression.ZipFile]::ExtractToDirectory($a.FullName, $orig)
        Remove-Item -LiteralPath $a.FullName
    }
    # Vineflower ne recopie pas toujours les ressources : on complete depuis le jar
    $zip = [IO.Compression.ZipFile]::OpenRead($jar)
    try {
        foreach ($e in $zip.Entries | Where-Object { -not $_.FullName.EndsWith('/') -and -not $_.FullName.EndsWith('.class') }) {
            $out = Join-Path $orig $e.FullName
            if (Test-Path -LiteralPath $out) { continue }
            New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
            [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $out)
        }
    } finally { $zip.Dispose() }

    robocopy $orig $src /E /NJH /NJS /NFL /NDL /NP | Out-Null
    # On repart des modifs deja dans le repo : sources (src/) et ressources (files/, hors .class)
    $patchDir = Join-Path $PatchRoot $name
    foreach ($sub in 'src', 'files') {
        $from = Join-Path $patchDir $sub
        if (Test-Path -LiteralPath $from) { robocopy $from $src /E /XF *.class /NJH /NJS /NFL /NDL /NP | Out-Null }
    }
}

# VS Code (extension "Extension Pack for Java") : autocompletion et navigation dans Minecraft, NeoForge et les autres mods
Write-Host 'Configuration VS Code (classpath)...'
New-Item -ItemType Directory -Force (Join-Path $dev '.vscode') | Out-Null
Write-Utf8NoBom (Join-Path $dev '.vscode/settings.json') ([ordered]@{
        'java.project.sourcePaths'         = @('src')
        'java.project.referencedLibraries' = @(Get-DevClasspath $m $Instance)
    } | ConvertTo-Json)
Write-Host "Pret. Ouvre le dossier $dev dans VS Code et modifie les fichiers de src/"
Write-Host "Puis : mp dev-build -Mod $name"
