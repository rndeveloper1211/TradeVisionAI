param([switch]$Offline, [switch]$NetworkCheck)
if ($Offline -and $NetworkCheck) { throw 'Choose one diagnostic mode.' }
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = (Get-Command node.exe -CommandType Application).Source
$start.Arguments = 'node_modules/vite-node/vite-node.mjs scripts/verify-indmoney.ts'
if ($NetworkCheck) { $start.Arguments += ' -- --network-check' }
$start.WorkingDirectory = $root
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardInput = $true
$start.RedirectStandardOutput = $true
foreach ($name in 'NODE_DEBUG','NODE_DEBUG_NATIVE','NODE_OPTIONS','DEBUG','SSLKEYLOGFILE') {
    $start.EnvironmentVariables.Remove($name)
}
$child = $null
$secret = $null
$ptr = [IntPtr]::Zero
$bytes = $null
try {
    if (!$Offline -and !$NetworkCheck) {
        $secret = Read-Host 'Fresh INDmoney access token (masked, no Bearer prefix)' -AsSecureString
        if (!$secret.Length) { throw 'Token required' }
    }
    try {
        if ($secret) {
            $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
            $bytes = [byte[]]::new($secret.Length)
            for ($i = 0; $i -lt $secret.Length; $i++) {
                $value = [Runtime.InteropServices.Marshal]::ReadInt16($ptr, 2 * $i)
                if ([char]::IsWhiteSpace([char]($value -band 65535)) -or ($value -band 65535) -in 0xFEFF,0x200B) { $value = 32 }
                if ($value -lt 32 -or $value -gt 126) {
                    Write-Warning 'Token contains unexpected non-ASCII characters. Copy only the raw token. No request sent.'
                    exit 1
                }
                $bytes[$i] = $value
            }
        }
        $child = [Diagnostics.Process]::Start($start)
        if ($bytes) { $child.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length) }
    } finally {
        $value = 0
        if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
        if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
        if ($secret) { $secret.Dispose() }
        if ($child) { $child.StandardInput.Close() }
    }
    $status = $child.StandardOutput.ReadToEnd()
    $child.WaitForExit()
    if ($NetworkCheck) {
        if ($status -match '^Network probe .+') { Write-Output $status.Trim(); return }
        throw 'Network probe did not complete.'
    }
    if ($status -match '(NOT TESTED|PASS|FAIL|PARTIAL) (.+TradeVisionAI-Reports[\\/][0-9TZ.-]+)') {
        $report = $Matches[2]
        Write-Output $Matches[0]
    } else { throw 'No verification report produced.' }
    if ($child.ExitCode -ne 0) {
        $failure = Import-Csv -LiteralPath (Join-Path $report 'api-verification.csv') | Where-Object status -eq 'FAIL' | Select-Object -First 1
        if ($failure) {
            $code = if ($failure.http) { "HTTP $($failure.http)" } else { 'No HTTP response' }
            Write-Warning "$($failure.endpoint) | $code | $($failure.reason)"
        } else { Write-Warning 'Verification incomplete. See final-backtest-report.md.' }
        exit $child.ExitCode
    }
} finally {
    if ($child) { $child.Dispose() }
    if ($secret) { $secret.Dispose() }
}