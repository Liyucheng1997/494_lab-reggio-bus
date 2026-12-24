# 生成 widget\dist\ReggioBusWidget.exe。需要 .NET 11 SDK。小组件正在运行时请先右键退出。
$ErrorActionPreference = 'Stop'
dotnet publish "$PSScriptRoot\ReggioBusWidget.csproj" -c Release -o "$PSScriptRoot\dist" --nologo -v quiet
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Get-Item "$PSScriptRoot\dist\ReggioBusWidget.exe" | Select-Object FullName, Length
