# Corrige le cote d'un mod (client, server, both) quand la detection automatique se trompe ; auto = detection
#   mp side -Mod jei -Side client
param([Parameter(Mandatory)][string]$Mod, [Parameter(Mandatory)][ValidateSet('client', 'server', 'both', 'auto')][string]$Side)
. "$PSScriptRoot\common.ps1"
$id = (Find-ModEntry $Mod).projectID
$list = Get-ModList  # shortcut: les lignes // de mods.json disparaissent, comme avec export
$e = $list.mods | Where-Object { $_.projectID -eq $id }
if ($Side -eq 'auto') { $e.PSObject.Properties.Remove('side') } else { $e | Add-Member -NotePropertyName side -NotePropertyValue $Side -Force }
Write-Utf8NoBom $ModsJson ($list | ConvertTo-Json -Depth 5)
Write-Host "$($e.name) : $Side"
