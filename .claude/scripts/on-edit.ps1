# PostToolUse hook for Edit — outputs reminder when server.js is modified
$stdin = [Console]::In.ReadToEnd()
if ($stdin -match '"file_path"\s*:\s*"[^"]*server\.js"') {
    Write-Host "REMINDER: server.js was edited — restart the server (node server.js) for changes to take effect."
}
