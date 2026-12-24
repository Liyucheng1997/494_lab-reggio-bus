# 发布小组件：构建 → 更新本机正在用的版本并重新打开 → 上传 GitHub Release。
# 先改 ReggioBusWidget.csproj 里的 Version，提交并推送，再运行 .\widget\release.ps1
# 加 -LocalOnly 只更新本机，不上传。
param([switch]$LocalOnly)
$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'ReggioBusWidget.csproj'
$version = ([xml](Get-Content $project -Raw -Encoding UTF8)).Project.PropertyGroup.Version
$staged = Join-Path $PSScriptRoot 'bin\release\ReggioBusWidget.exe'
$local = Join-Path $PSScriptRoot 'dist\ReggioBusWidget.exe'

# 先构建到别处，构建失败时本机的小组件不受影响
dotnet publish $project -c Release -o (Split-Path $staged) --nologo -v quiet
if ($LASTEXITCODE) { throw '构建失败' }

$running = Get-Process ReggioBusWidget -ErrorAction SilentlyContinue | Where-Object Path -eq $local
if ($running) { $running | Stop-Process; $running | Wait-Process -Timeout 10 }
New-Item -ItemType Directory -Force (Split-Path $local) | Out-Null
# 进程刚退出时 exe 可能还被占用一两秒
for ($try = 1; ; $try++) {
    try { Copy-Item $staged $local -Force; break }
    catch [IO.IOException] { if ($try -ge 20) { throw }; Start-Sleep -Milliseconds 500 }
}
explorer.exe $local   # 由桌面启动，不依附于当前终端
Write-Host "本机已更新到 $version"
if ($LocalOnly) { return }

$tag = "widget-v$version"
$head = git -C $PSScriptRoot rev-parse HEAD
git -C $PSScriptRoot fetch -q origin main
if ((git -C $PSScriptRoot rev-parse origin/main) -ne $head) { throw '请先把当前提交推送到 main' }
if (git -C $PSScriptRoot status --porcelain -- $PSScriptRoot) { throw 'widget 里还有没提交的改动' }
$notes = Join-Path $PSScriptRoot 'bin\release\notes.md'
$text = "Windows 桌面小组件，显示上下班公交的下一班倒计时。`n`n下载 ReggioBusWidget.exe，放进一个单独的文件夹再双击。需要 64 位 Windows 和 [.NET 11 桌面运行时](https://dotnet.microsoft.com/download/dotnet/11.0)。用法见 [说明](https://github.com/Liyucheng1997/494_lab-reggio-bus/blob/main/widget/README.md)。"
[IO.File]::WriteAllText($notes, $text)
Push-Location $PSScriptRoot
try {
    gh release create $tag $staged --target $head --title "桌面小组件 $version" --notes-file $notes
    if ($LASTEXITCODE) { throw '上传 Release 失败' }
} finally { Pop-Location }
