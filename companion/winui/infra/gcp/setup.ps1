<#
.SYNOPSIS
  One-time Google Cloud and Firebase setup for one app's standalone MSIX feed

.DESCRIPTION
  Per run: one Google Cloud project, one Hosting site, one service account, one
  Workload Identity pool and provider that trusts only tag pushes of ONE
  GitHub repository. Each app runs it for its own project

  Idempotent: it creates only what is missing and never deletes or changes a
  site, role binding or resource that exists for something else (the project may
  already host other things; only the named site, service account and pool are
  touched). Needs an account that may create projects and IAM resources; it
  never runs from CI. -WhatIf prints every command and runs none of them (it does
  not even probe, so it works with no account at all)

  Needs `gcloud auth login` and `firebase login` for the same account first

  The token is the unlisted path segment (32 hex). It is not stored in Google
  Cloud: pass -Token on a re-run to keep it, otherwise a new one is printed

  This file is identical in both repositories except the four defaults of
  ProjectId, DisplayName, Site and Repository

.EXAMPLE
  pwsh infra/gcp/setup.ps1 -WhatIf
  pwsh infra/gcp/setup.ps1 -Token <existing 32 hex>
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [string] $ProjectId = 'cyberpunk-2077-new-tab',
  [string] $DisplayName = 'Cyberpunk 2077 New Tab',
  [string] $Site = 'cyber-journeys-updates',
  [string] $GithubOwner = 'avi12',
  [string] $Repository = 'cyberpunk-journeys',
  [ValidatePattern('^([0-9a-f]{32})?$')] [string] $Token = ''
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$serviceAccountName = 'release-publisher'
$poolId = 'github-releases'
$providerId = 'github'
$issuer = 'https://token.actions.githubusercontent.com'

# The repository decides the app: its folder in the feed URL
$appOfRepository = @{ 'any-stt' = 'anystt'; 'cyberpunk-journeys' = 'journeys' }
if (-not $appOfRepository.ContainsKey($Repository)) {
  throw "Unknown repository '$Repository'; known: $($appOfRepository.Keys -join ', ')"
}
$app = $appOfRepository[$Repository]

# firebasehosting.admin deploys Hosting; serviceUsageConsumer lets firebase-tools
# call the project's APIs. Both are project-wide: Google cannot scope the role to
# one site, so the service account could also deploy to another site of the
# project; the pool condition below is what limits who can use it. A custom role
# with only the deploy permissions was left out: firebase-tools' permission list
# is not published as a contract
$roles = @('roles/firebasehosting.admin', 'roles/serviceusage.serviceUsageConsumer')
$apis = @(
  'firebasehosting.googleapis.com', 'iamcredentials.googleapis.com', 'sts.googleapis.com',
  'serviceusage.googleapis.com', 'iam.googleapis.com', 'cloudresourcemanager.googleapis.com',
  'firebase.googleapis.com'
)

function Format-Command {
  param([string] $Tool, [string[]] $Arguments)
  $quoted = foreach ($argument in $Arguments) {
    if ($argument -match '[\s''"&|]') { "'" + ($argument -replace "'", "''") + "'" } else { $argument }
  }
  return "$Tool $($quoted -join ' ')"
}

# Runs a command that changes something; under -WhatIf prints it instead
function Invoke-Change {
  param([string] $Tool, [string[]] $Arguments)
  if ($WhatIfPreference) {
    Write-Host "WHATIF  $(Format-Command $Tool $Arguments)"
    return
  }
  & $Tool @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE" }
}

# Read-only probe: true when the command succeeds; always false under -WhatIf
function Test-Exists {
  param([string] $Tool, [string[]] $Arguments)
  if ($WhatIfPreference) { return $false }
  & $Tool @Arguments *> $null
  return $LASTEXITCODE -eq 0
}

function Write-Step([string] $Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }

Write-Step "Project $ProjectId"
$projectExists = Test-Exists gcloud @('projects', 'describe', $ProjectId)
if ($projectExists) {
  Write-Host "exists: $ProjectId (left as it is)"
} else {
  Invoke-Change gcloud @('projects', 'create', $ProjectId, '--name', $DisplayName)
}

Write-Step 'APIs (enabling one that is on already changes nothing)'
Invoke-Change gcloud (@('services', 'enable') + $apis + @('--project', $ProjectId))

Write-Step 'Firebase on the project'
$firebaseExists = Test-Exists firebase @('apps:list', '--project', $ProjectId)
if ($firebaseExists) {
  Write-Host "exists: Firebase on $ProjectId"
} else {
  Invoke-Change firebase @('projects:addfirebase', $ProjectId)
}

# Since 2026-10-15 a new Firebase project gets no default Hosting site: create
# the site explicitly, before any deploy. A site that exists is not touched
Write-Step "Hosting site $Site"
$siteExists = Test-Exists firebase @('hosting:sites:get', $Site, '--project', $ProjectId)
if ($siteExists) {
  Write-Host "exists: $Site"
} else {
  Invoke-Change firebase @('hosting:sites:create', $Site, '--project', $ProjectId)
}

Write-Step 'Service account'
$serviceAccount = "$serviceAccountName@$ProjectId.iam.gserviceaccount.com"
$accountExists = Test-Exists gcloud @('iam', 'service-accounts', 'describe', $serviceAccount, '--project', $ProjectId)
if ($accountExists) {
  Write-Host "exists: $serviceAccount"
} else {
  Invoke-Change gcloud @(
    'iam', 'service-accounts', 'create', $serviceAccountName,
    '--project', $ProjectId, '--display-name', 'Publishes standalone MSIX releases to Hosting'
  )
}
foreach ($role in $roles) {
  Invoke-Change gcloud @(
    'projects', 'add-iam-policy-binding', $ProjectId,
    '--member', "serviceAccount:$serviceAccount", '--role', $role, '--condition', 'None', '--quiet'
  )
}

Write-Step 'Workload Identity pool and GitHub provider'
$projectNumber = if ($WhatIfPreference) { 'PROJECT_NUMBER' } else {
  (& gcloud projects describe $ProjectId --format 'value(projectNumber)').Trim()
}
$poolExists = Test-Exists gcloud @(
  'iam', 'workload-identity-pools', 'describe', $poolId, '--location', 'global', '--project', $ProjectId
)
if ($poolExists) {
  Write-Host "exists: pool $poolId"
} else {
  Invoke-Change gcloud @(
    'iam', 'workload-identity-pools', 'create', $poolId,
    '--location', 'global', '--project', $ProjectId, '--display-name', 'GitHub releases'
  )
}

# Only this repository, and only a tag push of v*: a branch run (including
# workflow_dispatch started from a branch) is refused by Google, not by the workflow
$condition = "assertion.repository == '$GithubOwner/$Repository' && assertion.ref.startsWith('refs/tags/v')"
$providerArguments = @(
  '--location', 'global', '--project', $ProjectId, '--workload-identity-pool', $poolId,
  '--issuer-uri', $issuer,
  '--attribute-mapping', 'google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref',
  '--attribute-condition', $condition
)
$providerExists = Test-Exists gcloud @(
  'iam', 'workload-identity-pools', 'providers', 'describe', $providerId,
  '--location', 'global', '--project', $ProjectId, '--workload-identity-pool', $poolId
)
$verb = if ($providerExists) { 'update-oidc' } else { 'create-oidc' }
Invoke-Change gcloud (@('iam', 'workload-identity-pools', 'providers', $verb, $providerId) + $providerArguments)

Write-Step 'Let the repository impersonate the service account'
$poolName = "projects/$projectNumber/locations/global/workloadIdentityPools/$poolId"
Invoke-Change gcloud @(
  'iam', 'service-accounts', 'add-iam-policy-binding', $serviceAccount, '--project', $ProjectId,
  '--role', 'roles/iam.workloadIdentityUser',
  '--member', "principalSet://iam.googleapis.com/$poolName/attribute.repository/$GithubOwner/$Repository",
  '--condition', 'None', '--quiet'
)

if (-not $Token) {
  $bytes = [byte[]]::new(16)
  [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $Token = [Convert]::ToHexStringLower($bytes)
  $tokenNote = 'NEW token, shown only now; pass -Token on a re-run to keep it'
} else {
  $tokenNote = 'the token you supplied'
}

Write-Host "`n================ Store these in $GithubOwner/$Repository ================" -ForegroundColor Green
Write-Host '(Settings, Secrets and variables, Actions)'
Write-Host "Token ($tokenNote)"
Write-Host '  Variables'
Write-Host "    GCP_PROJECT_ID                 $ProjectId"
Write-Host "    GCP_WORKLOAD_IDENTITY_PROVIDER $poolName/providers/$providerId"
Write-Host "    GCP_SERVICE_ACCOUNT            $serviceAccount"
Write-Host "    UPDATE_SITE                    $Site"
Write-Host "    UPDATE_TOKEN                   $Token"
Write-Host '  Secrets'
Write-Host '    STANDALONE_PFX_BASE64          base64 of the signing .pfx (see the docs)'
Write-Host '    STANDALONE_PFX_PASSWORD        its password'
Write-Host "  Feed URL: https://$Site.web.app/$Token/$app/"
Write-Host "`nUPDATE_TOKEN is a variable, not a secret, so the workflow masks it by hand" -ForegroundColor Yellow
