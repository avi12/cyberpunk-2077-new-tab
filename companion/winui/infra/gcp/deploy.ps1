<#
.SYNOPSIS
  Checks, stages and deploys one app's standalone MSIX feed to its Hosting site

.DESCRIPTION
  Reads the files the package script wrote (msix, cer, Install-*.ps1, the
  appinstaller), refuses to publish when they disagree, stages
  public/<token>/<app>/ and deploys it with firebase-tools, then fetches the
  live appinstaller and verifies it

  Checks before the deploy (any failure stops it):
    - the appinstaller's own Uri and the msix Uri sit under this feed's URL
      (catches a build made without -BaseUrl)
    - the msix manifest, the appinstaller MainPackage and the .cer agree on
      name, version and publisher; the msix is signed by that very certificate
    - the live appinstaller, when there is one, has the same name and
      publisher (a changed publisher breaks App Installer updates for every
      installed copy) and a lower version (-AllowDowngrade for a re-deploy)

  The token never appears in the output: it is replaced by *** everywhere

.EXAMPLE
  pwsh deploy.ps1 -App anystt -Site anystt-avi12-updates -Token <32 hex> `
    -ProjectId anystt-avi12 -SourceDirectory winui/dist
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
Add-Type -AssemblyName System.IO.Compression.FileSystem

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

function Get-MsixManifest([string] $Path) {
  $zip = [IO.Compression.ZipFile]::OpenRead($Path)
  try {
    $entry = $zip.GetEntry('AppxManifest.xml')
    if (-not $entry) { Fail "$Path has no AppxManifest.xml" }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { return [xml]$reader.ReadToEnd() } finally { $reader.Dispose() }
  } finally { $zip.Dispose() }
}

function Get-Url([string] $Url) {
  return Invoke-WebRequest -Uri $Url -SkipHttpErrorCheck -MaximumRedirection 0 -Headers @{ 'Cache-Control' = 'no-cache' }
}

Write-Step "Reading $SourceDirectory"
$appInstallerFile = Get-Single '*.appinstaller' 'appinstaller'
$certificateFile = Get-Single '*.cer' 'certificate'
$scriptFile = Get-Single 'Install-*.ps1' 'install script'
$appInstaller = ([xml](Get-Content -LiteralPath $appInstallerFile.FullName -Raw)).AppInstaller
$main = $appInstaller.MainPackage
$msixName = [Uri]::new($main.Uri).Segments[-1]
$msixFile = Get-Item -LiteralPath (Join-Path $SourceDirectory $msixName)

Write-Step 'Checking the files agree'
$expectedFeed = "$baseUrl/"
if (-not $appInstaller.Uri.StartsWith($expectedFeed)) { Fail "appinstaller Uri '$($appInstaller.Uri)' is not under $expectedFeed (built without -BaseUrl?)" }
if (-not $main.Uri.StartsWith($expectedFeed)) { Fail "MainPackage Uri '$($main.Uri)' is not under $expectedFeed" }
if ($appInstaller.Uri -ne "$baseUrl/$($appInstallerFile.Name)") { Fail "appinstaller Uri does not name its own file" }

$identity = (Get-MsixManifest $msixFile.FullName).Package.Identity
$certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($certificateFile.FullName)
$signature = Get-AuthenticodeSignature -LiteralPath $msixFile.FullName
$isSignedByCertificate = $signature.SignerCertificate -and $signature.SignerCertificate.Thumbprint -eq $certificate.Thumbprint
if (-not $isSignedByCertificate) { Fail "$msixName is not signed by $($certificateFile.Name) (signature: $($signature.Status))" }
if ($identity.Name -ne $main.Name) { Fail "Name differs: msix '$($identity.Name)', appinstaller '$($main.Name)'" }
if ($identity.Version -ne $main.Version) { Fail "Version differs: msix '$($identity.Version)', appinstaller '$($main.Version)'" }
if ($appInstaller.Version -ne $main.Version) { Fail "AppInstaller Version '$($appInstaller.Version)' differs from MainPackage '$($main.Version)'" }
if ($identity.Publisher -ne $main.Publisher) { Fail "Publisher differs: msix '$($identity.Publisher)', appinstaller '$($main.Publisher)'" }
if ($identity.Publisher -ne $certificate.Subject) { Fail "Publisher '$($identity.Publisher)' is not the certificate subject '$($certificate.Subject)'" }
Write-Host "ok: $($identity.Name) $($identity.Version), publisher $($identity.Publisher), signed by $($certificate.Thumbprint)"

Write-Step 'Comparing with the live feed'
$live = Get-Url "$baseUrl/$($appInstallerFile.Name)"
if ($live.StatusCode -eq 200) {
  $liveMain = ([xml]$live.Content).AppInstaller.MainPackage
  if ($liveMain.Name -ne $identity.Name) { Fail "Live package name is '$($liveMain.Name)', this build is '$($identity.Name)'" }
  if ($liveMain.Publisher -ne $identity.Publisher) {
    Fail "Live publisher is '$($liveMain.Publisher)', this build is '$($identity.Publisher)': installed copies would stop updating"
  }
  $isNotNewer = [version]$identity.Version -le [version]$liveMain.Version
  if ($isNotNewer -and -not $AllowDowngrade) {
    Fail "Live version is $($liveMain.Version); this build is $($identity.Version). Bump the version (App Installer never installs a lower one), or pass -AllowDowngrade to re-deploy"
  }
  Write-Host "ok: live $($liveMain.Version) -> $($identity.Version)"
} else {
  Write-Host "no live appinstaller (status $($live.StatusCode)): first release, nothing to compare"
}

Write-Step 'Staging'
if (Test-Path $StageDirectory) { Remove-Item -LiteralPath $StageDirectory -Recurse -Force }
$feedDirectory = Join-Path $StageDirectory "public\$Token\$App"
New-Item -ItemType Directory -Force $feedDirectory | Out-Null
$toCopy = @($msixFile, $certificateFile, $scriptFile, $appInstallerFile) +
  @(Get-ChildItem -LiteralPath $SourceDirectory -File -Filter 'Microsoft.WindowsAppRuntime*.msix')
foreach ($file in $toCopy) { Copy-Item -LiteralPath $file.FullName -Destination $feedDirectory }
$sha256 = (Get-FileHash -LiteralPath $msixFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
[ordered]@{
  app = $App
  version = $identity.Version
  msix = $msixName
  sha256 = $sha256
  publisher = $identity.Publisher
  publishedAt = (Get-Date).ToUniversalTime().ToString('o')
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $feedDirectory 'latest.json') -Encoding UTF8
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
  $response = Get-Url "$baseUrl/$($appInstallerFile.Name)"
  if ($response.StatusCode -ne 200) { return "appinstaller returned $($response.StatusCode)" }
  $contentType = "$($response.Headers['Content-Type'])"
  if (-not $contentType.StartsWith('application/appinstaller')) { return "appinstaller Content-Type is '$contentType'" }
  $liveMain = ([xml]$response.Content).AppInstaller.MainPackage
  if ($liveMain.Version -ne $identity.Version) { return "live Version is $($liveMain.Version), expected $($identity.Version)" }
  if ($liveMain.Uri -ne "$baseUrl/$msixName") { return "live MainPackage Uri is not the msix just deployed" }
  $msix = Invoke-WebRequest -Uri "$baseUrl/$msixName" -Method Head -SkipHttpErrorCheck
  if ($msix.StatusCode -ne 200) { return "msix returned $($msix.StatusCode)" }
  if ([long]"$($msix.Headers['Content-Length'])" -ne $msixFile.Length) { return 'msix size differs from the local file' }
  if ("$($msix.Headers['Content-Type'])" -notlike 'application/msix*') { return "msix Content-Type is '$($msix.Headers['Content-Type'])'" }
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
Write-Host "ok: $($identity.Name) $($identity.Version) is live; everything else answers 404"
