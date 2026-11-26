$ErrorActionPreference = 'Stop'
Start-Process -FilePath (Join-Path $PSScriptRoot 'Start-Jarvis.cmd') -WindowStyle Hidden
