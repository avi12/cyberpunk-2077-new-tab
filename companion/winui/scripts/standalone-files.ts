/** The script that installs the standalone build for the current user: no administrator, no certificate */
export const INSTALL_SCRIPT_NAME = "Install-CyberJourneys.ps1";

/** Downloads the newest release of the feed, unpacks it into `app-x.y.z` under the install root and registers it */
export function buildInstallScript({ feedUrl, launcherName }: {
  feedUrl: string;
  launcherName: string;
}) {
  return `# Installs Cyber Journeys for the current user: no administrator rights, no certificate
# It downloads the newest release from the update feed, unpacks it under %LOCALAPPDATA%Cyber Journeys,
# adds an entry to Settings, Apps (so Uninstall removes it again) and a Start menu shortcut, and connects Edge
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$feedUrl = '${feedUrl}'
$root = Join-Path $env:LOCALAPPDATA 'Cyber Journeys'
$feed = Invoke-RestMethod -Uri $feedUrl -Headers @{ 'Cache-Control' = 'no-cache' }
$release = $feed.releases | Sort-Object { [version]$_.version } -Descending | Select-Object -First 1
if (-not $release) { throw 'The update feed lists no release' }

$folder = Join-Path $root "app-$($release.version)"
$zip = Join-Path ([IO.Path]::GetTempPath()) $release.file
Invoke-WebRequest -Uri ([Uri]::new([Uri]$feedUrl, $release.file)).AbsoluteUri -OutFile $zip
try {
  $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne $release.sha256) { throw "The download hashes to $hash, expected $($release.sha256)" }
  if (Test-Path $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
  New-Item -ItemType Directory -Force $folder | Out-Null
  tar.exe -x -f $zip -C $folder
  if ($LASTEXITCODE -ne 0) { throw 'tar.exe could not unpack the download' }
} finally {
  Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
}

$launcher = Join-Path $root '${launcherName}'
Copy-Item -LiteralPath (Join-Path $folder '${launcherName}') -Destination $launcher -Force
& $launcher install
if ($LASTEXITCODE -ne 0) { throw 'The app could not connect to Edge' }
& $launcher start
Write-Host "Cyber Journeys $($release.version) is installed; remove it in Settings, Apps"
`;
}
