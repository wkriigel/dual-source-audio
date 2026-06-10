# Deterministic server status check — replaces Claude guessing or token-spending on this
$tcp = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
if ($tcp) {
    $proc = Get-Process -Id $tcp.OwningProcess -ErrorAction SilentlyContinue
    Write-Host "SERVER: running on port 8080 (pid $($tcp.OwningProcess), process: $($proc.Name))"
} else {
    Write-Host "SERVER: not running (port 8080 not listening)"
}
