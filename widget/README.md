# Windows 桌面小组件

贴在桌面上的上下班公交卡片，数据来自线上的 [bus.liyucheng.me](https://bus.liyucheng.me)，本机不需要启动网站。

## 使用

1. 双击 `widget\dist\ReggioBusWidget.exe`，也可以从 [GitHub Releases](https://github.com/Liyucheng1997/494_lab-reggio-bus/releases) 下载。它默认在屏幕右上角，处在其他窗口后面，按住卡片可以拖动。
2. 点「选择站点」，输入意大利语站名或站台编号，从列表选中。回家路线可以点「把上班路线反过来」自动填入。网站的收藏存在浏览器里，不会自动带过来。
3. 中午 12 点前先显示上班，之后先显示回家。点最下面一行可以临时换方向。
4. 右键菜单里有刷新、打开网站、设置站点、总在最前、开机自动启动和退出。点菜单以外的地方关闭它。

### 外观

- 平时是和网站一样的车票样式，上半部分用网站头图垫底，深浅色跟随 Windows。
- 检测到 [MacDesk](https://github.com/Liyucheng1997/478_lab-mac-desk) 正在运行时，两秒内换成毛玻璃样式：玻璃底取自当前壁纸，按壁纸明暗选白字或深色字，排版更紧凑，宽度和 MacDesk 的分组框一致。拖到分组框外沿附近会自动对齐。退出 MacDesk 后恢复车票样式。

设置保存在 exe 旁边的 `settings.json`。移动文件夹后，请重新勾选一次「开机自动启动」。它用登录时触发的计划任务（任务名「ReggioBusWidget 用户名」），登录后立即出现。

## 时间的含义

- 「实时」表示这班车有到站预测，上车时间和网站一样提前 1 分钟显示。「计划时刻」只代表时刻表，车可能早到或晚到。
- 车辆位置只在能确认是这一班车时显示，不会拿同线路的另一辆车代替。
- 小组件每 10–30 秒查询一次，一小时内没有车时每分钟一次，锁屏时停止。连不上时会自动重试。

## 构建

需要 .NET 11 SDK。先退出正在运行的小组件，再运行：

```powershell
.\widget\build.ps1
```

生成的 exe 需要本机装有 .NET 11 桌面运行时。

## 发布

改 [ReggioBusWidget.csproj](./ReggioBusWidget.csproj) 里的 `Version`，提交并推送到 `main`，再运行下面的命令。它会先更新并重新打开本机的小组件，再上传 GitHub Release。

```powershell
.\widget\release.ps1
```

## 素材

数字和站名使用 [Manrope](https://github.com/googlefonts/manrope)（SIL OFL，见 [许可](./assets/Manrope-LICENSE.txt)），从网站用的可变字体导出 600 和 800 两个字重。图标来自 [Lucide](https://lucide.dev)（ISC）。`assets/hero.png` 由网站的 `public/reggio.svg` 渲染。
