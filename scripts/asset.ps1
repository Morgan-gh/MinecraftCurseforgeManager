# Modeles 3D, textures, sons, recettes d'un mod -> overrides/kubejs/ pour les modifier sans toucher au jar
#   mp asset -Mod create                          -> ce que contient le mod (par dossier)
#   mp asset -Mod create -Find wrench             -> les fichiers dont le chemin contient "wrench"
#   mp asset -Mod create -Find wrench -Extract    -> les copie (avec les textures de leurs modeles) dans overrides/kubejs/
# KubeJS charge kubejs/assets comme un resource pack et kubejs/data comme un datapack, toujours actifs : un fichier
# copie la puis modifie remplace celui du mod. Recharger en jeu : F3+T (assets) ou /reload (data).
param([Parameter(Mandatory)][string]$Mod, [string]$Find, [switch]$Extract)
. "$PSScriptRoot\common.ps1"

$m = Find-ModEntry $Mod
$root = Join-Path $RepoRoot 'overrides/kubejs'
$zip = [IO.Compression.ZipFile]::OpenRead((Get-AddonFile $m))
try {
    $res = @{}
    foreach ($e in $zip.Entries) { if ($e.FullName -match '^(assets|data)/.+[^/]$') { $res[$e.FullName] = $e } }
    if (-not $Find) {
        $res.Keys | Group-Object { ($_ -split '/')[0..2] -join '/' } | Sort-Object Name | Format-Table Count, Name -AutoSize | Out-Host
        Write-Host 'Cherche un fichier avec -Find <bout de nom>, par exemple : mp asset -Mod create -Find wrench'
        return
    }
    $hits = @($res.Keys | Where-Object { $_ -like "*$Find*" } | Sort-Object)
    if (-not $Extract) {
        $hits | Out-Host
        Write-Host "$($hits.Count) fichier(s). Ajoute -Extract pour les copier dans overrides/kubejs/"
        return
    }
    # Les textures citees par les modeles (sinon Blockbench ouvre le modele sans texture)
    $todo = [Collections.Generic.List[string]]$hits
    foreach ($h in $hits | Where-Object { $_ -match '^assets/[^/]+/models/.+\.json$' }) {
        $r = New-Object IO.StreamReader($res[$h].Open())
        try { $model = $r.ReadToEnd() | ConvertFrom-Json } finally { $r.Dispose() }
        if (-not $model.textures) { continue }
        foreach ($t in $model.textures.PSObject.Properties.Value | Where-Object { $_ -is [string] -and -not $_.StartsWith('#') }) {
            $ns, $path = if ($t.Contains(':')) { $t -split ':', 2 } else { 'minecraft', $t }
            # shortcut: seules les textures du meme jar sont copiees (pas celles de Minecraft ou d'un autre mod)
            foreach ($p in "assets/$ns/textures/$path.png", "assets/$ns/textures/$path.png.mcmeta") { if ($res[$p] -and -not $todo.Contains($p)) { $todo.Add($p) } }
        }
    }
    $new = 0
    foreach ($p in $todo) {
        $out = Join-Path $root $p
        if (Test-Path -LiteralPath $out) { Write-Host "  deja la (garde) : $p"; continue }
        New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($res[$p], $out)
        Write-Host "  copie : $p"
        $new++
    }
    Write-Host "$new fichier(s) copie(s) dans overrides/kubejs/. Modifie-les (Blockbench pour les modeles .json / .geo.json),"
    Write-Host 'supprime ceux que tu ne changes pas, puis : mp sync et F3+T dans le jeu.'
} finally { $zip.Dispose() }
