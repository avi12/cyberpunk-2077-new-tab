<#
.SYNOPSIS
  Checks and uploads one app's standalone update feed to its bucket

.DESCRIPTION
  Reads the files the release script wrote (releases.json, the zips, the
  setup exes cyber-journeys-setup.exe and cyber-journeys-<version>.exe),
  refuses to publish when they disagree, uploads them to
  gs://<bucket>/<token>/<app>/ and fetches the live releases.json and verifies
  it. The Cloud Run service reads the bucket as a volume, so nothing is
  redeployed

  Checks before the upload (any failure stops it):
    - both setup exes exist and carry this feed's releases.json URL, compiled
      in (catches a build made without a base URL)
    - every release listed has its zip, with the size and SHA-256 the feed says
    - the live releases.json, when there is one, has a lower newest version
      (-AllowDowngrade for a re-deploy); the updater never installs a lower one

  The upload order is zips and the setup exes first, releases.json last, so
  a reader never sees a feed that names a zip that is not there yet

  The token never appears in the output: it is replaced by *** everywhere

  gcloud uses the account that is signed in (in CI, the one the workload
  identity step set up); pass -Account to name another

.EXAMPLE
  pwsh deploy.ps1 -App journeys -Bucket <bucket> -Token <32 hex> `
    -BaseUrl https://<service>.run.app/<token>/journeys `
    -SourceDirectory .output/companion-winui/standalone
  pwsh deploy.ps1 ... -CheckOnly   # check, upload nothing
#>
[CmdletBinding()]
param(
  [ValidateSet('journeys')] [string] $App = 'journeys',
  [Parameter(Mandatory)] [string] $Bucket,
  [Parameter(Mandatory)] [ValidatePattern('^[0-9a-f]{32}$')] [string] $Token,
  [Parameter(Mandatory)] [string] $BaseUrl,
  [Parameter(Mandatory)] [string] $SourceDirectory,
  [string] $Account = '',
  [switch] $AllowDowngrade,
  [switch] $CheckOnly
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$BaseUrl = $BaseUrl.TrimEnd('/')
$feedPath = "/$Token/$App"
$serviceUrl = $BaseUrl.Substring(0, [Math]::Max(0, $BaseUrl.Length - $feedPath.Length))
$destination = "gs://$Bucket$feedPath/"
$liveAttempts = 9

function Hide([string] $Text) { return $Text.Replace($Token, '***') }
function Fail([string] $Message) { throw (Hide $Message) }
function Write-Step([string] $Text) { Write-Host "`n== $(Hide $Text)" -ForegroundColor Cyan }

if (-not $BaseUrl.EndsWith($feedPath)) { Fail "-BaseUrl must end with $feedPath, got $BaseUrl" }

function Get-Single {
  param([string] $Filter, [string] $What)
  $found = @(Get-ChildItem -LiteralPath $SourceDirectory -File -Filter $Filter)
  if ($found.Count -ne 1) { Fail "Expected exactly one $What ($Filter) in $SourceDirectory, found $($found.Count)" }
  return $found[0]
}

function Get-Url([string] $Url) {
  return Invoke-WebRequest -Uri $Url -SkipHttpErrorCheck -MaximumRedirection 0 -Headers @{ 'Cache-Control' = 'no-cache' }
}

function Copy-ToBucket([string[]] $Files) {
  $arguments = @('storage', 'cp') + $Files + @($destination)
  if ($Account) { $arguments += @('--account', $Account) }
  $output = & gcloud @arguments 2>&1
  $copyExit = $LASTEXITCODE
  $output | ForEach-Object { Write-Host (Hide "$_") }
  if ($copyExit -ne 0) { Fail "gcloud storage cp failed with exit code $copyExit" }
}

Write-Step "Reading $SourceDirectory"
$feedFile = Get-Single 'releases.json' 'feed'
$feed = Get-Content -LiteralPath $feedFile.FullName -Raw | ConvertFrom-Json
$releases = @($feed.releases)
if ($releases.Count -eq 0) { Fail 'releases.json lists no release' }
$newest = $releases | Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
$feedUrl = "$BaseUrl/releases.json"

Write-Step 'Checking the files agree'
# The exe holds the feed URL as an ASCII string literal (embedded! of winui-svelte-setup);
# Latin-1 maps each byte to one character, so the search is a plain Contains
$setupFiles = @()
foreach ($setupName in @('cyber-journeys-setup.exe', "cyber-journeys-$($newest.version).exe")) {
  $setupPath = Join-Path $SourceDirectory $setupName
  if (-not (Test-Path -LiteralPath $setupPath)) { Fail "$setupName is missing" }
  $isFeedInSetup = [Text.Encoding]::Latin1.GetString([IO.File]::ReadAllBytes($setupPath)).Contains($feedUrl)
  if (-not $isFeedInSetup) { Fail "$setupName does not name $feedUrl (built without a base URL?)" }
  $setupFiles += $setupPath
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

Get-ChildItem -LiteralPath $SourceDirectory -File | ForEach-Object { Write-Host ('{0,-48} {1,10:N0} bytes' -f $_.Name, $_.Length) }

if ($CheckOnly) {
  Write-Host "`nChecked; nothing uploaded (-CheckOnly)"
  return
}

Write-Step "Uploading to $destination"
Copy-ToBucket (@($zips | ForEach-Object { $_.FullName }) + $setupFiles)
Copy-ToBucket @($feedFile.FullName)

Write-Step 'Verifying the live feed'
function Test-Live {
  $response = Get-Url $feedUrl
  if ($response.StatusCode -ne 200) { return "releases.json returned $($response.StatusCode)" }
  $contentType = "$($response.Headers['Content-Type'])"
  if (-not $contentType.StartsWith('application/json')) { return "releases.json Content-Type is '$contentType'" }
  $liveNewest = @(($response.Content | ConvertFrom-Json).releases) | Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
  if ($liveNewest.version -ne $newest.version) { return "live newest version is $($liveNewest.version), expected $($newest.version)" }
  $zip = Invoke-WebRequest -Uri "$BaseUrl/$($newest.file)" -Method Head -SkipHttpErrorCheck
  if ($zip.StatusCode -ne 200) { return "zip returned $($zip.StatusCode)" }
  if ([long]"$($zip.Headers['Content-Length'])" -ne $newestZip.Length) { return 'zip size differs from the local file' }
  $part = Invoke-WebRequest -Uri "$BaseUrl/$($newest.file)" -SkipHttpErrorCheck -Headers @{ Range = 'bytes=0-0' }
  if ($part.StatusCode -ne 206) { return "a Range request on the zip returned $($part.StatusCode), expected 206" }
  foreach ($closed in @("$serviceUrl/", "$serviceUrl/$Token/", "$BaseUrl/")) {
    $status = (Get-Url $closed).StatusCode
    if ($status -ne 404) { return "$(Hide $closed) returned $status, expected 404" }
  }
  return $null
}
$problem = 'not checked'
foreach ($attempt in 1..$liveAttempts) {
  $problem = Test-Live
  if (-not $problem) { break }
  Write-Host "attempt $attempt`: $problem"
  Start-Sleep -Seconds 10
}
if ($problem) { Fail "Live check failed: $problem" }
Write-Host "ok: $($newest.version) is live; everything else answers 404"
