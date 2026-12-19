param([switch]$Offline)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = (Get-Command node.exe -CommandType Application).Source
$start.Arguments = 'node_modules/vite-node/vite-node.mjs scripts/verify-indmoney.ts'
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
try {
    if (!$Offline) {
        $secret = Read-Host 'Fresh INDmoney access token (masked, no Bearer prefix)' -AsSecureString
        if (!$secret.Length) { throw 'Token required' }
    }
    $child = [Diagnostics.Process]::Start($start)
    try {
        if ($secret) {
            $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
            for ($i = 0; $i -lt $secret.Length; $i++) {
                $child.StandardInput.Write([char][Runtime.InteropServices.Marshal]::ReadInt16($ptr, 2 * $i))
            }
        }
    } finally {
        if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
        if ($secret) { $secret.Dispose() }
        $child.StandardInput.Close()
    }
    $status = $child.StandardOutput.ReadToEnd()
    $child.WaitForExit()
    if ($status -match '(NOT TESTED|PASS|FAIL|PARTIAL) (.+TradeVisionAI-Reports[\\/][0-9TZ.-]+)') {
        Write-Output $Matches[0]
    } else { throw 'No verification report produced.' }
    if ($child.ExitCode -ne 0) { throw 'Verification incomplete. Check the local sanitized report.' }
} finally {
    if ($child) { $child.Dispose() }
    if ($secret) { $secret.Dispose() }
}