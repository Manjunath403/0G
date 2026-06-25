$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$venvPython = Join-Path $repo ".venv-asr\Scripts\python.exe"

if (-not (Test-Path $venvPython)) {
  py -3.11 -m venv (Join-Path $repo ".venv-asr")
  & $venvPython -m pip install --upgrade pip
  & $venvPython -m pip install -r (Join-Path $repo "asr\requirements.txt")
}

Push-Location $repo
try {
  & $venvPython (Join-Path $repo "asr\server.py")
} finally {
  Pop-Location
}
