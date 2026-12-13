# 手动更新当前12月浓度与AF；没有定时任务，也不会自动上传GitHub。
param([Parameter(Mandatory=$true)][string]$BatchDate,[Parameter(Mandatory=$true)][string]$BackgroundDirectory)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent
Set-Location -LiteralPath $projectRoot
if(-not(Test-Path -LiteralPath $BackgroundDirectory -PathType Container)){throw 'Background directory missing'}
$env:HTTP_PROXY='http://127.0.0.1:7897';$env:HTTPS_PROXY=$env:HTTP_PROXY
$env:OMP_NUM_THREADS='1';$env:OPENBLAS_NUM_THREADS='1'
$python=(Get-Command python -ErrorAction Stop).Source
$r=if($env:ATLAS_RSCRIPT){$env:ATLAS_RSCRIPT}else{'D:\R\R-4.5.1\bin\Rscript.exe'}
& (Join-Path $PSScriptRoot 'update_forecasts.ps1') -BatchDate $BatchDate
function Run-Stage([string]$exe,[string[]]$arguments){
 $ErrorActionPreference='Continue'; & $exe @arguments; $code=$LASTEXITCODE; $ErrorActionPreference='Stop'
 if($code -ne 0){throw "Health-risk stage failed ($code). Do not upload incomplete AF."}
}
Run-Stage $python @('04_forecast/01_code/atlas_runtime/09_download_nasa_analysis.py','--batch-date',$BatchDate)
Run-Stage $r @('--vanilla','04_forecast/01_code/atlas_runtime/10_build_nasa_history.R',$BatchDate)
Run-Stage $r @('--vanilla','04_forecast/01_code/atlas_runtime/11_build_regional_AF.R',$BatchDate,$BackgroundDirectory)
Run-Stage $r @('--vanilla','04_forecast/01_code/atlas_runtime/17_export_reference_inputs.R',$BatchDate)
$numpyPython=if($env:ATLAS_NUMPY_PYTHON){$env:ATLAS_NUMPY_PYTHON}else{'C:\Users\86187\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'}
Run-Stage $numpyPython @('04_forecast/01_code/atlas_runtime/17_update_references_and_series.py','--batch-date',$BatchDate)
Run-Stage $python @('04_forecast/01_code/atlas_runtime/13_prepare_stations.py','--batch-date',$BatchDate)
Run-Stage $r @('--vanilla','04_forecast/01_code/atlas_runtime/14_build_station_AF.R',$BatchDate,$BackgroundDirectory)
Run-Stage $python @('04_forecast/01_code/atlas_runtime/15_pack_station_context.py','--batch-date',$BatchDate)
Run-Stage $python @('04_forecast/01_code/atlas_runtime/refresh_website.py')
Write-Output "Verified local concentration and AF: $BatchDate. Ready for manual GitHub upload."