param(
    [Parameter(Mandatory = $true)][string] $PromptFile,
    [Parameter(Mandatory = $true)][string] $Repo,
    [Parameter(Mandatory = $true)][string[]] $AllowPath,
    [string] $EvidenceDir = (Join-Path $env:TEMP 'unified-studio-vibe-coder'),
    [string] $Model = 'zai-glm-5-3-flash',
    [int] $MaxTurns = 40,
    [int] $TimeLimitSeconds = 1800,
    [int] $MaxPrice = 0,
    [switch] $AllowNoChanges
)

# Write-capable coder adapter for the Mistral Vibe CLI.
#
# The NCM bridge (scripts/mistral-audit.ps1) is deliberately read-only. When the
# Mistral API is depleted but the Vibe CLI subscription has quota, the primary
# coder runs here instead: a headless Vibe session with file and shell tools,
# a clean-start requirement, an explicit path allowlist, and a receipt outside
# the checkout. The model alias is a Vibe alias, not an OpenCode provider/model
# ID. `zai-glm-5-3-flash` is the Mistral-hosted GLM 5.3 Flash.
#
# The adapter never edits files itself. Vibe does the work; the adapter records
# the session, and fails when the result is incomplete, the observed model is
# not the requested one, the worktree was dirty before the run, no path changed
# (unless -AllowNoChanges), or a changed path falls outside -AllowPath.

$ErrorActionPreference = 'Stop'

function Resolve-Existing([string] $path, [string] $label) {
    if (-not (Test-Path -LiteralPath $path)) { throw "$label does not exist: $path" }
    return (Resolve-Path -LiteralPath $path).Path
}

function Get-Porcelain([string] $repoPath) {
    $lines = @(& git -C $repoPath status --porcelain -uall)
    if ($LASTEXITCODE -ne 0) { throw "git status failed in $repoPath" }
    return @($lines | Where-Object { $_ -ne '' })
}

function Get-ChangedPath([string] $line) {
    if ($line.Length -lt 4) { return '' }
    $p = $line.Substring(3)
    if ($p -match ' -> ') { $p = ($p -split ' -> ')[-1] }
    return (($p.Trim() -replace '^"|"$', '') -replace '\\', '/')
}

function Test-AllowedPath([string] $path, [string[]] $globs) {
    foreach ($glob in $globs) {
        $rx = [regex]::Escape(($glob -replace '\\', '/'))
        $rx = $rx.Replace('\*\*', '.*').Replace('\*', '[^/]*').Replace('\?', '[^/]')
        if ([regex]::IsMatch($path, "^$rx$")) { return $true }
    }
    return $false
}

$repoPath = Resolve-Existing $Repo 'Repo'
$promptPath = Resolve-Existing $PromptFile 'PromptFile'
if (-not (Test-Path -LiteralPath (Join-Path $repoPath '.git'))) { throw "Repo is not a Git checkout: $repoPath" }
$promptInsideRepo = $promptPath.StartsWith($repoPath + [IO.Path]::DirectorySeparatorChar)
if ($promptInsideRepo) { throw 'The prompt file must stay outside the checkout so it cannot dirty the scope check' }

$evidencePath = [IO.Path]::GetFullPath($EvidenceDir)
if ($evidencePath.StartsWith($repoPath + [IO.Path]::DirectorySeparatorChar)) {
    throw 'The evidence directory must stay outside the checkout'
}
New-Item -ItemType Directory -Force -Path $evidencePath | Out-Null

$vibe = if ($env:MISTRAL_VIBE_CLI_PATH) {
    (Resolve-Existing $env:MISTRAL_VIBE_CLI_PATH 'MISTRAL_VIBE_CLI_PATH')
} else {
    $command = Get-Command vibe -ErrorAction SilentlyContinue
    if (-not $command) { throw 'Mistral Vibe CLI was not found on PATH and MISTRAL_VIBE_CLI_PATH is unset' }
    $command.Source
}

$preStatus = Get-Porcelain $repoPath
if ($preStatus.Count -gt 0) {
    throw "The coder requires a clean checkout; observed:`n$($preStatus -join "`n")"
}
$headBefore = (& git -C $repoPath rev-parse HEAD).Trim()

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$stdoutPath = Join-Path $evidencePath "vibe-coder-$stamp.stdout.json"
$stderrPath = Join-Path $evidencePath "vibe-coder-$stamp.stderr.log"
$receiptPath = Join-Path $evidencePath "vibe-coder-$stamp.receipt.json"
$exportDir = Join-Path $evidencePath "vibe-coder-$stamp.export"
New-Item -ItemType Directory -Force -Path $exportDir | Out-Null

$arguments = @(
    '--workdir', $repoPath,
    '--agent', 'default',
    '--auto-approve',
    '--enabled-tools', 'read_file',
    '--enabled-tools', 'write_file',
    '--enabled-tools', 'edit',
    '--enabled-tools', 'grep',
    '--enabled-tools', 'bash',
    '--enabled-tools', 'powershell',
    '--output', 'json',
    '--output-dir', $exportDir,
    '--max-turns', "$MaxTurns",
    '--time-limit', "$TimeLimitSeconds",
    '--model', $Model,
    '--prompt-file', $promptPath
)
if ($MaxPrice -gt 0) { $arguments += @('--max-price', "$MaxPrice") }

$started = Get-Date
$quotedArguments = ($arguments | ForEach-Object { '"' + ($_ -replace '"', '\"') + '"' }) -join ' '
$process = Start-Process -FilePath $vibe -ArgumentList $quotedArguments -WorkingDirectory $repoPath `
    -NoNewWindow -Wait -PassThru -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
$code = $process.ExitCode
$elapsed = [Math]::Round(((Get-Date) - $started).TotalSeconds, 2)
$stdoutText = if (Test-Path -LiteralPath $stdoutPath) { [IO.File]::ReadAllText($stdoutPath, [Text.Encoding]::UTF8) } else { '' }
Set-Content -LiteralPath $stdoutPath -Value $stdoutText.TrimEnd() -Encoding utf8

$export = $null
$exportPath = Join-Path $exportDir 'export.json'
if (Test-Path -LiteralPath $exportPath) {
    try { $export = [IO.File]::ReadAllText($exportPath, [Text.Encoding]::UTF8) | ConvertFrom-Json } catch { $export = $null }
}
$observedAlias = if ($export) { $export.config.active_model } else { $null }
$outcome = if ($export) { $export.outcome } else { $null }

$postStatus = Get-Porcelain $repoPath
$changedPaths = @($postStatus | ForEach-Object { Get-ChangedPath $_ } | Where-Object { $_ } | Sort-Object -Unique)
$violations = @($changedPaths | Where-Object { -not (Test-AllowedPath $_ $AllowPath) })
$headAfter = (& git -C $repoPath rev-parse HEAD).Trim()

$problems = @()
if ($code -ne 0) { $problems += "vibe exit $code" }
if ($outcome -ne 'finished') { $problems += "outcome $outcome" }
if ($observedAlias -ne $Model) { $problems += "observed model alias $observedAlias (requested $Model)" }
if ($violations.Count -gt 0) { $problems += "changed paths outside the allowlist: $($violations -join ', ')" }
if ($changedPaths.Count -eq 0 -and -not $AllowNoChanges) { $problems += 'no path changed' }

$receipt = [ordered]@{
    cli = $vibe
    requested_model = $Model
    observed_model = $observedAlias
    repo = $repoPath
    head_before = $headBefore
    head_after = $headAfter
    outcome = $outcome
    returncode = $code
    elapsed_s = $elapsed
    session_id = if ($export) { $export.session_id } else { $null }
    usage = if ($export) { $export.usage } else { $null }
    cost_usd = if ($export) { $export.cost_usd } else { $null }
    allow_paths = @($AllowPath)
    changed_paths = @($changedPaths)
    violations = @($violations)
    stdout = $stdoutPath
    stderr = $stderrPath
    export = $exportPath
    stdout_sha256 = (Get-FileHash -LiteralPath $stdoutPath -Algorithm SHA256).Hash.ToLower()
    export_sha256 = if (Test-Path -LiteralPath $exportPath) { (Get-FileHash -LiteralPath $exportPath -Algorithm SHA256).Hash.ToLower() } else { $null }
    ok = ($problems.Count -eq 0)
    problems = @($problems)
}
$receipt | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $receiptPath -Encoding utf8

Write-Output "receipt:  $receiptPath"
Write-Output "stdout:   $stdoutPath"
Write-Output "model:    $observedAlias (requested $Model)"
Write-Output "outcome:  $outcome, exit $code, $elapsed s"
Write-Output "changed:  $($changedPaths.Count) path(s)"
if ($changedPaths.Count -gt 0) { $changedPaths | ForEach-Object { Write-Output "  $_" } }
if ($problems.Count -gt 0) {
    Write-Output ("FAILED: " + ($problems -join '; '))
    exit 1
}
Write-Output 'coder:    ok'
