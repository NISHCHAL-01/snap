# Build script for SNAP extension
# Copies src folder to dist and creates a zip archive.

$src = "c:\Users\arunr\Desktop\Snap\src"
$dist = "c:\Users\arunr\Desktop\Snap\dist"
$zip = "c:\Users\arunr\Desktop\Snap\SNAP-extension.zip"

if (!(Test-Path $src)) { Write-Error "src folder not found: $src"; exit 1 }
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
New-Item -ItemType Directory -Force -Path $dist | Out-Null

Copy-Item -Path "$src\*" -Destination $dist -Recurse -Force

if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path "$dist\*" -DestinationPath $zip -Force

Write-Host "Built dist: $dist"; Write-Host "Zip: $zip"