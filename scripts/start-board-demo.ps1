param([int]$Port = 3118, [switch]$Build)
$ErrorActionPreference = "Stop"
$appRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\replacement")).Path
$dataRoot = Join-Path $appRoot (".data\board-demo-" + [Guid]::NewGuid().ToString("N"))
$storageRoot = Join-Path $dataRoot "documents"
New-Item -ItemType Directory -Force -Path $storageRoot | Out-Null
$env:DEMO_MODE = "true"
$env:DATABASE_URL = ""
$env:DATA_DIR = $dataRoot
$env:STORAGE_DIR = $storageRoot
$env:SEED_ADMIN_EMAIL = "info@lifecarehospital.co.ug"
$env:SEED_PASSWORD = "password"
$env:DOCUMENT_KEY = ([Guid]::NewGuid().ToString("N") + [Guid]::NewGuid().ToString("N"))
$env:ATTENDANCE_DEVICE_BRANCH = "arua"
$env:ATTENDANCE_DEVICE_SECRET = ([Guid]::NewGuid().ToString("N") + [Guid]::NewGuid().ToString("N"))
Set-Location $appRoot
if ($Build -or -not (Test-Path (Join-Path $appRoot ".next\BUILD_ID"))) {
  Write-Host "Building the app (first run or -Build)..."
  & npm run build
  if ($LASTEXITCODE -ne 0) { throw "Build failed" }
}
Write-Host "Board demo: http://127.0.0.1:$Port/login"
Write-Host "Admin: info@lifecarehospital.co.ug / password (all demo accounts use password)"
Write-Host "HR: grace@example.test"
Write-Host "Department head: ruth@example.test"
Write-Host "Staff: joel@example.test"
& node_modules\.bin\next.cmd start -H 127.0.0.1 -p $Port
