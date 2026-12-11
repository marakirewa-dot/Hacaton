$ErrorActionPreference = 'Stop'

$required = @('YC_CONTAINER_NAME', 'YC_IMAGE', 'YC_SERVICE_ACCOUNT_ID', 'YC_LOCKBOX_SECRET_ID', 'YC_LOCKBOX_VERSION_ID', 'YANDEX_FOLDER_ID')
foreach ($key in $required) {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($key))) {
        throw "Set $key"
    }
}

$revision = $env:REVISION
if ([string]::IsNullOrWhiteSpace($revision)) {
    $imageRef = ($env:YC_IMAGE -split '/')[-1]
    $revision = switch -CaseSensitive -Regex ($imageRef) {
        '@([^@]+)$' { $Matches[1]; break }
        ':latest$' { break }
        ':([^:]+)$' { $Matches[1]; break }
    }
}
if ([string]::IsNullOrWhiteSpace($revision) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    try {
        $commit = & git -C (Split-Path -Parent $PSScriptRoot) rev-parse --verify --quiet --short HEAD 2>$null
        if ($LASTEXITCODE -eq 0) { $revision = $commit }
    } catch {
        # An unresolved HEAD leaves the latest fallback below.
    }
}
if ([string]::IsNullOrWhiteSpace($revision)) {
    $revision = 'latest'
}

$gigachatScope = if ($env:GIGACHAT_SCOPE) { $env:GIGACHAT_SCOPE } else { 'GIGACHAT_API_PERS' }
$lockbox = "id=$($env:YC_LOCKBOX_SECRET_ID),version-id=$($env:YC_LOCKBOX_VERSION_ID)"
$environment = "YANDEX_FOLDER_ID=$($env:YANDEX_FOLDER_ID),GIGACHAT_SCOPE=$gigachatScope,REVISION=$revision"
$deployArgs = @(
    'serverless', 'container', 'revision', 'deploy',
    '--container-name', $env:YC_CONTAINER_NAME,
    '--image', $env:YC_IMAGE,
    '--service-account-id', $env:YC_SERVICE_ACCOUNT_ID,
    '--execution-timeout', '20s',
    '--concurrency', '16',
    '--memory', '256MB',
    '--environment', $environment,
    '--secret', "environment-variable=YANDEX_API_KEY,$lockbox,key=YANDEX_API_KEY",
    '--secret', "environment-variable=GIGACHAT_AUTH_KEY,$lockbox,key=GIGACHAT_AUTH_KEY"
)

& yc @deployArgs
if ($LASTEXITCODE -ne 0) { throw 'Yandex Cloud revision deployment failed.' }
& yc serverless container allow-unauthenticated-invoke $env:YC_CONTAINER_NAME
if ($LASTEXITCODE -ne 0) { throw 'Yandex Cloud public access setup failed.' }
& yc serverless container get $env:YC_CONTAINER_NAME
if ($LASTEXITCODE -ne 0) { throw 'Yandex Cloud container lookup failed.' }
