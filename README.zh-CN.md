# 一杆入袋 · PRO POOL
[![在线试玩](https://img.shields.io/badge/▶_在线试玩-xingshuwen.com-2ea44f?style=for-the-badge)](https://xingshuwen.com/games/pool/)
[![许可证: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[测试说明](#测试)
[![前端零依赖](https://img.shields.io/badge/前端依赖-0-orange)](#快速开始)

[English](README.md) | **简体中文**

> 一款完全在浏览器里运行的真实物理八球台球游戏。
> 单文件可离线游玩，无广告、无需注册。联机对战需要独立的房间服务。

![实机：开球、散开与落袋](docs/assets/play.gif)

## ▶ 立即试玩

**<https://xingshuwen.com/games/pool/>** —— 免费、即开即玩，桌面与手机均可。无需安装、无需注册。

## 截图

| 桌面对局 | 手机竖屏 |
|---|---|
| ![桌面](docs/screenshots/game.png) | ![手机](docs/screenshots/mobile-game.png) |

| 11 个击球点 | 关卡模式 |
|---|---|
| ![击球点面板](docs/screenshots/spin.png) | ![关卡](docs/screenshots/level.png) |

| 球杆商店 | 虚影母球瞄准 |
|---|---|
| ![商店](docs/screenshots/shop.png) | ![虚影球](docs/ghost-ball-preview.png) |

## 特性

- **真实物理，而非预制动画。** 固定 1/600 s 子步 + 连续碰撞检测（接触时刻法线），滑动/滚动摩擦分离、旋转衰减、库边反弹与真实袋口 jaw。高速球不穿透。
- **与物理一致的瞄准辅助。** 半透明*虚影母球*（与真实母球同一套渲染）标出精确接触位置，另有目标球路径与母球分离线。
- **11 个命名击球点**——中杆、高杆、低杆、中高杆、中低杆、左塞、右塞及四角——每个都附通俗的效果说明。
- **四档 AI：** 球房新手 → 职业陪练 → 黑八高手 → 传奇球圣。
- **模式：** 单人打 AI、本地双人、在线双人、12 个手工摆放的关卡（星级/金币奖励）、球杆商店（10 支含异形杆，影响力量/旋转/辅助）。
- **完整八球规则：** 开球后开放球台、开球进球或至少四颗不同目标球碰库、开球犯规选重开或线后自由球、犯规自由球、首次合法进球定组、黑八胜负判定。
- **桌面 + 手机。** 竖屏手机自动切换为竖向球台；蓄力按钮和下拉力度条可分别操作；支持角度微调（±0.05°/±0.5°）与键盘快捷键。
- **无需下载的声音。** WebAudio 合成 + 内嵌短 CC 采样（base64），无需请求外部音频文件。
- **单文件构建。** `node scripts/build-standalone.mjs` 产出一个自包含 `dist/pro-pool.html`（约 1.02 MiB），可放到任意静态托管。

## 快速开始

| 目标 | 命令 / 操作 |
|---|---|
| 在线玩 | 打开 **<https://xingshuwen.com/games/pool/>** |
| 本地玩 | 双击 `index.html`（Windows 可用 `启动游戏.bat`） |
| 构建单文件 | `node scripts/build-standalone.mjs` → `dist/pro-pool.html` |
| 跑测试 | `node tests/run_all.mjs` |

游玩与开发都**不需要构建步骤**——游戏是挂在 `window.Pool` 上的经典 `<script>` 文件。

## 操作

| 动作 | 桌面 | 手机 |
|---|---|---|
| 瞄准 | 移动鼠标 | 在球台拖动 |
| 微调角度 | 底部角度尺 / ±0.05° ±0.5° 按钮 / ← →（Shift 更细） | ±0.05° ±0.5° 按钮 / 拖动角度尺 |
| 蓄力出杆 | 按住左键（或空格）后松开 | 下拉力度条或按住蓄力按钮，松手出杆 |
| 击球点 | 点击击球点圆钮 / 按 `S` | 点按击球点圆钮 |
| 自由球 | 拖动母球 | 拖动母球 |
| 辅助线/声音/暂停/全屏 | `G` / `M` / `Esc` / `F` | 屏幕按钮 |

## 测试

安装 Node.js 22+、Python 3 和 Playwright 浏览器后，在仓库根目录运行：

```bash
npm ci --prefix server --ignore-scripts
python -m pip install playwright
python -m playwright install chromium firefox webkit
node tests/run_all.mjs
```

默认回归先构建当前工作树，在本地启动临时服务，不访问正式站。构建或测试失败均以非零码退出。网页套件清单见 `tests/web_suites.mjs`。

- 物理单测 + **契约不变量**（碰撞方向与瞄准射线一致、不重叠/不出界、能量不增）
- **物理指纹快照**（golden master：只改 UI 不得改变物理；有意改物理需显式 `--update`）
- **玩家视角验收**（用屏幕虚影母球以常规力度瞄准 → 必须进）
- **AI 梯度**（四档的出手率、连续进球、清台能力）
- 历次问题回归、颤抖扫描、11 个击球点、浏览器启动/音频/DOM 审计、触屏操作与连续 24 杆稳定性测试。
- 联机对战：不同球杆、断线续杆、暂停、超时、拒绝出杆回退、结算入账，以及多标签页存档并发。Chromium 分别与 Firefox、WebKit 配对，验证滚球中关闭出杆方页面后能从新标签页恢复。

## 目录结构

```
index.html            页面 + HUD + 菜单
css/style.css         全部样式（桌面 + 竖屏）
js/config.js          球台/物理/经济/球杆定义
js/physics.js         子步物理 + CCD + 袋口 + castRay
js/renderer.js        Canvas 2D 球台/球/球杆/瞄准辅助
js/audio.js           WebAudio 合成 + 内嵌采样
js/ai.js              候选搜索 + 模拟 + 难度分档
js/levels.js          12 个关卡布局
js/game.js            规则、回合、犯规、计分
js/main.js            输入、UI 绑定、主循环
js/net.js + server/   联机客户端与 WebSocket 房间服务
scripts/              单文件构建 + 开源导出
tests/                Node + Playwright
docs/                 部署指南、署名、截图、素材
```

## 部署你自己的副本

单人、关卡和本地双人可用静态托管或直接打开 `file://`。在线模式需将同源 `/pool-ws/` 代理到配套的 Node.js 服务。详见 [部署说明](docs/DEPLOY.md) 和 [网页版隐私说明](privacy.html)。

## 署名与许可

- 代码：**MIT** —— 见 [LICENSE](LICENSE)。
- 音效采样：Creative Commons，署名见 [docs/CREDITS.md](docs/CREDITS.md)。
- 球台/球/球杆/UI 全部由 Canvas 程序化绘制。**不含任何商业游戏素材。**

## 参与贡献

欢迎 Issue 与 PR。提交前请跑 `node tests/run_all.mjs`；若有意修改物理，请用 `node tests/physics_snapshot.test.js --update` 更新指纹快照并在 PR 中说明原因。
