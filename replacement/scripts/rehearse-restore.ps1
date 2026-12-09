# Run from replacement/. Uses a new, loopback-only PostgreSQL 17 cluster.
param([string]$PgBin = 'C:\Program Files\PostgreSQL\17\bin', [int]$Port = 55487)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$lab = Join-Path ([IO.Path]::GetTempPath()) ('lifecare-drill-' + [guid]::NewGuid())
$cluster = Join-Path $lab 'cluster'
$pwFile = Join-Path $lab 'bootstrap.txt'
$savedPassword = $env:PGPASSWORD
$savedUrl = $env:MIGRATION_DATABASE_URL
$started = $false
New-Item -ItemType Directory $lab | Out-Null
try {
  $env:PGPASSWORD = [guid]::NewGuid().ToString('N')
  [IO.File]::WriteAllText($pwFile,$env:PGPASSWORD)
  & "$PgBin/initdb.exe" -D $cluster -U drill -A scram-sha-256 --pwfile=$pwFile --encoding=UTF8 --locale=C | Out-Null
  Remove-Item -LiteralPath $pwFile
  $launcher = Start-Process -FilePath "$PgBin/pg_ctl.exe" -ArgumentList @('start','-D',"`"$cluster`"",'-l',"`"$lab/server.log`"",'-o',"`"-h 127.0.0.1 -p $Port`"",'-w') -WindowStyle Hidden -RedirectStandardOutput "$lab/start.log" -RedirectStandardError "$lab/start-error.log" -PassThru
  $launcher.WaitForExit()
  if ($launcher.ExitCode -ne 0) { throw "Cannot start temporary cluster. See $lab/start-error.log" }
  $started = $true
  $conn = @('-h','127.0.0.1','-p',$Port,'-U','drill')
  & "$PgBin/createdb.exe" @conn stage
  $env:MIGRATION_DATABASE_URL = "postgresql://drill:$($env:PGPASSWORD)@127.0.0.1:$Port/stage"
  node scripts/migrate.mjs
  node scripts/migrate.mjs
  & "$PgBin/psql.exe" @conn -d stage -v ON_ERROR_STOP=1 -c "insert into hr_users(id,email,password_hash,role,first_name,last_name,department,job_title) values('fixture','fixture@example.test','disabled','STAFF','Demo','Employee','Nursing','Nurse'); insert into hr_documents(id,title,type,staff_id,file_name,storage_key) values('file','Drill contract','CONTRACT','fixture','contract.pdf','fixture.pdf')" | Out-Null
  New-Item -ItemType Directory "$lab/uploads","$lab/backup","$lab/restored" | Out-Null
  [IO.File]::WriteAllText("$lab/uploads/fixture.pdf",'%PDF-1.4 fictional restore fixture')
  $checksum = (Get-FileHash "$lab/uploads/fixture.pdf").Hash
  & "$PgBin/pg_dump.exe" @conn -Fc -f "$lab/backup/stage.dump" stage
  Copy-Item -LiteralPath "$lab/uploads/fixture.pdf" -Destination "$lab/backup"
  $timer = [Diagnostics.Stopwatch]::StartNew()
  & "$PgBin/createdb.exe" @conn recovered
  & "$PgBin/pg_restore.exe" @conn --exit-on-error -d recovered "$lab/backup/stage.dump"
  Copy-Item -LiteralPath "$lab/backup/fixture.pdf" -Destination "$lab/restored"
  $key = & "$PgBin/psql.exe" @conn -d recovered -Atc "select d.storage_key from hr_documents d join hr_users u on u.id=d.staff_id where u.email='fixture@example.test' and d.type='CONTRACT'"
  if ($key -ne 'fixture.pdf' -or (Get-FileHash "$lab/restored/$key").Hash -ne $checksum) {throw 'Restored document mismatch'}
  $versions = & "$PgBin/psql.exe" @conn -d recovered -Atc 'select count(*) from hr_migrations'
  if ([int]$versions -lt 1) {throw 'Missing migration history'}
  Write-Output "PASS: two migration runs, isolated database restore and matching contract SHA-256. Restore took $($timer.ElapsedMilliseconds) ms. Synthetic evidence directory: $lab"
} finally {
  if ($started) { & "$PgBin/pg_ctl.exe" stop -D $cluster -m fast -w | Out-Null }
  if (Test-Path -LiteralPath $pwFile) {Remove-Item -LiteralPath $pwFile}
  $env:PGPASSWORD = $savedPassword
  $env:MIGRATION_DATABASE_URL = $savedUrl
}
