# Icones disponibles dans le cache, via CurseForge ou dans le jar du mod.
$iconDir = [IO.Directory]::CreateDirectory((Join-Path $MpDir 'icons')).FullName
$thumb = @{}
foreach ($a in (Read-Json (Join-Path $Instance 'minecraftinstance.json')).installedAddons) {
    if ($a.thumbnailUrl) { $thumb["$($a.addonID)"] = $a.thumbnailUrl }
}
$iconExtension = '\.(png|jpe?g|gif|webp|ico)$'

function Get-ProfileModIcon($m) {
    $k = "$($m.projectID)"
    if ($k -notmatch '^-?\d+$') { return }
    $have = Get-ChildItem -LiteralPath $iconDir -Filter "$k.*" -File |
        Where-Object { $_.Length -gt 0 -and $_.Extension -match $iconExtension } | Select-Object -First 1
    if ($have) { return $have.FullName }
    [uri]$uri = $null
    if ($thumb[$k] -and [uri]::TryCreate([string]$thumb[$k], [UriKind]::Absolute, [ref]$uri) -and $uri.Scheme -eq 'https') {
        $ext = [IO.Path]::GetExtension($uri.AbsolutePath)
        if ($ext -notmatch $iconExtension) { $ext = '.png' }
        $out = Join-Path $iconDir "$k$ext"
        $tmp = Join-Path $iconDir "$k.$([guid]::NewGuid()).tmp"
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $uri -TimeoutSec 5 -OutFile $tmp
            Move-Item -LiteralPath $tmp -Destination $out -Force
            return $out
        } catch { } finally { [IO.File]::Delete($tmp) }
    }
    $jar = Find-Jar (Join-Path $Instance $m.folder) $m.fileName
    if (-not $jar -or $jar -notmatch '\.jar(\.disabled)?$') { return }
    try {
        $zip = [IO.Compression.ZipFile]::OpenRead($jar)
        try {
            $fab = Read-FabricJson $zip
            $path = if ($fab.icon -is [string]) { $fab.icon } elseif ($fab.icon) {
                @($fab.icon.PSObject.Properties | Sort-Object { [int]$_.Name })[-1].Value
            }
            if (-not $path -and (Read-ModsToml $zip) -match 'logoFile\s*=\s*"([^"]+)"') { $path = $Matches[1] }
            $entry = if ($path) { $zip.GetEntry($path.TrimStart('/')) }
            if (-not $entry -or $entry.Name -notmatch $iconExtension) {
                $entry = $zip.Entries | Where-Object {
                    $_.FullName -match '(?:^|/)(?:icon|logo|pack)\.(?:png|jpe?g|gif|webp|ico)$'
                } | Select-Object -First 1
            }
            if ($entry -and $entry.Length -gt 0 -and $entry.Length -le 4MB) {
                $out = Join-Path $iconDir ($k + [IO.Path]::GetExtension($entry.Name).ToLowerInvariant())
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $out, $true)
                return $out
            }
        } finally { $zip.Dispose() }
    } catch { } # Un jar ou une icone illisible ne bloque pas la liste.
}
