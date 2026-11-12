<#
.SYNOPSIS
  Checks, stages and deploys one app's standalone update feed to its Hosting site

.DESCRIPTION
  Reads the files the release script wrote (releases.json, the zips, the
  Install-*.ps1 script), refuses to publish when they disagree, stages
  public/<token>/<app>/ and deploys it with firebase-tools, then fetches the
  live releases.json and verifies it

  Checks before the deploy (any failure stops it):
    - the install script names this feed's releases.json (catches a build made
      without a base URL)
    - every release listed has its zip, with the size and SHA-256 the feed says
    - the live releases.json, when there is one, has a lower newest version
      (-AllowDowngrade for a re-deploy); the updater never installs a lower one

  The token never appears in the output: it is replaced by *** everywhere

.EXAMPLE
  pwsh deploy.ps1 -App journeys -Site cyber-journeys-updates -Token <32 hex> `
    -ProjectId cyberpunk-2077-new-tab -SourceDirectory .output/companion-winui/standalone
  pwsh deploy.ps1 ... -StageOnly   # check and stage, deploy nothing
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [ValidateSet('anystt', 'journeys')] [string] $App,
  [Parameter(Mandatory)] [string] $Site,
  [Parameter(Mandatory)] [ValidatePattern('^[0-9a-f]{32}$')] [string] $Token,
  [Parameter(Mandatory)] [string] $ProjectId,
  [Parameter(Mandatory)] [string] $SourceDirectory,
  [string] $StageDirectory = (Join-Path ([IO.Path]::GetTempPath()) "update-feed-$App"),
  [switch] $AllowDowngrade,
  [switch] $StageOnly
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$firebaseToolsVersion = '15.36.0'
$hostingTarget = 'updates'
$baseUrl = "https://$Site.web.app/$Token/$App"

function Hide([string] $Text) { return $Text.Replace($Token, '***') }
function Fail([string] $Message) { throw (Hide $Message) }
function Write-Step([string] $Text) { Write-Host "`n== $(Hide $Text)" -ForegroundColor Cyan }

function Get-Single {
  param([string] $Filter, [string] $What)
  $found = @(Get-ChildItem -LiteralPath $SourceDirectory -File -Filter $Filter)
  if ($found.Count -ne 1) { Fail "Expected exactly one $What ($Filter) in $SourceDirectory, found $($found.Count)" }
  return $found[0]
}

function Get-Url([string] $Url) {
  return Invoke-WebRequest -Uri $Url -SkipHttpErrorCheck -MaximumRedirection 0 -Headers @{ 'Cache-Control' = 'no-cache' }
}

Write-Step "Reading $SourceDirectory"
$feedFile = Get-Single 'releases.json' 'feed'
$scriptFile = Get-Single 'Install-*.ps1' 'install script'
$feed = Get-Content -LiteralPath $feedFile.FullName -Raw | ConvertFrom-Json
$releases = @($feed.releases)
if ($releases.Count -eq 0) { Fail 'releases.json lists no release' }
$newest = $releases | Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
$feedUrl = "$baseUrl/releases.json"

Write-Step 'Checking the files agree'
if (-not (Get-Content -LiteralPath $scriptFile.FullName -Raw).Contains($feedUrl)) {
  Fail "$($scriptFile.Name) does not name $feedUrl (built without a base URL?)"
}
$zips = @()
foreach ($release in $releases) {
  $zip = Get-Item -LiteralPath (Join-Path $SourceDirectory $release.file)
  $hash = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne $release.sha256) { Fail "$($zip.Name) hashes to $hash, the feed says $($release.sha256)" }
  if ($zip.Length -ne $release.size) { Fail "$($zip.Name) is $($zip.Length) bytes, the feed says $($release.size)" }
  $zips += $zip
}
$newestZip = $zips | Where-Object { $_.Name -eq $newest.file }
Write-Host "ok: $($releases.Count) release(s), newest $($newest.version)"

Write-Step 'Comparing with the live feed'
$live = Get-Url $feedUrl
if ($live.StatusCode -eq 200) {
  $liveNewest = @(($live.Content | ConvertFrom-Json).releases) | Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
  $isNotNewer = [version]$newest.version -le [version]$liveNewest.version
  if ($isNotNewer -and -not $AllowDowngrade) {
    Fail "Live version is $($liveNewest.version); this build is $($newest.version). Bump the version (the updater never installs a lower one), or pass -AllowDowngrade to re-deploy"
  }
  Write-Host "ok: live $($liveNewest.version) -> $($newest.version)"
} else {
  Write-Host "no live feed (status $($live.StatusCode)): first release, nothing to compare"
}

Write-Step 'Staging'
if (Test-Path $StageDirectory) { Remove-Item -LiteralPath $StageDirectory -Recurse -Force }
$feedDirectory = Join-Path $StageDirectory "public\$Token\$App"
New-Item -ItemType Directory -Force $feedDirectory | Out-Null
foreach ($file in @($feedFile, $scriptFile) + $zips) { Copy-Item -LiteralPath $file.FullName -Destination $feedDirectory }
# The only thing served outside the token folder: a bare 404 page
Set-Content -LiteralPath (Join-Path $StageDirectory 'public\404.html') -Value 'Not found' -Encoding UTF8
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'firebase.json') -Destination $StageDirectory
[ordered]@{
  projects = @{ default = $ProjectId }
  targets = @{ $ProjectId = @{ hosting = @{ $hostingTarget = @($Site) } } }
} | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $StageDirectory '.firebaserc') -Encoding UTF8
Get-ChildItem $feedDirectory | ForEach-Object { Write-Host ('{0,-48} {1,10:N0} bytes' -f $_.Name, $_.Length) }

if ($StageOnly) {
  Write-Host "`nStaged at $StageDirectory; nothing deployed (-StageOnly)"
  return
}

Write-Step "Deploying hosting:$hostingTarget to site $Site"
Push-Location $StageDirectory
try {
  $output = & npx --yes "firebase-tools@$firebaseToolsVersion" deploy --only "hosting:$hostingTarget" --project $ProjectId --non-interactive 2>&1
  $deployExit = $LASTEXITCODE
  $output | ForEach-Object { Write-Host (Hide "$_") }
  if ($deployExit -ne 0) { Fail "firebase deploy failed with exit code $deployExit" }
} finally { Pop-Location }

Write-Step 'Verifying the live feed'
function Test-Live {
  $response = Get-Url $feedUrl
  if ($response.StatusCode -ne 200) { return "releases.json returned $($response.StatusCode)" }
  $contentType = "$($response.Headers['Content-Type'])"
  if (-not $contentType.StartsWith('application/json')) { return "releases.json Content-Type is '$contentType'" }
  $liveNewest = @(($response.Content | ConvertFrom-Json).releases) | Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
  if ($liveNewest.version -ne $newest.version) { return "live newest version is $($liveNewest.version), expected $($newest.version)" }
  $zip = Invoke-WebRequest -Uri "$baseUrl/$($newest.file)" -Method Head -SkipHttpErrorCheck
  if ($zip.StatusCode -ne 200) { return "zip returned $($zip.StatusCode)" }
  if ([long]"$($zip.Headers['Content-Length'])" -ne $newestZip.Length) { return 'zip size differs from the local file' }
  foreach ($closed in @("https://$Site.web.app/", "https://$Site.web.app/$Token/", "$baseUrl/")) {
    $status = (Get-Url $closed).StatusCode
    if ($status -ne 404) { return "$(Hide $closed) returned $status, expected 404" }
  }
  return $null
}
$problem = 'not checked'
foreach ($attempt in 1..6) {
  $problem = Test-Live
  if (-not $problem) { break }
  Write-Host "attempt $attempt`: $problem"
  Start-Sleep -Seconds 10
}
if ($problem) { Fail "Live check failed: $problem" }
Write-Host "ok: $($newest.version) is live; everything else answers 404"
