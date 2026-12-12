# Build BetterWolf.xpi from this folder.
#
# Windows' own zip tools (Compress-Archive, ZipFile.CreateFromDirectory) write
# backslash paths inside the archive. Firefox then finds manifest.json but none
# of the files next to it, so the add-on installs and does nothing. This script
# writes the entries with forward slashes, which is what the format requires.

param(
  [string]$Source = $PSScriptRoot,
  [string]$Out = (Join-Path $PSScriptRoot 'BetterWolf.xpi')
)

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$Source = (Get-Item $Source).FullName.TrimEnd('\')
if (Test-Path $Out) { Remove-Item $Out -Force }

$skip = '\\(\.git|node_modules|\.agents)\\|\\.xpi$|\\build-xpi\.ps1$'
$files = @(Get-ChildItem -Path $Source -Recurse -File -Force | Where-Object { $_.FullName -notmatch $skip -and $_.FullName -ne $Out })

$fs = [System.IO.File]::Open($Out, [System.IO.FileMode]::Create)
$zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false)

foreach ($f in $files) {
  $rel = $f.FullName.Substring($Source.Length + 1).Replace('\', '/')
  $entry = $zip.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
  $es = $entry.Open()
  $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
  $es.Write($bytes, 0, $bytes.Length)
  $es.Dispose()
}
$zip.Dispose(); $fs.Dispose()

$check = [System.IO.Compression.ZipFile]::OpenRead($Out)
$bad = ($check.Entries | Where-Object { $_.FullName -like '*\*' }).Count
$root = [bool]($check.Entries | Where-Object FullName -eq 'manifest.json')
"entries: $($check.Entries.Count) | backslash entries: $bad | manifest at root: $root"
$check.Dispose()
"built: $Out ($([math]::Round((Get-Item $Out).Length / 1MB, 2)) MB)"
