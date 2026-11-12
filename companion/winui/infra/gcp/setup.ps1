<#
.SYNOPSIS
  One-time Google Cloud setup for the standalone update feed

.DESCRIPTION
  Per run: one Cloud Storage bucket that holds the feed, one Cloud Run service
  (a tiny static server, infra/gcp/server) that serves the bucket under the
  unlisted token path, a runtime service account that may read the bucket, a
  publisher service account that may write it, and one Workload Identity pool
  and provider that trusts only tag pushes of ONE GitHub repository

  A release is an upload to the bucket (deploy.ps1): the service reads the
  bucket as a mounted volume, so a release needs no redeploy. Cloud Run serves
  from one region (-Region) with no CDN in front; every download comes from
  there

  Idempotent: it creates only what is missing and never deletes or changes a
  resource that exists for something else (the project also hosts the
  extension; only the named bucket, service, service accounts and pool are
  touched). Every gcloud call names -Account; the account that happens to be
  active is never used. Needs an account that may create IAM and Cloud Run
  resources; it never runs from CI. -WhatIf prints every command and runs none
  of them (it does not even probe, so it works with no account at all)

  Needs `gcloud auth login` for -Account first

  The token is the unlisted path segment (32 hex). Google Cloud keeps it only as
  the service's UPDATE_TOKEN variable: a first run makes a new one, a re-run
  with -Token deploys the service again with that token, and a re-run with no
  -Token leaves an existing service as it is

.EXAMPLE
  pwsh infra/gcp/setup.ps1 -WhatIf
  pwsh infra/gcp/setup.ps1
  pwsh infra/gcp/setup.ps1 -Token <existing 32 hex>
#>
[CmdletBinding(SupportsShouldProcess)]
param(
  [string] $ProjectId = 'cyberpunk-2077-new-tab',
  [string] $DisplayName = 'Cyberpunk 2077 New Tab',
  [string] $Account = 'avi6106@gmail.com',
  [string] $Region = 'me-west1',
  [string] $Service = 'cyber-journeys-updates',
  [string] $Bucket = 'cyberpunk-2077-new-tab-journeys-updates',
  [string] $GithubOwner = 'avi12',
  [string] $Repository = 'cyberpunk-journeys',
  [ValidatePattern('^([0-9a-f]{32})?$')] [string] $Token = ''
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$publisherName = 'release-publisher'
$runtimeName = 'journeys-updates-server'
$poolId = 'github-releases'
$providerId = 'github'
$issuer = 'https://token.actions.githubusercontent.com'
$volumeName = 'feed'
$volumePath = '/feed'

# The repository decides the app: its folder in the feed URL
$appOfRepository = @{ 'cyberpunk-journeys' = 'journeys' }
if (-not $appOfRepository.ContainsKey($Repository)) {
  throw "Unknown repository '$Repository'; known: $($appOfRepository.Keys -join ', ')"
}
$app = $appOfRepository[$Repository]

$apis = @(
  'run.googleapis.com', 'artifactregistry.googleapis.com', 'cloudbuild.googleapis.com',
  'storage.googleapis.com', 'iam.googleapis.com', 'iamcredentials.googleapis.com',
  'sts.googleapis.com', 'serviceusage.googleapis.com', 'cloudresourcemanager.googleapis.com'
)

function Format-Command {
  param([string] $Tool, [string[]] $Arguments)
  $quoted = foreach ($argument in $Arguments) {
    $shown = if ($Token) { $argument.Replace($Token, '***') } else { $argument }
    if ($shown -match '[\s''"&|;()]') { "'" + ($shown -replace "'", "''") + "'" } else { $shown }
  }
  return "$Tool $($quoted -join ' ')"
}

# Every gcloud call names the account: the active one belongs to another project
function Get-Arguments {
  param([string] $Tool, [string[]] $Arguments)
  if ($Tool -eq 'gcloud') { return $Arguments + @('--account', $Account) }
  return $Arguments
}

# Runs a command that changes something; under -WhatIf prints it instead
function Invoke-Change {
  param([string] $Tool, [string[]] $Arguments)
  $all = Get-Arguments $Tool $Arguments
  if ($WhatIfPreference) {
    Write-Host "WHATIF  $(Format-Command $Tool $all)"
    return
  }
  & $Tool @all
  if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE" }
}

# Read-only probe: true when the command succeeds; always false under -WhatIf
function Test-Exists {
  param([string] $Tool, [string[]] $Arguments)
  if ($WhatIfPreference) { return $false }
  $all = Get-Arguments $Tool $Arguments
  & $Tool @all *> $null
  return $LASTEXITCODE -eq 0
}

# Read-only query: the trimmed output, or the placeholder under -WhatIf
function Get-Value {
  param([string[]] $Arguments, [string] $Placeholder)
  if ($WhatIfPreference) { return $Placeholder }
  $all = Get-Arguments gcloud $Arguments
  $value = (& gcloud @all).Trim()
  if ($LASTEXITCODE -ne 0) { throw "gcloud failed with exit code $LASTEXITCODE" }
  return $value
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

Write-Step "Bucket gs://$Bucket"
$bucketExists = Test-Exists gcloud @('storage', 'buckets', 'describe', "gs://$Bucket", '--project', $ProjectId)
if ($bucketExists) {
  Write-Host "exists: gs://$Bucket"
} else {
  Invoke-Change gcloud @(
    'storage', 'buckets', 'create', "gs://$Bucket", '--project', $ProjectId, '--location', $Region,
    '--uniform-bucket-level-access', '--public-access-prevention'
  )
}

Write-Step 'Runtime service account (reads the bucket)'
$runtimeAccount = "$runtimeName@$ProjectId.iam.gserviceaccount.com"
$runtimeExists = Test-Exists gcloud @('iam', 'service-accounts', 'describe', $runtimeAccount, '--project', $ProjectId)
if ($runtimeExists) {
  Write-Host "exists: $runtimeAccount"
} else {
  Invoke-Change gcloud @(
    'iam', 'service-accounts', 'create', $runtimeName,
    '--project', $ProjectId, '--display-name', 'Serves the standalone update feed'
  )
}
Invoke-Change gcloud @(
  'storage', 'buckets', 'add-iam-policy-binding', "gs://$Bucket",
  '--member', "serviceAccount:$runtimeAccount", '--role', 'roles/storage.objectViewer'
)

# The role is on the bucket, not the project: the account cannot touch the
# extension's other buckets. The workflow only uploads, so it holds no Cloud
# Run role
Write-Step 'Publisher service account (writes the bucket)'
$publisherAccount = "$publisherName@$ProjectId.iam.gserviceaccount.com"
$publisherExists = Test-Exists gcloud @('iam', 'service-accounts', 'describe', $publisherAccount, '--project', $ProjectId)
if ($publisherExists) {
  Write-Host "exists: $publisherAccount"
} else {
  Invoke-Change gcloud @(
    'iam', 'service-accounts', 'create', $publisherName,
    '--project', $ProjectId, '--display-name', 'Publishes standalone releases to the feed bucket'
  )
}
Invoke-Change gcloud @(
  'storage', 'buckets', 'add-iam-policy-binding', "gs://$Bucket",
  '--member', "serviceAccount:$publisherAccount", '--role', 'roles/storage.objectAdmin'
)

Write-Step 'Workload Identity pool and GitHub provider'
$projectNumber = Get-Value @('projects', 'describe', $ProjectId, '--format', 'value(projectNumber)') 'PROJECT_NUMBER'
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

Write-Step 'Let the repository impersonate the publisher'
$poolName = "projects/$projectNumber/locations/global/workloadIdentityPools/$poolId"
Invoke-Change gcloud @(
  'iam', 'service-accounts', 'add-iam-policy-binding', $publisherAccount, '--project', $ProjectId,
  '--role', 'roles/iam.workloadIdentityUser',
  '--member', "principalSet://iam.googleapis.com/$poolName/attribute.repository/$GithubOwner/$Repository",
  '--condition', 'None', '--quiet'
)

Write-Step "Cloud Run service $Service ($Region)"
$serviceExists = Test-Exists gcloud @('run', 'services', 'describe', $Service, '--project', $ProjectId, '--region', $Region)
if (-not $Token -and -not $serviceExists) {
  $bytes = [byte[]]::new(16)
  [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $Token = [Convert]::ToHexStringLower($bytes)
  $tokenNote = 'NEW token, shown only now; pass -Token on a re-run to keep it'
} elseif ($Token) {
  $tokenNote = 'the token the service runs with'
} else {
  $tokenNote = 'not shown: the service exists and keeps its token; pass -Token to deploy it again'
}
if ($Token) {
  # The one deploy: the bucket is mounted read-only at $volumePath, the server
  # reads UPDATE_TOKEN, and a release afterwards is only an upload
  Invoke-Change gcloud @(
    'run', 'deploy', $Service, '--source', (Join-Path $PSScriptRoot 'server'),
    '--project', $ProjectId, '--region', $Region, '--service-account', $runtimeAccount,
    '--allow-unauthenticated', '--min-instances', '0', '--max-instances', '2',
    '--execution-environment', 'gen2', '--set-env-vars', "UPDATE_TOKEN=$Token",
    '--add-volume', "name=$volumeName,type=cloud-storage,bucket=$Bucket,readonly=true,mount-options=implicit-dirs",
    '--add-volume-mount', "volume=$volumeName,mount-path=$volumePath", '--quiet'
  )
} else {
  Write-Host "exists: $Service (left as it is)"
}

$serviceUrlArguments = @('run', 'services', 'describe', $Service, '--project', $ProjectId, '--region', $Region, '--format', 'value(status.url)')
$serviceUrl = Get-Value $serviceUrlArguments 'SERVICE_URL (printed by the deploy; read it with the command below)'

Write-Host "`n================ Store these in $GithubOwner/$Repository ================" -ForegroundColor Green
Write-Host '(Settings, Secrets and variables, Actions)'
Write-Host "Token ($tokenNote)"
Write-Host '  Variables'
Write-Host "    GCP_PROJECT_ID                 $ProjectId"
Write-Host "    GCP_WORKLOAD_IDENTITY_PROVIDER $poolName/providers/$providerId"
Write-Host "    GCP_SERVICE_ACCOUNT            $publisherAccount"
Write-Host "    UPDATE_BUCKET                  $Bucket"
Write-Host "    UPDATE_SERVICE_URL             $serviceUrl"
if ($Token) { Write-Host "    UPDATE_TOKEN                   $Token" }
Write-Host '  Secrets: none, the release is not signed'
Write-Host "  Feed URL: $serviceUrl/<token>/$app/"
Write-Host "  Read the service URL again with: $(Format-Command gcloud (Get-Arguments gcloud $serviceUrlArguments))"
Write-Host "`nUPDATE_TOKEN is a variable, not a secret, so the workflow masks it by hand" -ForegroundColor Yellow
