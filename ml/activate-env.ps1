# Dot-source this in PowerShell before any ML work:   . D:\Coding\foodwatch-ml\activate-env.ps1
# It activates the venv and points every cache/temp folder at D: so nothing lands on C:.
# Variables are set for this PowerShell window only (not system-wide).
$Root = $PSScriptRoot
$env:PIP_CACHE_DIR = "$Root\cache\pip"    # pip's download cache
$env:TEMP          = "$Root\tmp"          # temp files (pip unpacks wheels here)
$env:TMP           = "$Root\tmp"
$env:HF_HOME       = "$Root\cache\hf"     # Hugging Face datasets/models cache
$env:TORCH_HOME    = "$Root\cache\torch"  # torchvision pretrained weights
& "$Root\.venv\Scripts\Activate.ps1"
Write-Host "foodwatch-ml env active (caches + temp on D:)"
