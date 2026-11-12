/** The files beside the standalone `.msix`: the App Installer file and the script that trusts and installs it */
import { escapeXml } from "../package/manifest.ts";

export const DEFAULT_BASE_URL = "https://github.com/avi12/cyberpunk-2077-new-tab/releases/latest/download";
export const APP_INSTALLER_NAME = "cyber-journeys.appinstaller";
export const INSTALL_SCRIPT_NAME = "Install-CyberJourneys.ps1";
const UPDATE_CHECK_HOURS = 12;
const APP_INSTALLER_NAMESPACE = "http://schemas.microsoft.com/appx/appinstaller/2018";

/** The `.appinstaller` a user opens to install and then receive updates; `baseUrl` is where the files are hosted */
export function buildAppInstaller({ baseUrl, name, publisher, version, msixName }: {
  baseUrl: string;
  name: string;
  publisher: string;
  version: string;
  msixName: string;
}) {
  const base = baseUrl.replace(/\/+$/u, "");
  return `<?xml version="1.0" encoding="utf-8"?>
<AppInstaller xmlns="${APP_INSTALLER_NAMESPACE}"
  Version="${escapeXml(version)}"
  Uri="${escapeXml(`${base}/${APP_INSTALLER_NAME}`)}">
  <MainPackage Name="${escapeXml(name)}"
    Publisher="${escapeXml(publisher)}"
    Version="${escapeXml(version)}"
    ProcessorArchitecture="x64"
    Uri="${escapeXml(`${base}/${msixName}`)}"/>
  <UpdateSettings>
    <OnLaunch HoursBetweenUpdateChecks="${UPDATE_CHECK_HOURS}"/>
  </UpdateSettings>
</AppInstaller>
`;
}

/** Trusts the certificate machine-wide (administrator only) and installs the sibling `.msix` */
export function buildInstallScript({ certificateName, msixName, alias }: {
  certificateName: string;
  msixName: string;
  alias: string;
}) {
  return `# Installs Cyber Journeys (standalone): trusts its certificate, then installs the package beside this script
# Run it from the folder that holds ${certificateName} and ${msixName}
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
$isAdministrator = $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) {
  Write-Host 'This script needs an administrator PowerShell: it adds a certificate to this computer'
  Write-Host 'Right-click PowerShell, choose Run as administrator, and run it again'
  exit 1
}

$certificate = Join-Path $PSScriptRoot '${certificateName}'
$package = Join-Path $PSScriptRoot '${msixName}'
Write-Host 'Cyber Journeys (standalone) is signed with its own certificate, not by Microsoft'
Write-Host "To install it, Windows must trust $certificate on this computer (Trusted People)"
$answer = Read-Host 'Trust the certificate and install? Type yes to continue'
if ($answer -ne 'yes') {
  Write-Host 'Nothing was changed'
  exit 1
}

Import-Certificate -FilePath $certificate -CertStoreLocation 'Cert:\\LocalMachine\\TrustedPeople' | Out-Null
Add-AppxPackage -Path $package
Write-Host 'Installed: open a new terminal, run ${alias} install, then ${alias} start'
`;
}
