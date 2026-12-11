$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'KodVnedreniya'
$file = Join-Path $directory 'aistudio.dpapi'
$project = Join-Path $PSScriptRoot '..\.local'
$secure = Read-Host -AsSecureString 'Yandex AI Studio API key (hidden)'
$headers = @{ Authorization = 'Api-Key ' + [Net.NetworkCredential]::new('', $secure).Password }
$base = 'https://ai.api.cloud.yandex.net/v1/'
$models = Invoke-RestMethod -Uri ($base+'models') -Headers $headers -MaximumRedirection 0 -TimeoutSec 20
$deepseek = $models.data | Where-Object { $_.id -match '^gpt://[a-z0-9]{20}/deepseek-v4\.1-flash(/|$)' } | Select-Object -First 1
if (-not $deepseek) { throw 'DeepSeek is unavailable. No settings were changed.' }
$folder = ($deepseek.id -split '/')[2]
$headers['OpenAI-Project'] = $folder
$items = (Invoke-RestMethod -Uri ($base+'skills') -Headers $headers -MaximumRedirection 0 -TimeoutSec 20).data
$skills = @{}
foreach ($name in @('brief-interview','service-routing','acrkk-match','pilot-brief')) {
    $item = @($items | Where-Object { $_.name -eq $name })
    if ($item.Count -ne 1) { throw "Expected one $name. Check the skills in AI Studio." }
    $skills[$name] = @{ id = $item[0].id; version = [string]$item[0].default_version }
}
[void](New-Item -ItemType Directory -Force -Path $directory)
[void](New-Item -ItemType Directory -Force -Path $project)
Set-Content -LiteralPath $file -Value (ConvertFrom-SecureString $secure) -Encoding Ascii -NoNewline
$config = @{folder=$folder; skills=$skills} | ConvertTo-Json -Depth 4
Set-Content -LiteralPath (Join-Path $project 'ai-studio.json') -Value $config -Encoding Ascii
Write-Output 'Connected. Restart the local server to use the new key.'
