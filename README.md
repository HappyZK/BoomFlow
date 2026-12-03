<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light.png" />
  <img alt="BoomFlow — Cadence Allegro & OrCAD Capture 桌面效率工作台" src="docs/assets/hero-light.png" width="100%" />
</picture>

<br />

[![Release](https://img.shields.io/github/v/release/HappyZK/BoomFlow?style=flat-square&label=Release&labelColor=171717&color=404040)](https://github.com/HappyZK/BoomFlow/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/HappyZK/BoomFlow/ci.yml?style=flat-square&label=Windows%20CI&labelColor=171717)](https://github.com/HappyZK/BoomFlow/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/HappyZK/BoomFlow?style=flat-square&label=License&labelColor=171717&color=404040)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-404040?style=flat-square&labelColor=171717)](#兼容环境)
[![Cadence](https://img.shields.io/badge/Cadence%20SPB-17.2%20%7C%2017.4%20%7C%2022.1%2B-404040?style=flat-square&labelColor=171717)](#兼容环境)
[![Zero Deps](https://img.shields.io/badge/Runtime-Zero%20Node%20%2F%20Python-404040?style=flat-square&labelColor=171717)](#为什么做-boomflow)

<p align="center">
  <a href="https://github.com/HappyZK/BoomFlow/releases/latest"><strong>下载安装包</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#v020-立创商城一键建库">立创一键建库</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#完整工具箱">完整工具箱</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#架构与安全">架构设计</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#快速上手">快速上手</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="TODO.md">Roadmap</a>
</p>

</div>

---

## 为什么做 BoomFlow

用 Cadence 画板子的硬件工程师，大概率都踩过这些坑：

- **建库耗神**：找一颗立创器件，手动抄引脚画封装动辄半小时；用脚本导完，要么 3D 模型正反面印着显眼 Logo，要么后台跑完批处理把辛辛苦苦调好的 **Allegro 停靠布局全冲没了**。
- **发板像闯关**：出一次生产资料要点开钻孔表、Gerber 光绘、NC 钻孔/铣边、装配图、SMT 坐标/BOM、PDF、DXF、IPC-356 一堆弹窗，稍不留神 `ads_sdart` 还会串到上一块板的目录。
- **脚本难交付**：团队里攒了不少 `.il` / `.tcl` 秘籍，但要记命令、配环境变量、装 Node.js / Python，换台工作站就跑不起来。

**BoomFlow 把这些高频 EDA 动作收进了一个 380px 轻量桌面侧边栏**：基于 **Tauri v2 + Rust + 零依赖 Go 原生桥接**，贴在 Cadence 窗口旁，按 <kbd>Ctrl</kbd>+<kbd>K</kbd> 搜一下、点一下，重复劳动当场收工。

| 特性 | 说明 |
| :--- | :--- |
| **零外部运行时依赖** | 终端电脑**无需安装 Node.js、无需安装 Python、无需手动配环境变量**；内置纯 Go 标准库静态编译的 `boomflow_bridge_server.exe` 直接驱动双端通信 |
| **380px 极简侧边栏** | 基于 Tauri v2 + React 19 + shadcn/ui，支持窗口置顶贴边、<kbd>Ctrl</kbd>+<kbd>K</kbd> 全局快搜、中英双语与明暗主题，内存占用远低于 Electron |
| **零破坏工程护栏** | 本地回环 `127.0.0.1` + `HMAC-SHA256` 双向鉴权；`.olb` 追加前写锁预检 + 自动备份 + `DboSession` 校验回滚；Allegro 批处理 `-safe` 隔离 + 注册表布局护盾 |
| **多实例 & 自动更新** | 自动发现多个 Allegro 窗口（端口池 `8331–8345`）与 Capture 设计并一键切换；内置 Tauri 签名 OTA（支持 GitHub Releases 与私有部署双模式） |

---

## v0.2.1 真矢量丝印引擎升级

> 完整更新说明见 [docs/releases/v0.2.1.md](docs/releases/v0.2.1.md)。

全面升级 Allegro **丝印工具（Vector Silkscreen）**，告别传统 BMP 像素方块堆叠，提供纯 Rust 零外部依赖的真矢量工作流：
- **真矢量系统字体**：DirectWrite + `ttf-parser` 矢量字形轮廓，支持中英多行、字号预设、自定义宽高/间距、对齐、**真矢量加粗 / 斜体 / 下划线（`B / I / U`）**、**反白文字**，下拉菜单直接以字体本身预览字形。
- **SVG / 位图 / 16 种 PCB 标牌**：支持 SVG 矢量直导、多格式位图拖拽及 `Ctrl+V` 剪贴板粘贴、5 种单色识别表达与 16 种内置标准认证/警示标牌。
- **Allegro 原生圆弧与无干扰落板**：输出 `L2A/2` 原生圆弧（`axlPathArcCenter`）、Shape / Line（45° 扫描填充）、背面层自动镜像、实时图层同步、真实尺寸跟手放置框与一键撤销，并自动保留/恢复 Allegro 的 `Application Mode`。

---

## v0.2.0 立创商城一键建库

> 完整更新说明见 [docs/releases/v0.2.0.md](docs/releases/v0.2.0.md)。

在 **Capture** 与 **Allegro** 双标签页置顶提供 **「一键建库（立创）」**，输入立创编号（如 `C2913202`）或器件型号，一站式跑通 **检索 → 四宫格交互核对 → 原生双端编译 → 直接放进当前原理图**：

```mermaid
flowchart LR
    A["立创搜索 / 批量队列<br/>Cxxxxxx · 型号 · 关键词"] --> B["四宫格交互预览<br/>实物图 · WebGL 3D · 符号 · 封装 · PDF"]
    B --> C["OrCAD .olb 原生编译<br/>tclsh + XMATIC_XML2OLB<br/>锁预检 · 自动备份 · 校验回滚"]
    B --> D["Allegro 无头封装编译<br/>.dra / .psm / .pad / .ssm<br/>-safe 隔离 · 注册表护盾"]
    B --> E["纯 Rust STEP 清洗器<br/>去正反面 LCEDA / EasyEDA Logo<br/>axlStepSet 自动校准绑定"]
    C --> F["一键放入当前<br/>OrCAD Capture 原理图"]
    D --> G["完整 Cadence 封装库<br/>直接用于 Layout"]
    E --> G
```

<details open>
<summary><strong>核心工程细节</strong></summary>

- **四宫格高精交互预览**：实物图支持拖拽与光标中心缩放；WebGL 3D 预览内置拓扑保真顶点聚类抽稀，近 10 万面的 `STM32` LQFP 封装也能流畅旋转无破面；数据手册 `PDF` 直接缓存至库目录 `Datasheet/`，不占 C 盘。
- **纯 Rust ISO-10303-21 STEP B-Rep 清洗器**：无损处理 GBK 编码 STEP 文件，精准剥离**独立实体型**与**合并实体型（凸台/凹刻/共面印字）**正反面 LCEDA / EasyEDA Logo，完整保留芯片本体、Pin 1 凹点与真实引脚；清洗后自动执行 B-Rep 拓扑完整性自检，异常自动回退原文件。
- **Allegro 窗口布局零干扰**：后台无头编译封装时隔离 `HOME/pcbenv` 并以 `-safe -product` 启动，同时对 Windows 注册表中的 Qt 停靠状态（`dockState`）加装 RAII 递归快照护盾，**绝不清空你的 Allegro 界面布局**。
- **工业级焊盘与工艺规范**：真实映射椭圆/矩形槽孔（`OVAL_SLOT`）与 NPTH 定位孔；异形多边形焊盘统一规范为 CCW 顶点序并自动生成外扩阻焊开窗（`.ssm`）；面积 `≥ 9 mm²` 散热焊盘可选 IPC-7525 **钢网分窗开孔**；同时支持 **31 字符经典封装名兼容模式**。
- **`.olb` 安全增量追加**：追加前检测文件写锁，自动生成时间戳双备份（`.olb.bak`），追加后经 `DboSession` 校验原有全部器件无缺失，异常自动回滚；无本地 Cadence 环境自动降级输出 `.edf`。

</details>

---

## 完整工具箱

### OrCAD Capture CIS（原理图侧）

| 工具 | 说明 |
| :--- | :--- |
| **一键建库（立创）** `New` | 搜索立创元器件，四宫格预览实物 / 3D / 符号 / 封装，原地编译或增量追加 `.olb`，并**一键放置到当前活动原理图页面** |
| **Capture BOM** | 实时穿透读取当前原理图 BOM（兼容多页与 Occurrence 属性），支持分组汇总与导出 |
| **Capture Reannotate** | 按原理图页面智能重新标注位号（Reference Designator），支持分块加载与精准定位 |
| **Capture Off-Page** | 为选中的引脚、导线或命名网络批量放置 `IN` / `OUT` / `INOUT` 页间连接符，或自动拉线并附带网络标号 |
| **Capture DNP / NC** | 对选中器件一键标记、清除或切换 **DNP（不贴片）** / **NC（空贴）**，同步 BOM 属性、值前缀与置灰显示 |

### Allegro PCB Editor（PCB 侧）

| 工具 | 说明 |
| :--- | :--- |
| **一键建库（立创）** `New` | 无头编译 `.dra` / `.psm` / `.pad` / `.ssm` + `devices/*.txt` + 自动校准绑定清洗后的 3D STEP 模型 |
| **Quick Export** | 一键静默批量输出生产资料：钻孔表、5:5 Gerber 光绘（支持负片）、NC 钻孔/铣边、装配图、SMT 钢网/坐标/BOM、PDF、带孔轮廓 DXF 与 IPC-356 测试网表 |
| **Vector Silkscreen** `Upgraded` | 真矢量丝印引擎：DirectWrite 系统字体轮廓（支持中文、B/I/U 样式与反白文字）、SVG 直导、PNG/JPG/BMP/WebP/剪贴板粘贴与 16 种内置 PCB 常用标牌；支持 Shape / Line 扫描填充、原生圆弧、背面层自动镜像、交互放置框点选 / XY 坐标落板（保留 Application Mode）与一键撤销 |
| **Auto Via** | 在 `ROUTE KEEPIN` 内自动避让走线、焊盘与禁布区，按设定间距与格点批量打 GND 阵列过孔 |
| **Quick Grids** | `mil` / `mm` 工作格点一键瞬切，自动适配当前设计单位 |
| **Create Pad** | 可视化参数创建自定义 SMD、通孔（圆/方/椭圆槽孔）及过孔 `.pad` 文件 |
| **Export Symbol** | 读取当前 `.brd` 全部封装列表，勾选后一键批量导出 `.dra` |
| **Calculator** | 高精度 `mil ↔ mm` 即时双向换算工具 |
| **Add Dynamic Shape** | 动态铜皮与热焊盘快速铺设 *（维护优化中）* |

---

## 架构与安全

BoomFlow 采用 **「桌面端 ↔ 原生 Go 桥接服务端 ↔ EDA 宿主脚本」** 三层解耦架构：全部通信仅绑定本机回环 `127.0.0.1`，每次连接先下发随机 `Challenge` 并执行 `HMAC-SHA256` 校验，不暴露到局域网。

```mermaid
flowchart TB
    UI["BoomFlow Desktop<br/>Tauri v2 · React 19 · TypeScript · Rust"]

    subgraph LOCAL["127.0.0.1 本地回环 · JSON-Lines + HMAC-SHA256"]
        direction LR
        CAP_SRV["boomflow_bridge_server.exe<br/>--mode capture (:8330)"]
        ALG_SRV["boomflow_bridge_server.exe<br/>--mode allegro (:8331–8345 端口池)"]
    end

    subgraph EDA["Cadence SPB 宿主进程"]
        direction LR
        CAP["OrCAD Capture CIS<br/>capture_bridge.tcl (capAutoLoad)"]
        ALG["Allegro PCB Editor<br/>boomflow_bridge.il (allegro.ilinit)"]
    end

    UI <-->|"TCP"| CAP_SRV
    UI <-->|"TCP (多实例切换)"| ALG_SRV
    CAP_SRV <-->|"stdin / stdout 管道"| CAP
    ALG_SRV <-->|"ipcBeginProcess stdio"| ALG
```

### 兼容环境

| 组件 | 当前支持 | 说明 |
| :--- | :--- | :--- |
| **操作系统** | Windows 10 / 11 (x64) | 最终用户无需安装 Node.js / Python / Rust / Go |
| **Cadence SPB** | `17.2` / `17.4` / `22.1` / `23.1` / `24.1` | 64 位 OrCAD Capture (Tcl 8.6) & Allegro PCB Editor |
| **Cadence SPB 16.6** | 暂未适配 | 涉及 32 位 + Tcl 8.4 改造，完整评估与待办见 [TODO.md](TODO.md) |

---

## 快速上手

1. **下载安装**：前往 [GitHub Releases](https://github.com/HappyZK/BoomFlow/releases/latest) 下载最新的 `BoomFlow_x.x.x_x64-setup.exe` 并安装。
2. **一键部署 Cadence 桥接**：打开 BoomFlow → 进入 **设置页** → 点击自动探测与一键部署，程序会自动定位本机 Cadence SPB 路径，幂等写入 `allegro.ilinit` 与 `capAutoLoad/boomflow_autoload.tcl`。
3. **重启 EDA 开始使用**：重新打开 OrCAD Capture / Allegro PCB Editor，底部状态栏显示「已连接」即可使用全部工具。

> [!TIP]
> 升级到新版本（例如 `v0.2.1`）后，若包含桥接脚本更新，请在 **设置页** 重新执行一次部署并重启已打开的 OrCAD Capture / Allegro。

---

## 本地开发与构建

> 仅开发/打包机需要以下工具链，**最终用户运行安装包不需要任何开发环境**。

- Windows 10 / 11 (x64)
- Node.js 20+
- Rust / Cargo（Tauri v2）
- Go 1.21+（用于编译 `Native/cadence_bridge_server`）

```bash
# 1. 克隆仓库
git clone https://github.com/HappyZK/BoomFlow.git
cd BoomFlow

# 2. 启动 Tauri 桌面开发模式
cd Frontend
npm install
npm run dev:desktop

# 3. 构建开源 Windows NSIS 安装包（无需本机安装 Cadence）
npm run build:desktop
```

构建脚本会自动编译零依赖的 `Cadence/boomflow_bridge_server.exe`，打包明文 `Cadence/` 桥接脚本，并生成带签名的 Windows NSIS 安装包。

<details>
<summary><strong>仓库结构</strong></summary>

```text
BoomFlow/
├─ Cadence/
│  ├─ allegro/                   # Allegro SKILL 桥接与工具脚本（Quick Export / Silk / Auto Via / Pad 等）
│  └─ capture/                   # OrCAD Capture Tcl 桥接脚本与内置符号资源
├─ Native/
│  ├─ cadence_bridge_server/     # 纯 Go 零依赖原生 TCP 桥接服务端（Allegro + Capture）
│  └─ capture_tcl_extension/     # 可选私有加密构建用的 Capture 原生扩展（Rust）
├─ Frontend/                     # Tauri v2 (Rust) + React 19 + Vite + shadcn/ui 桌面应用
│  ├─ src/                       # 前端页面、立创四宫格预览器（含 WebGL 3D）、i18n
│  ├─ src-tauri/                 # Rust 后端（桥接通信、立创解析/修复、STEP 清洗器、.olb/Allegro 编排）
│  ├─ scripts/                   # 开源构建、GitHub latest.json 生成、私有加密/发布脚本
│  └─ docs/                      # OTA 与 CI 文档
├─ Backend/                      # 可选私有自托管 OTA 服务端（Go + Docker / 1Panel）
├─ docs/                         # 发版日志、设计方案、路线图、桥接架构文档、Cadence 参考手册（references/）与头图源码
└─ TODO.md                       # 近期计划与 SPB 16.6 兼容评估备忘
```

</details>

<details>
<summary><strong>OTA 自动更新与私有部署</strong></summary>

#### 1. 默认模式：GitHub Releases（推荐）
- 客户端默认访问 `https://github.com/HappyZK/BoomFlow/releases/latest/download/latest.json`（可通过 `BOOMFLOW_GITHUB_REPO=owner/repo` 指向你的 Fork）。
- 推送 `v*` 标签即可由 `.github/workflows/release.yml` 自动完成 Go 测试、Tauri 打包、签名、`latest.json` 生成与 Release 发布。

#### 2. 可选模式：私有 / 自托管 OTA 与加密构建
- 仓库保留了 [Backend/](Backend/README.md) Go OTA 服务端（支持 Docker / 1Panel 部署）：在构建或运行时配置 `BOOMFLOW_RESOURCE_OTA_BASE_URL` 或 `BOOMFLOW_RESOURCE_OTA_FEED_URL` 即可切换。
- 启动统计遥测默认关闭，仅在显式配置 `BOOMFLOW_TELEMETRY_BASE_URL` 时启用。
- 私有加密打包命令保留在 `npm run build:desktop:protected` / `npm run build:desktop:signed`（配置模板见 [Frontend/protected-build.config.example.json](Frontend/protected-build.config.example.json)）。

</details>

<details>
<summary><strong>深度文档索引</strong></summary>

- [v0.2.1 完整更新日志](docs/releases/v0.2.1.md)
- [v0.2.0 完整更新日志](docs/releases/v0.2.0.md)
- [项目 TODO 与 SPB 16.6 兼容评估](TODO.md)
- [功能扩展路线图](docs/feature-roadmap.md)
- [Bridge 双向通信架构说明](docs/bridge_architecture.md)
- [PDF 方框图矢量重绘到 OrCAD Capture 实战流程](docs/orcad-capture-pdf-vector-redraw.md)
- [Desktop OTA 与私有部署指南](Frontend/docs/resource-ota.md)
- [CI / Release 自动化发版配置](Frontend/docs/ota-ci.md)

</details>

---

## AI / MCP 生态联动

如果想让 **Claude Desktop、Claude Code、Cursor、Antigravity、Codex、Windsurf** 直接读写和控制正在运行的 OrCAD Capture 与 Allegro PCB，推荐搭配我们的开源通用 MCP Server：

- **[boomflow-cadence-mcp](https://github.com/HappyZK/boomflow-cadence-mcp)** —— 同样零依赖、单 Go 二进制，让 AI 直接查原理图电源域冲突、按 Datasheet 批量改数百个 BTB/SoC 引脚、自动矢量重绘系统框图。
- **BoomFlow Desktop + boomflow-cadence-mcp**：一个负责日常高频可视化点击操作，一个负责复杂多步 AI 自动化，两套工具互不冲突。

---

## 参与贡献 & 开源协议

欢迎通过 [Issues](https://github.com/HappyZK/BoomFlow/issues) 反馈问题、提交高频 EDA 效率工具想法，或直接发起 Pull Request。

- 本项目基于 [MIT License](LICENSE) 开源。
- 立创商城一键建库功能的公开元器件与 3D 数据来源归属 [嘉立创EDA / EasyEDA](https://lceda.cn/)。
- 矢量丝印核心引擎（`Frontend/src-tauri/crates/silk-core` 与 `L2A/2` 原生圆弧几何协议）改编自 MIT 开源项目 SilkImport。

<div align="center">
  <br />
  <sub>Built for Hardware &amp; PCB Engineers — 如果 BoomFlow 帮你少画了一个封装，欢迎点一颗 ⭐</sub>
</div>
