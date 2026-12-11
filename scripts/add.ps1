# Ajoute a mods.json les jars poses a la main dans mods/ du profil (CurseForge, sinon Modrinth, sinon local) et dit s'ils sont compatibles
param([string]$Instance, [string[]]$FileNames, [switch]$FromDrive)
. "$PSScriptRoot\common.ps1"
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }  # lu par l'extension VS Code : noms avec accents / emojis
$Instance = Resolve-Instance $Instance
$list = Get-ModList
$new = @(Get-UnlistedMods $Instance @($list.mods) $FileNames)
foreach ($n in $new | Where-Object { $_.projectID -lt 0 }) {
    if ($FromDrive) { $n['driveImported'] = $true }
    else { $n['drivePending'] = $true }
}
Save-Sha1Cache
if (-not $new) { Write-Host 'Aucun nouveau mod dans mods/.'; exit 0 }

# Nouvelle version d'un mod de la liste dont l'ancien jar n'est plus la : on remplace son entree (en gardant son cote)
$old = @{}; foreach ($m in $list.mods) { if (-not (Find-Jar (Join-Path $Instance $m.folder) $m.fileName)) { $old["$($m.projectID)"] = $m } }
$upd = @($new | Where-Object { $old["$($_.projectID)"] })
if ($upd) {
    $list.mods = @(foreach ($m in $list.mods) {
            $u = @($upd | Where-Object { $_.projectID -eq $m.projectID })[0]
            if (-not $u) { $m; continue }
            if ($m.side) { $u.side = $m.side }
            Write-Host "+ $($u.name) : $($m.fileName) -> $($u.fileName)"
            $u
        }) + @($new | Where-Object { $upd -notcontains $_ })
    Write-Utf8NoBom $ModsJson ($list | ConvertTo-Json -Depth 5)  # comme mp export : les lignes // disparaissent
} else {
    # Insere avant le ] final plutot que reecrire le fichier : les lignes // (mods retires) restent.
    $text = [IO.File]::ReadAllText($ModsJson)
    $end = $text.LastIndexOf(']')
    $nl = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    $before = $text.Substring(0, $end)
    $opening = @([regex]::Matches($before, '(?m)^([ \t]*)\{\s*$')) | Select-Object -Last 1
    if ($opening) { $objectIndent = $opening.Groups[1].Value }
    else {
        $array = [regex]::Match($before, '(?m)^([ \t]*)"mods"\s*:\s*\[\s*$')
        $objectIndent = if ($array.Success) { $array.Groups[1].Value + (' ' * 4) } else { '    ' }
    }
    $json = ($new | ForEach-Object {
        $fragment = ([pscustomobject]$_ | ConvertTo-Json -Depth 5) -split '\r?\n'
        ($fragment | ForEach-Object { $objectIndent + $_ }) -join $nl
    }) -join ($nl + $objectIndent.Substring(0, [Math]::Max(0, $objectIndent.Length - 4)) + ',')
    $sep = if (@($list.mods).Count) { ',' } else { '' }
    Write-Utf8NoBom $ModsJson ($before.TrimEnd() + $sep + $nl + $json + $nl + $text.Substring($end))
}
Write-ModsDoc
Register-ProfileAddons $Instance $new  # visibles dans la liste du modpack de l'app CurseForge

& "$PSScriptRoot\index.ps1" -Instance $Instance *> $null
$idx = Read-Json (Join-Path $MpDir 'index.json')
# Lignes lues par l'extension VS Code : "+ " = ajoute, "! " = a verifier
foreach ($n in $new) {
    $e = @($idx.mods | Where-Object { $_.projectID -eq $n.projectID -and $_.fileName -eq $n.fileName })[0]
    $from = if ($n.projectID -gt 0) { 'CurseForge' } elseif ($n.url) { 'Modrinth' } else { 'local' }
    if ($e.compat) { Write-Host "! $($n.name) ajoute ($from), mais probablement incompatible : $($e.compat)" -ForegroundColor Yellow }
    else { Write-Host "+ $($n.name) ajoute ($from), compatible" -ForegroundColor Green }
    if ($from -eq 'local' -and -not $FromDrive) { Write-Host "! $($n.name) : depose le fichier original dans le dossier de synchronisation, ou ajoute une URL de telechargement dans mods.json." -ForegroundColor Yellow }
}
Write-Host 'mods.json mis a jour (pas encore commite).'
