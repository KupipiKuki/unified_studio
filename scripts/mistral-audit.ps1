param(
    [Parameter(Mandatory = $true)][string] $PromptFile,
    [string] $EvidenceDir = (Join-Path $env:TEMP 'unified-studio-audit-bridge'),
    [string] $BridgeRoot = 'C:\Git\LLM_to_NCM_Platform\ncm_platform',
    [string] $VibeModel = 'mistral-large-4-0',
    [string] $VibeAgent = 'default',
    [int] $TimeoutSeconds = 600,
    [int] $MaxTurns = 12,
    [string] $Repo = ''
)

# Read-only Auditor adapter for the NCM Mistral Vibe bridge.
#
# The bridge lives outside this repository and owns Vibe invocation, the
# read-only tool policy, the deadline, and the post-session scope check. This
# adapter only supplies the Studio audit brief, requires a clean checkout so the
# audit cannot silently include uncommitted work, and writes the bridge receipt
# and the model's reply to an evidence directory outside the checkout.
#
# Vibe aliases differ from OpenCode provider/model IDs. The configured alias for
# Mistral Large 4 is `mistral-large-4-0`; change -VibeModel if Vibe's export
# reports a different alias.

$ErrorActionPreference = 'Stop'
if (-not $Repo) { $Repo = Split-Path -Parent $PSScriptRoot }
$repoPath = (Resolve-Path -LiteralPath $Repo).Path
$promptPath = (Resolve-Path -LiteralPath $PromptFile).Path
$bridgePath = (Resolve-Path -LiteralPath $BridgeRoot).Path

if (-not (Test-Path -LiteralPath (Join-Path $repoPath '.git'))) {
    throw "Repo is not a Git checkout: $repoPath"
}
$status = @(& git -C $repoPath status --porcelain)
if ($LASTEXITCODE -ne 0) { throw "git status failed in $repoPath" }
if ($status.Count -gt 0) {
    throw "Audit requires a clean checkout; observed:`n$($status -join "`n")"
}

New-Item -ItemType Directory -Force -Path $EvidenceDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$receiptPath = Join-Path $EvidenceDir "mistral-audit-$stamp.json"
$replyPath = Join-Path $EvidenceDir "mistral-audit-$stamp.md"

Push-Location -LiteralPath $bridgePath
try {
    $stdout = & python -m workflow.mistral_bridge dispatch `
        --agent ncm-auditor `
        --vibe-agent $VibeAgent `
        --model $VibeModel `
        --cwd $repoPath `
        --timeout $TimeoutSeconds `
        --max-turns $MaxTurns `
        --prompt-file $promptPath 2>&1
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}

$text = ($stdout | Out-String).Trim()
if (-not $text) { throw "Bridge returned no output (exit $code)" }
$receipt = $text | ConvertFrom-Json
$receipt | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $receiptPath -Encoding utf8
if ($receipt.parsed.text) {
    Set-Content -LiteralPath $replyPath -Value $receipt.parsed.text -Encoding utf8
}

$problems = @()
if ($code -ne 0) { $problems += "bridge exit $code" }
if (-not $receipt.ok) { $problems += 'bridge ok=false' }
if ($receipt.requested_model -ne $VibeModel) { $problems += "requested model $($receipt.requested_model)" }
if ($receipt.parsed.model_alias -ne $VibeModel) { $problems += "observed alias $($receipt.parsed.model_alias)" }
if (-not $receipt.scope_check.ok) { $problems += "scope check failed: $($receipt.scope_check.detail)" }

$hash = (Get-FileHash -LiteralPath $receiptPath -Algorithm SHA256).Hash
Write-Output "receipt: $receiptPath"
Write-Output "reply:   $replyPath"
Write-Output "sha256:  $hash"
Write-Output "model:   $($receipt.parsed.full_model) (alias $($receipt.parsed.model_alias))"
if ($problems.Count -gt 0) {
    Write-Error ("Audit bridge failed: " + ($problems -join '; '))
    exit 1
}
Write-Output 'audit:   ok'
