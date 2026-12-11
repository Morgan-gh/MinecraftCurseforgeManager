# Installe (ou met a jour) l'extension VS Code du modpack (sous-module vscode/) ; -Release : la publie aussi en release GitHub
param([switch]$Release)
. "$PSScriptRoot\common.ps1"
$src = Join-Path $RepoRoot 'vscode'
$pkg = Read-Json (Join-Path $src 'package.json')
$vsix = Join-Path $src "$($pkg.name)-$($pkg.version).vsix"
Get-ChildItem -LiteralPath $src -Filter "$($pkg.name)-*.vsix" | Remove-Item  # hors git (releases GitHub)

# Un .vsix est un zip : le manifeste, les types de contenu et l'extension dans extension/ (ce que fait vsce, sans npm)
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($pkg.name)" Version="$($pkg.version)" Publisher="$($pkg.publisher)" />
    <DisplayName>$($pkg.displayName)</DisplayName>
    <Description xml:space="preserve">$([Security.SecurityElement]::Escape($pkg.description))</Description>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($pkg.engines.vscode)" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" /><Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/$($pkg.icon)" Addressable="true" /></Assets>
</PackageManifest>
"@
$types = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
'<Default Extension=".json" ContentType="application/json" /><Default Extension=".js" ContentType="application/javascript" />' +
'<Default Extension=".svg" ContentType="image/svg+xml" /><Default Extension=".png" ContentType="image/png" />' +
'<Default Extension=".ps1" ContentType="text/plain" /><Default Extension=".java" ContentType="text/plain" /><Default Extension=".vsixmanifest" ContentType="text/xml" /></Types>'

$zip = [IO.Compression.ZipFile]::Open($vsix, 'Create')
try {
    foreach ($t in @(@('extension.vsixmanifest', $manifest), @('[Content_Types].xml', $types))) {
        $w = New-Object IO.StreamWriter($zip.CreateEntry($t[0]).Open(), (New-Object Text.UTF8Encoding $false))
        try { $w.Write($t[1]) } finally { $w.Dispose() }
    }
    foreach ($f in Get-ChildItem -LiteralPath $src -Recurse -File | Where-Object { $_.Extension -in '.js', '.json', '.svg', '.png', '.ps1', '.java' -and $_.Name -notlike '*.test.js' }) {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, 'extension/' + (Get-RelPath $src $f.FullName))
    }
} finally { $zip.Dispose() }

if ($Release) {
    if (git -C $src status --porcelain) { throw "vscode/ a des modifs non commitees : commite-les dans vscode/ (git -C vscode commit -am ...), puis relance." }
    $gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
    if (-not $gh) { $gh = "$env:ProgramFiles\GitHub CLI\gh.exe" }
    if (-not [IO.File]::Exists($gh)) { throw 'gh (GitHub CLI) introuvable : https://cli.github.com, puis gh auth login.' }
    git -C $src push -q origin HEAD:main
    if ($LASTEXITCODE) { throw 'git push du sous-module vscode/ a echoue.' }
    $slug = (git -C $src remote get-url origin) -replace '^https://github\.com/|\.git$'
    & $gh release create "v$($pkg.version)" $vsix -R $slug --target (git -C $src rev-parse HEAD) --title "$($pkg.displayName) $($pkg.version)" --notes "Installer : VS Code > Extensions > ... > Install from VSIX."
    if ($LASTEXITCODE) { throw "Release v$($pkg.version) refusee (deja publiee ? monte la version dans vscode/package.json)." }
}

$code = (Get-Command code -ErrorAction SilentlyContinue).Source
if (-not $code) { throw "Commande code introuvable. Dans VS Code : Extensions > ... > Install from VSIX > $vsix" }
& $code --install-extension $vsix --force
if ($LASTEXITCODE) { throw "Installation refusee par VS Code ($vsix)" }
Write-Host 'Installe. Dans VS Code : ouvre le dossier du repo (ou Ctrl+Shift+P > Developer: Reload Window), puis clique sur l''icone MinecraftModManager (bloc d''herbe) a gauche.'
