#Requires -Version 7.0
[CmdletBinding()]
param([switch]$Stop)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

$root = $PSScriptRoot
$web = Join-Path $root 'web'
$stateDirectory = Join-Path $root 'engine/.data/local-dev'
$stateFile = Join-Path $stateDirectory 'processes.json'
$backendUrl = 'http://127.0.0.1:8000'
$frontendUrl = 'http://127.0.0.1:5173'
$services = @{}

function Invoke-CheckedCommand {
    param([string]$Program, [string[]]$CommandArguments, [string]$Description)

    & $Program @CommandArguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Description failed with exit code $LASTEXITCODE."
    }
}

function Stop-LocalServices {
    param([System.Collections.IDictionary]$RecordedServices)

    foreach ($record in $RecordedServices.Values) {
        $process = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
        if ($null -eq $process) {
            continue
        }
        if ([string]$process.StartTime.ToUniversalTime().Ticks -ne $record.started) {
            continue
        }

        # The Windows virtual environment launcher can have a Python child process.
        & taskkill.exe /PID $process.Id /T /F | Out-Null
        if (-not $process.WaitForExit(10000)) {
            throw "Could not stop the local process with PID $($process.Id)."
        }
    }
}

function Start-LocalService {
    param(
        [string]$Name, [string]$Program, [string[]]$CommandArguments,
        [string]$Directory, [string]$HealthUrl
    )

    $stdout = Join-Path $stateDirectory "$Name.log"
    $stderr = Join-Path $stateDirectory "$Name.error.log"
    $process = Start-Process -FilePath $Program -ArgumentList $CommandArguments -WorkingDirectory $Directory `
        -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    $services[$Name] = @{ pid = $process.Id; started = [string]$process.StartTime.ToUniversalTime().Ticks }
    $services | ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding utf8

    $deadline = (Get-Date).AddSeconds(30)
    while (-not $process.HasExited -and (Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -Uri $HealthUrl -NoProxy -TimeoutSec 2
            if ($response.StatusCode -eq 200) {
                return
            }
        }
        catch {
            Start-Sleep -Milliseconds 300
        }
    }
    throw "The $Name did not become ready at $HealthUrl. See $stderr and $stdout."
}

[void][IO.Directory]::CreateDirectory($stateDirectory)
try {
    $lock = [IO.File]::Open((Join-Path $stateDirectory 'run.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
}
catch [IO.IOException] {
    throw 'Another run-local.ps1 invocation is starting or stopping Aegis.'
}

Push-Location -LiteralPath $root
try {
    if (Test-Path -LiteralPath $stateFile) {
        $previous = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json -AsHashtable
        Stop-LocalServices $previous
        Remove-Item -LiteralPath $stateFile
    }
    if ($Stop) {
        Write-Host 'The Aegis processes managed by this script are stopped.'
        return
    }

    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    foreach ($port in 8000, 5173) {
        if ($listeners.Port -contains $port) {
            throw "Port $port is already in use. Stop the existing service on that port and run this script again."
        }
    }

    $python = (Get-Command python -CommandType Application -TotalCount 1).Source
    $node = (Get-Command node -CommandType Application -TotalCount 1).Source
    $npm = (Get-Command npm.cmd -CommandType Application -TotalCount 1).Source
    $docker = (Get-Command docker -CommandType Application -TotalCount 1).Source

    $envFile = Join-Path $root 'engine/.env'
    if (-not (Test-Path -LiteralPath $envFile)) {
        Copy-Item -LiteralPath (Join-Path $root 'engine/.env.example') -Destination $envFile
    }

    $venv = Join-Path $root 'engine/.venv'
    $backendPython = Join-Path $venv 'Scripts/python.exe'
    $requirements = Join-Path $root 'engine/requirements.txt'
    $requirementsHash = (Get-FileHash -LiteralPath $requirements).Hash
    $requirementsStamp = Join-Path $venv 'aegis-requirements.sha256'
    $createVenv = -not (Test-Path -LiteralPath $backendPython) -or
        -not (Test-Path -LiteralPath (Join-Path $venv 'Scripts/pip.exe'))
    if ($createVenv) {
        Write-Host 'Creating the backend virtual environment.'
        Invoke-CheckedCommand $python @('-m', 'venv', $venv) 'Creating the backend virtual environment'
    }
    if ($createVenv -or -not (Test-Path -LiteralPath $requirementsStamp) -or
        (Get-Content -LiteralPath $requirementsStamp) -ne $requirementsHash) {
        Write-Host 'Installing backend dependencies.'
        Invoke-CheckedCommand $backendPython @('-m', 'pip', 'install', '-r', $requirements) 'Installing backend dependencies'
        Set-Content -LiteralPath $requirementsStamp -Value $requirementsHash
    }

    $vite = 'node_modules/vite/bin/vite.js'
    $packageHash = (Get-FileHash -LiteralPath (Join-Path $web 'package-lock.json')).Hash
    $packageStamp = Join-Path $web 'node_modules/.aegis-package-lock.sha256'
    if (-not (Test-Path -LiteralPath (Join-Path $web $vite)) -or
        -not (Test-Path -LiteralPath $packageStamp) -or (Get-Content -LiteralPath $packageStamp) -ne $packageHash) {
        Write-Host 'Installing frontend dependencies.'
        Invoke-CheckedCommand $npm @('--prefix', $web, 'ci') 'Installing frontend dependencies'
        Set-Content -LiteralPath $packageStamp -Value $packageHash
    }

    $dockerOs = & $docker info --format '{{.OSType}}' 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'Starting Docker Desktop.'
        Invoke-CheckedCommand $docker @('desktop', 'start', '--timeout', '60') 'Starting Docker Desktop'
        $dockerOs = & $docker info --format '{{.OSType}}' 2>$null
    }
    if ($dockerOs -ne 'linux') {
        throw 'Aegis requires a running Docker engine in Linux container mode.'
    }

    $runnerImage = & $backendPython -c 'from engine.runner import IMAGE; print(IMAGE)'
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not read the backend runner image name.'
    }
    & $docker image inspect $runnerImage 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Building the $runnerImage runner image."
        Invoke-CheckedCommand $docker @('build', '--tag', $runnerImage, 'engine/container') 'Building the runner image'
    }

    try {
        Start-LocalService 'backend' $backendPython @('-m', 'engine', 'serve', '--port', '8000') $root "$backendUrl/info"
        $previousApiUrl = $env:VITE_API_URL
        $previousSession = $env:VITE_AEGIS_LOCAL_SESSION
        try {
            $env:VITE_API_URL = $backendUrl
            $env:VITE_AEGIS_LOCAL_SESSION = [guid]::NewGuid().ToString('N')
            Start-LocalService 'frontend' $node @($vite, '--host', '127.0.0.1', '--port', '5173', '--strictPort') $web "$frontendUrl/app/"
        }
        finally {
            $env:VITE_API_URL = $previousApiUrl
            $env:VITE_AEGIS_LOCAL_SESSION = $previousSession
        }
    }
    catch {
        Stop-LocalServices $services
        Remove-Item -LiteralPath $stateFile -ErrorAction SilentlyContinue
        throw
    }

    Write-Host "Frontend  $frontendUrl/app/"
    Write-Host "Backend   $backendUrl"
    Write-Host "Logs      $stateDirectory"
}
finally {
    Pop-Location
    $lock.Dispose()
}
