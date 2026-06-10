# Gathers git state for commit review. Run before drafting a commit message.
Write-Host "=== STATUS ===" -ForegroundColor Cyan
git status --short

Write-Host "`n=== STAGED DIFF (stat) ===" -ForegroundColor Cyan
git diff --staged --stat

Write-Host "`n=== UNSTAGED DIFF (stat) ===" -ForegroundColor Cyan
git diff --stat

Write-Host "`n=== RECENT LOG ===" -ForegroundColor Cyan
$log = git log --oneline -8 2>&1
if ($LASTEXITCODE -ne 0) { Write-Host "(no commits yet — this will be the first)" }
else { Write-Host $log }
