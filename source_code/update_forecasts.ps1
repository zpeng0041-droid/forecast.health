# 手动统一更新入口。没有创建任何定时任务，也不会上传线上。
param([string]$BatchDate='')
$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent
Set-Location -LiteralPath $root
if(-not $BatchDate){$BatchDate=[DateTime]::UtcNow.AddDays(-1).ToString('yyyy-MM-dd')}
$env:HTTP_PROXY='http://127.0.0.1:7897';$env:HTTPS_PROXY=$env:HTTP_PROXY
$env:OMP_NUM_THREADS='1';$env:OPENBLAS_NUM_THREADS='1'
$python=(Get-Command python -ErrorAction Stop).Source
$r=if($env:ATLAS_RSCRIPT){$env:ATLAS_RSCRIPT}else{'D:\R\R-4.5.1\bin\Rscript.exe'}
function Run-Step([string]$exe,[string[]]$arguments){
 $ErrorActionPreference='Continue'
 & $exe @arguments
 $code=$LASTEXITCODE
 $ErrorActionPreference='Stop'
 if($code -ne 0){throw "Forecast step failed ($code). Existing published release retained."}
}
Run-Step $python @('04_forecast/01_code/atlas_runtime/01_download_sources.py','--date',$BatchDate)
Run-Step $r @('--vanilla','04_forecast/01_code/atlas_runtime/02_build_mda8.R',$BatchDate)
Run-Step $r @('--vanilla','04_forecast/01_code/atlas_runtime/03_build_regions.R',$BatchDate)
Run-Step $r @('--vanilla','04_forecast/01_code/atlas_runtime/04_verify_and_publish.R',$BatchDate)
Run-Step $python @('04_forecast/01_code/atlas_runtime/refresh_website.py')
Write-Output "Verified local forecast updated: $BatchDate. No online upload."
