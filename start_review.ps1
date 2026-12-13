# One-click local preview: serves the upload-ready website root, never project secrets.
param([int]$Port=8767)
$ErrorActionPreference='Stop'
$url="http://127.0.0.1:$Port/"
function Test-AtlasReview {
  try {
    $r=[Net.WebRequest]::Create($url+'scope.js');$r.Proxy=$null;$r.Timeout=1500
    $response=$r.GetResponse();$reader=[IO.StreamReader]::new($response.GetResponseStream())
    try { return $reader.ReadToEnd().Contains('Global/continent ADM0 overview only') }
    finally { $reader.Dispose();$response.Dispose() }
  } catch { return $false }
}
try {
  if(-not(Test-AtlasReview)) {
    $python='C:\Users\86187\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
    if(-not(Test-Path -LiteralPath $python)){$python=(Get-Command python -ErrorAction Stop).Source}
    $public=$PSScriptRoot;$logs=Join-Path (Split-Path $PSScriptRoot -Parent) '04_forecast/01_code/atlas_runtime/outputs'
    New-Item -ItemType Directory -Path $logs -Force | Out-Null
    $server=Start-Process -FilePath $python -ArgumentList @('-m','http.server',"$Port",'--bind','127.0.0.1','--directory',('"'+$public+'"')) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs 'local_review_stdout.log') -RedirectStandardError (Join-Path $logs 'local_review_stderr.log')
    $server.Id | Set-Content -LiteralPath (Join-Path $logs 'local_review_server_pid.txt')
    for($i=0;$i -lt 20;$i++){if(Test-AtlasReview){break};Start-Sleep -Milliseconds 500}
    if(-not(Test-AtlasReview)){throw 'Local preview could not start. Port 8767 may already be used by another service.'}
  }
  Start-Process $url
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [Windows.Forms.MessageBox]::Show($_.Exception.Message,'Ozone Atlas local preview') | Out-Null
}
