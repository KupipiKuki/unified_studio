param(
    [string] $OpenCode = 'opencode'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Push-Location -LiteralPath $root
try {
    $config = Get-Content -LiteralPath 'opencode.json' -Raw | ConvertFrom-Json
    $models = @(& $OpenCode models)
    if ($LASTEXITCODE -ne 0) {
        throw 'OpenCode could not load the model catalog. Use the CLI version that matches your session environment.'
    }

    $availableIds = @($models | ForEach-Object { $_.Trim() })
    $missing = @()
    foreach ($agent in $config.agents.PSObject.Properties) {
        $model = ($agent.Value.model -split '#', 2)[0]
        if ($model -in $availableIds) {
            Write-Output "$($agent.Name) -> $model"
        } else {
            $missing += "$($agent.Name) -> $model"
        }
    }
    if ($missing.Count -gt 0) {
        throw ("Configured model IDs missing from this OpenCode catalog:`n" + ($missing -join "`n"))
    }
} finally {
    Pop-Location
}
