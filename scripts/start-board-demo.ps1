param([int]$Port = 3118)
$ErrorActionPreference = "Stop"
$appRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\replacement")).Path
$dataRoot = Join-Path $appRoot (".data\board-demo-" + [Guid]::NewGuid().ToString("N"))
$storageRoot = Join-Path $dataRoot "documents"
New-Item -ItemType Directory -Force -Path $storageRoot | Out-Null
$env:DEMO_MODE = "true"
$env:DATABASE_URL = ""
$env:DATA_DIR = $dataRoot
$env:STORAGE_DIR = $storageRoot
$env:SEED_ADMIN_EMAIL = "admin@example.test"
$env:SEED_PASSWORD = "BoardDemo-2026!"
$env:DOCUMENT_KEY = ([Guid]::NewGuid().ToString("N") + [Guid]::NewGuid().ToString("N"))
$env:ATTENDANCE_DEVICE_BRANCH = "arua"
$env:ATTENDANCE_DEVICE_SECRET = ([Guid]::NewGuid().ToString("N") + [Guid]::NewGuid().ToString("N"))
Set-Location $appRoot
Write-Host "Board demo: http://127.0.0.1:$Port/login"
Write-Host "HR: grace@example.test / BoardDemo-2026!"
Write-Host "Department head: ruth@example.test / BoardDemo-2026!"
Write-Host "Staff: joel@example.test / BoardDemo-2026!"
& node_modules\.bin\next.cmd start -H 127.0.0.1 -p $Port
