param(
  [string]$Version = "0.1.8",
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ManifestSrc = Join-Path $RepoRoot "src-tauri\msix\AppxManifest.xml"
$IconSrc = Join-Path $RepoRoot "src-tauri\icons\icon.png"
$StageDir = Join-Path $RepoRoot "target\msix\stage"
$AssetsDir = Join-Path $StageDir "Assets"
$OutMsix = Join-Path $RepoRoot "target\msix\Replacer_${Version}_x64.msix"
$ReleaseExe = Join-Path $RepoRoot "target\release\replacer.exe"

if (-not $SkipBuild) {
  Write-Host "Building frontend and Tauri release binary..."
  Push-Location $RepoRoot
  try {
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
    cmd.exe /c "call `"C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`" >nul && cargo build --release -p replacer --locked"
    if ($LASTEXITCODE -ne 0) { throw "Cargo release build failed" }
  } finally {
    Pop-Location
  }
}

if (-not (Test-Path $ReleaseExe)) {
  throw "Release binary not found at $ReleaseExe"
}

$MakeAppx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Filter "makeappx.exe" -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -like "*\x64\*" } |
  Sort-Object FullName -Descending |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $MakeAppx) {
  throw "makeappx.exe not found in Windows Kits"
}

if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $AssetsDir | Out-Null

# Generate Store tile PNGs from src-tauri/icons/icon.png
Add-Type -AssemblyName System.Drawing
$srcBmp = [System.Drawing.Bitmap]::FromFile($IconSrc)
try {
  function Write-Tile([string]$Name, [int]$W, [int]$H, [int]$IconSize) {
    $bmp = New-Object System.Drawing.Bitmap($W, $H, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::FromArgb(255, 24, 24, 24))
    $x = [int](($W - $IconSize) / 2)
    $y = [int](($H - $IconSize) / 2)
    $g.DrawImage($srcBmp, $x, $y, $IconSize, $IconSize)
    $g.Dispose()
    $bmp.Save((Join-Path $AssetsDir $Name), [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
  }

  Write-Tile "StoreLogo.png" 50 50 42
  Write-Tile "Square44x44Logo.png" 44 44 38
  Write-Tile "Square150x150Logo.png" 150 150 104
  Write-Tile "Wide310x150Logo.png" 310 150 96
  Write-Tile "Square310x310Logo.png" 310 310 180
} finally {
  $srcBmp.Dispose()
}

# Copy manifest & exe
Copy-Item $ManifestSrc (Join-Path $StageDir "AppxManifest.xml") -Force
Copy-Item $ReleaseExe (Join-Path $StageDir "replacer.exe") -Force

if (Test-Path $OutMsix) { Remove-Item $OutMsix -Force }
& $MakeAppx pack /d $StageDir /p $OutMsix /o
if ($LASTEXITCODE -ne 0) {
  throw "makeappx pack failed with exit code $LASTEXITCODE"
}

$sizeMb = [math]::Round((Get-Item $OutMsix).Length / 1MB, 2)
Write-Host "MSIX ready for Microsoft Store upload: $OutMsix ($sizeMb MB)"
