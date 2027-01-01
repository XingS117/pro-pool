# 一杆入袋 · PRO POOL

[![在线试玩](https://img.shields.io/badge/▶_在线试玩-xingshuwen.com-2ea44f?style=for-the-badge)](https://xingshuwen.com/games/pool/?utm_source=github)
[![下载安装包](https://img.shields.io/badge/⬇_下载安装包-Win_·_Mac_·_Linux_·_APK-8957e5?style=for-the-badge)](https://github.com/XingS117/pro-pool/releases/latest)
[![许可证: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![3D WebGL2](https://img.shields.io/badge/3D-WebGL2_·_Three.js-7b5cff)](#3d-球台与球杆)
[![多语言](https://img.shields.io/badge/多语言-6_种语言-e3a33d)](#六种语言)
[![测试](https://img.shields.io/badge/tests-48_suites_passing-brightgreen)](#测试)
[![前端零依赖](https://img.shields.io/badge/前端依赖-0-orange)](#快速开始)

[English](README.md) | **简体中文**

> 一款完全在浏览器里运行的真实物理八球台球游戏 —— 现已支持 **3D WebGL2 立体球台与 10 支 3D 球杆**、**6 种语言**、**联网双人对战（聊天与表情）**、四档 AI、12 个关卡与球杆商店。
> 免费、无广告、无需注册；单文件可离线游玩，联机对战配套一个开源轻量房间服务。

![PRO POOL 3D 球台与中文界面](docs/screenshots/hero-3d-zh.jpg)

## ▶ 立即试玩

**<https://xingshuwen.com/games/pool/?utm_source=github>** —— 免费、即开即玩，桌面与手机均可，无需安装、无需注册。

- 静态镜像（单人挑战、双人对战、关卡、商店与 3D）：**<https://xings117.github.io/pro-pool/>**
- itch.io（单人挑战、双人对战、关卡、商店与 3D）：**<https://xings117.itch.io/pro-pool>**
- 多语言：在网址后加上 `?lang=en` · `zh-CN` · `zh-TW` · `ja` · `ko` · `es`，或随时在主菜单 / 暂停面板的语言按钮中切换。

## ⬇ 下载与安装

各平台安装包统一挂在 **[GitHub Releases 页面](https://github.com/XingS117/pro-pool/releases/latest)**，大家可以直接从 GitHub 下载到本地玩。桌面版用 Electron 外壳打包同一份离线单文件游戏，联机时连接与网页版相同的房间服务器。游戏页面右上角（语言选择旁边）的「下载安装包」按钮会打开站内下载页，可一键下载各平台安装包。

| 平台 | 安装包 | 说明 |
|---|---|---|
| **Windows** 10/11 · x64 | `PRO-POOL-1.3.0-win-x64-Setup.exe`（安装版：桌面 + 开始菜单快捷方式）· `PRO-POOL-1.3.0-win-x64-Portable.exe`（免安装便携版） | 已验证：静默安装、启动、3D 渲染、卸载 |
| **Linux** · x64 | `PRO-POOL-1.3.0-linux-x86_64.AppImage`（便携）· `PRO-POOL-1.3.0-linux-amd64.deb` | AppImage `chmod +x` 后直接运行；deb 用 `sudo apt install ./PRO-POOL-*.deb` |
| **macOS** 11+ · Intel 与 Apple Silicon | `PRO-POOL-1.3.0-mac-x64.dmg` / `PRO-POOL-1.3.0-mac-arm64.dmg`（另有 `.zip`） | 苹果芯片选 `arm64`，Intel 选 `x64`。由 GitHub Actions（[`desktop-build` 工作流](.github/workflows/desktop-build.yml)）构建；未签名，首次打开请右键 App →「打开」 |
| **Android** 7.0+ | `PRO-POOL-1.3.0-android.apk` | 基于 Capacitor 与 GitHub Actions（[`android-build` 工作流](.github/workflows/android-build.yml)）构建并签名；安卓手机 / 平板下载后直接点击安装即可（首次安装外部来源应用需允许浏览器/文件管理器安装） |
| **苹果手机 · 鸿蒙手机 · PWA** | 免商店「安装为应用」（PWA） | 打开 <https://xingshuwen.com/games/pool/?utm_source=github> → **iPhone / iPad Safari**：分享 →「添加到主屏幕」；**华为浏览器（鸿蒙）**：「添加至桌面」；**Chrome / Edge**：菜单 →「安装应用」。会得到桌面图标、独立窗口，并支持离线游玩。 |

- **自签名 / 未上架应用商店提示**：Windows 若弹出 SmartScreen，点「更多信息 → 仍要运行」；macOS 首次打开请右键 App →「打开」（或执行 `xattr -dr com.apple.quarantine "/Applications/PRO POOL.app"`）；Android 安装非应用商店 APK 时如提示安全校验，选「仍要安装 / 继续安装」即可。
- 桌面壳源码见 [`desktop/README.md`](desktop/README.md) · Android APK 工程与构建见 [`mobile/README.md`](mobile/README.md)。

## 1.3.0 新特性

- **3D 渲染（WebGL2 + Three.js）**：立体球台、胡桃木框、6 个真实袋口、防雾棚拍感球体与清晰球号牌，以及 **10 支程序化建模的 3D 球杆**，带出杆前冲回弹动画与桌面软阴影。
- **视角与画质**：快捷切换 **标准俯视 (0°)** / **3D 微倾 (10°)**（平滑过渡），可选「柔和运镜」（开球拉远、滚球轻跟、落袋变焦脉冲，瞄准阶段严格归零），低配设备自动分档降级（`high → balanced → lite → 2D`）。经典 Canvas 2D 随时一键切回（暂停 → 画面效果：3D 立体 / 经典 2D）。
- **六种语言**：English、简体中文、繁體中文、日本語、한국어、Español。按浏览器语言自动识别（非中文海外系统默认英文），支持 URL 参数与游戏内选择器覆盖、本地持久化、局内实时切换；**不同语言的两位玩家可以同房联机**。
- **在线对战**：4 位房间号、对手瞄准/蓄力实时预览、文字聊天、快捷短语、8 款可飞掷互动表情、暂停/恢复、断线续杆、再来一局、45 秒权威杆计时。
- **微信小游戏同步**：微信小游戏 1.3.0 在主画布 WebGL2 上运行同一套 Three.js 渲染器（离屏 UI 合成）；**1.3.0 已通过审核并于 2026-12-31 正式上线**。

## 截图

| 桌面 3D 对局（中文） | 手机竖屏 3D |
|---|---|
| ![桌面 3D](docs/screenshots/hero-3d-zh.jpg) | ![手机 3D](docs/screenshots/mobile-3d.jpg) |

| 语言选择（6 种语言） | 在线对战：聊天与表情 |
|---|---|
| ![多语言](docs/screenshots/languages.jpg) | ![在线对战](docs/screenshots/online-zh.jpg) |

| 10 支 3D 球杆 | 11 个击球点 |
|---|---|
| ![3D 球杆](docs/screenshots/cues-3d.jpg) | ![击球点面板](docs/screenshots/spin-zh.jpg) |

| 关卡模式 | 球杆与表情商店 |
|---|---|
| ![关卡](docs/screenshots/levels-zh.jpg) | ![商店](docs/screenshots/shop-zh.jpg) |

| 中文主菜单 | 英文主菜单 |
|---|---|
| ![中文主菜单](docs/screenshots/menu-zh.jpg) | ![英文主菜单](docs/screenshots/menu-en.jpg) |

![实机：3D 开球、散开与落定](docs/assets/play.gif)

## 特性

### 3D 球台与球杆
- **Three.js WebGL2 渲染器**本地裁剪并打包（`js/vendor/three.pool.min.js`，无 CDN）。双画布管线：WebGL2 场景 + Canvas 2D 瞄准/辅助线叠层。
- **10 支 3D 球杆** —— 经典橡木、枫木猎手、碳纤黑刃、玫瑰木典藏、鎏金冠军、远投钓竿、裁决之枪、星辉魔杖、果岭推杆、神龙球杆 —— 每支拥有独立 3D 造型与出杆前冲淡出动画。
- **清晰球号牌** —— 与视口/DPR 匹配的超采样数字纹理，配合柔和自发光提亮，桌面与手机高分屏下 1–15 号都锐利清晰。
- **0° / 10° 视角、柔和运镜、高斯两档画质**（`balanced`、`lite`），持续低帧率或 WebGL 上下文丢失时自动回退经典 2D；浏览器恢复上下文后自动重建 3D。

### 真实物理，而非预制动画
- 固定 `1/600 s` 子步 + 连续碰撞检测（接触时刻法线），滑动/滚动摩擦分离、旋转衰减、库边反弹与真实袋口 jaw。高速球不穿透。
- **与物理一致的瞄准辅助**：半透明*虚影母球*（与真实母球同一套渲染）标出精确接触位置，另有目标球路径与母球分离线。
- **11 个命名击球点** —— 中杆、高杆、低杆、中高杆、中低杆、左塞、右塞及四角 —— 每个都附通俗的效果说明。
- **完整八球规则**：开球后开放球台、开球进球或至少四颗不同目标球碰库、犯规自由球、首次合法进球定组、黑八胜负判定。

### 模式与养成
- **单人挑战（人机对战）** —— 四档 AI：球房新手 → 职业陪练 → 黑八高手 → 传奇球圣，瞄准误差、走位控制与清台能力逐级提升。
- **双人对战** —— 同一台设备轮流上手。
- **在线对战** —— 4 位房间号建房/加入；服务器权威 45 秒杆计时、实时瞄准与蓄力同步、暂停（3 分钟）、滚球中断线续杆、双方确认结算与再来一局。服务器只转发状态与计时，物理由各端确定性模拟保证。
- **关卡模式** —— 12 个手工摆放的残局，赢取星级与金币奖励。
- **球杆商店与互动表情商店** —— 用金币购买 10 支球杆（力量 / 旋转 / 辅助线属性）与 8 款动态表情（气泡与飞掷）。进度保存在本地 `localStorage`。

### 六种语言
- 完整语言包：**English、简体中文、繁體中文、日本語、한국어、Español** —— 覆盖主菜单、HUD、商店、关卡、帮助、暂停、结算、Toast、球杆名称、表情文案以及错误/结算原因（100% 词条对齐，由测试校验）。
- 检测顺序：`?lang=` / `#lang=` → 本地保存偏好 → 浏览器语言 → 非中文海外系统默认英文。
- 可在主菜单或暂停面板实时切换；`document.title`、meta 描述与 OG 标签随语言同步更新。

### 桌面 + 手机
- 竖屏手机自动切换为竖向球台、左右对称 34px 操控窄轨、独立按住蓄力 SHOOT 按钮与下拉力度条，以及 ±0.05° / ±0.01° 精细角度微调。
- 桌面端提供角度尺、键盘快捷键与 11 档击球点面板。
- **随处可安装**：网站带 PWA manifest 与 Service Worker（应用外壳缓存优先、HTML 网络优先，离线刷新已验证），安卓、iPhone / iPad 与鸿蒙手机无需应用商店即可「添加到主屏幕 / 安装应用」；桌面端 Chrome / Edge 也能安装成独立窗口应用。
- **桌面原生安装包**：Electron 外壳（`desktop/`）把单文件构建打包为 Windows（NSIS 安装版 + 便携版）、Linux（AppImage + deb）与 macOS（由 `desktop-build` 工作流产出 dmg/zip）：F11 全屏、单实例、外链用系统浏览器打开，联机走正式服务器。

### 无需下载的声音
- WebAudio 合成 + 内嵌短 CC 采样（base64），无需请求任何外部音频文件。

### 单文件构建
- `node scripts/build-standalone.mjs` 产出自包含 `dist/pro-pool.html`（原始约 2.0 MB，gzip 约 0.67 MB），可放到任意静态托管，也可从 `file://` 直接离线运行。

## 快速开始

| 目标 | 命令 / 操作 |
|---|---|
| 在线玩 | 打开 **<https://xingshuwen.com/games/pool/?utm_source=github>** |
| 安装桌面版 | 到 **[GitHub Releases](https://github.com/XingS117/pro-pool/releases/latest)** 下载（Windows / Linux / macOS） |
| 安装到手机 | 打开网页 →「安装应用 / 添加到主屏幕」（安卓 · iOS · 鸿蒙） |
| 本地玩 | 双击 `index.html`（Windows 可用 `启动游戏.bat`） |
| 构建单文件 | `node scripts/build-standalone.mjs` → `dist/pro-pool.html` |
| 构建桌面安装包 | `cd desktop && npm install && npm run dist:win`（`dist:linux`、`dist:mac`） |
| 跑测试 | `node tests/run_all.mjs` |

游玩与开发都**不需要构建步骤**——游戏是挂在 `window.Pool` 上的经典 `<script>` 文件。`index.html` 同样可直接作为静态站点部署（GitHub Pages 即如此）。

## 操作

| 动作 | 桌面 | 手机 |
|---|---|---|
| 瞄准 | 移动鼠标 | 在球台拖动 |
| 微调角度 | 底部角度尺 / ±0.05° ±0.5° 按钮 / ← →（Shift 更细） | ±0.05° ±0.01° 按钮 / 拖动角度尺 |
| 蓄力出杆 | 按住左键（或空格）后松开 | 下拉力度条或按住蓄力按钮，松手出杆 |
| 击球点 | 点击击球点圆钮 / 按 `S` | 点按击球点圆钮 |
| 自由球 | 拖动母球 | 拖动母球 |
| 聊天（在线） | `C` 或聊天按钮 | 聊天按钮 |
| 3D / 2D、球台视角、镜头运镜 | 暂停面板 → 画面效果 / 球台视角 / 镜头运镜 | 暂停面板同上 |
| 辅助线 / 声音 / 暂停 / 全屏 | `G` / `M` / `Esc` / `F` | 屏幕按钮 |

## 多语言与运行参数

| 选项 | 取值 |
|---|---|
| `?lang=` / `#lang=` | `en`、`zh-CN`、`zh-TW`、`ja`、`ko`、`es` |
| `?render=` | `3d` 或 `2d`（覆盖已保存的画面效果） |
| `?perfWatch=1` | 强制开启 3D 帧率看门狗（低配触屏设备也会自动开启） |
| 本地存档（`localStorage` 的 `propool_save_v1`） | 金币、星级、已拥有球杆/表情、语言、画面效果、视角、运镜、辅助线/声音/屏蔽聊天 |

## 测试

安装 Node.js 22+、Python 3 和 Playwright 浏览器后，在仓库根目录运行：

```bash
npm ci --prefix server --ignore-scripts
python -m pip install playwright
python -m playwright install chromium firefox webkit
node tests/run_all.mjs
```

默认回归先构建当前工作树，在本地启动临时服务，不访问正式站。构建或测试失败均以非零码退出。网页套件清单见 `tests/web_suites.mjs`。当前结果：**48/48 套件通过，0 失败**。

- 物理单测 + **契约不变量**（碰撞方向与瞄准射线一致、不重叠/不出界、能量不增）
- **物理指纹快照**（golden master：只改 UI 不得改变物理；有意改物理需显式 `--update`）
- **玩家视角验收**（用屏幕虚影母球以常规力度瞄准 → 必须进）
- **AI 梯度**（四档的出手率、连续进球、清台能力）
- **3D P0–P2 校验**：桌面与手机 DPR 下球号清晰度、10 支 3D 球杆、0°/10° 平滑倾角、运镜期间瞄准零漂移、5 次 2D↔3D 切换无 GPU 资源泄漏、`lite` 降档、低帧率回落 2D 与 `webglcontextlost` 保护
- **多语言端到端**：浏览器自动识别、`?lang=`/`#lang=` 覆盖、主菜单/暂停切换与刷新持久化、英/西文界面零中文残留、四语种 `390×680` 单屏弹窗、跨语言联机（英文房主 + 日语访客）、六套语言包 100% 词条一致
- **联机对战**：换杆续杆、滚球中断线重连、暂停、超时、拒绝出杆回退、结算入账、聊天/表情/快捷短语同步与多标签页存档并发；Chromium 分别与 Firefox、WebKit 配对验证
- **微信小游戏**：编译预检（主包体积预算）、运行时模拟（28 项）、联机双人端到端

## 目录结构

```
index.html            页面 + HUD + 菜单 + 多语言标注
css/style.css         全部样式（桌面 + 竖屏，各语言排版微调）
js/i18n.js            六套语言包、自动识别、DOM 绑定、跨语言原因/错误映射
js/config.js          球台/物理/经济/球杆/表情定义
js/physics.js         子步物理 + CCD + 袋口 + castRay
js/vendor/three.pool.min.js  本地裁剪的 Three.js 打包文件（无 CDN）
js/renderer3d.js      WebGL2 3D 球台、球、袋口、10 支球杆、镜头与画质分档
js/renderer.js        Canvas 2D 渲染/兜底 + 瞄准辅助 + HUD 投影
js/audio.js           WebAudio 合成 + 内嵌采样
js/ai.js              候选搜索 + 模拟 + 难度分档
js/levels.js          12 个关卡布局
js/game.js            规则、回合、犯规、计分与联机状态钩子
js/main.js            输入、UI 绑定、多语言实时刷新、主循环
js/net.js + server/   联机客户端与 WebSocket 房间服务
manifest.webmanifest、sw.js、icon-*.png、apple-touch-icon.png   PWA 安装与离线 Service Worker
en/index.html         英文静态入口页（英文标题 / OG，内嵌 ../?lang=en）；privacy-en.html 为英文隐私政策
desktop/              Electron 外壳：Windows / macOS / Linux 安装包（见 desktop/README.md）
mobile/               Capacitor Android 工程：产出 PRO-POOL-*.apk（见 mobile/README.md）
.github/workflows/    Pages 部署 + 桌面安装包构建 + Android APK 构建
scripts/              单文件构建、小游戏构建、开源导出
tests/                Node + Playwright 套件（网页 + 小游戏）
docs/                 部署指南、署名、截图、素材
wechat-minigame/      微信小游戏运行时（保留在完整开发仓库中）
```

## 部署你自己的副本

单人挑战、关卡、双人对战、3D 与 6 种语言均可静态托管或直接 `file://` 运行，无需后端。在线模式需将同源 `/pool-ws/` 代理到配套的 Node.js 服务（`server/pool-ws.mjs`）。详见 [部署说明](docs/DEPLOY.md)、[网页版隐私说明](privacy.html) 与 [英文隐私政策](privacy-en.html)。

```html
<iframe src="/games/pool/index.html" allow="fullscreen" style="width:100%;height:100vh;border:0"></iframe>
```

## 署名与许可

- 代码：**MIT** —— 见 [LICENSE](LICENSE)。
- 音效采样：Creative Commons，署名见 [docs/CREDITS.md](docs/CREDITS.md)。
- 球台/球/球杆/UI 全部程序化生成（Canvas 2D + Three.js 几何体与画布纹理）。**不含任何商业游戏素材。**

## 参与贡献

欢迎 Issue 与 PR —— 问题反馈、新增语言、物理/AI 思路与视觉打磨都很有帮助。提交前请跑 `node tests/run_all.mjs`；若有意修改物理，请用 `node tests/physics_snapshot.test.js --update` 更新指纹快照并在 PR 中说明原因。

如果喜欢 PRO POOL，欢迎给仓库点个 ⭐，让更多玩家发现这款游戏。
