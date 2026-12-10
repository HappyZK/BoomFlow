<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light.png" />
  <img alt="BoomFlow v0.3.0 — Cadence Allegro & OrCAD Capture 桌面效率工作台（实机 UI 预览）" src="docs/assets/hero-light.png" width="100%" />
</picture>

<br />

[![Release](https://img.shields.io/github/v/release/boooomkoko/BoomFlow?style=flat-square&label=Release&labelColor=171717&color=404040)](https://github.com/boooomkoko/BoomFlow/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/boooomkoko/BoomFlow/ci.yml?style=flat-square&label=Windows%20CI&labelColor=171717)](https://github.com/boooomkoko/BoomFlow/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/boooomkoko/BoomFlow?style=flat-square&label=License&labelColor=171717&color=404040)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-404040?style=flat-square&labelColor=171717)](#兼容环境)
[![Cadence](https://img.shields.io/badge/Cadence%20SPB-16.6%20%7C%2017.2%20%7C%2017.4%20%7C%2022.1%2B-404040?style=flat-square&labelColor=171717)](#兼容环境)
[![Zero Deps](https://img.shields.io/badge/Runtime-Zero%20Node%20%2F%20Python-404040?style=flat-square&labelColor=171717)](#为什么做-boomflow)

<p align="center">
  <a href="https://github.com/boooomkoko/BoomFlow/releases/latest"><strong>下载安装包</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#v030-核心功能与界面重构">v0.3.0 新功能</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#主题风格与企业级兼容">主题与兼容</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#立创商城一键建库">立创一键建库</a>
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

- **建库耗神**：找一颗立创器件，手动抄引脚画封装动辄半小时；用脚本导完，要么 3D 模型正反面印着显眼 Logo，要么后台跑完批处理把辛辛苦苦调好的 **Allegro 停靠布局全冲没了**；在企业加密机或多版本 SPB 电脑上甚至直接崩溃报错。
- **高频操作繁琐**：高速差分对过孔手动挖反焊盘费眼又易重放；换块板子重新调 192 色板层配色太折腾；改 `psmpath`/`padpath` 怕空格路径丢引号、误清 `steppath`；发板导出还要逐个点开十几个弹窗。
- **个人 SKILL 难交付**：手里攒了一堆老 `.il` 秘籍，不仅弹窗样式停留在上世纪，还要记命令、配 `env`、装 Node.js / Python，换台工作站就跑不起来。

**BoomFlow 把 18 个高频 EDA 效率工具收进了一个 380px 轻量桌面侧边栏**：基于 **Tauri v2 + Rust + 零依赖 Go 原生桥接**，原生兼容 **Cadence SPB 16.6 – 24.1**（Allegro & OrCAD Capture），贴在 Cadence 窗口旁，按 <kbd>Ctrl</kbd>+<kbd>K</kbd> 搜一下、点一下，重复劳动当场收工。

| 特性 | 说明 |
| :--- | :--- |
| **零外部运行时依赖** | 终端电脑**无需安装 Node.js、无需安装 Python、无需手动配环境变量**；内置纯 Go 标准库静态编译的 `boomflow_bridge_server.exe` 直接驱动双端通信 |
| **380px 轻量 Bento 侧边栏** | 基于 Tauri v2 + React 19 + shadcn/ui，全新 **4+2 混合 Bento 网格**、拖拽排序、底部实时说明栏、<kbd>Ctrl</kbd>+<kbd>K</kbd> 快搜、自适应窗口高度滚动、中英双语与 **6 套官方 shadcn 主题** |
| **企业级工程护栏** | 本地回环 `127.0.0.1` + `HMAC-SHA256` 双向鉴权；`.olb` 写锁预检 + 双备份 + `DboSession` 校验回滚；**SPB 多版本严格隔离**防 DLL 冲突；**透明加密环境兼容模式** + 注册表布局护盾 |
| **多实例 & 自动更新** | 自动发现多个 Allegro 窗口（端口池 `8331–8345`）与 Capture 设计并一键切换；内置 Tauri 签名 OTA（支持 GitHub Releases 与私有部署双模式） |

---

## v0.3.0 核心功能与界面重构

> 完整更新说明见 [docs/releases/v0.3.0.md](docs/releases/v0.3.0.md)。以下预览图均截取自当前 `v0.3.0` 真实前端界面（支持随 GitHub 明暗模式自动切换）。

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/showcase-v030-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/showcase-v030-light.png" />
  <img alt="BoomFlow v0.3.0 四大核心效率工具实机界面预览：一键建库（立创 SY8368）、差分过孔挖空、PCB 配色复用、封装库路径管理" src="docs/assets/showcase-v030-light.png" width="100%" />
</picture>
</div>

<br />

### 01 · 一键建库（立创）`New`
- **以 `SY8368`（`C207642` / `QFN-12 3×3`）为例**：输入型号或立创编号直接返回实时器件列表与参考价格，右侧/下方立即呈现 **实物图 + WebGL 交互 3D 模型 + 原理图符号（12P）+ PCB 封装** 四宫格核对，一键点击 **「放入 Capture」** 或 **「生成封装库」**。
- **自动修复异形功率焊盘 & 去 Logo 3D 模型**：针对 `SY8368AQQC` 这类 DC-DC 芯片自带的 L 形 / 八边形异形多边形焊盘（`Pin 1 / 2 / 3`），自动规范为逆时针 CCW 顶点序并生成外扩阻焊 `.ssm`；内置纯 Rust STEP B-Rep 清洗器剥离正反面 LCEDA / EasyEDA Logo；支持**多版本 SPB 隔离**与**企业透明加密兼容模式**（详见下方[立创商城一键建库](#立创商城一键建库)）。

### 02 · 差分过孔挖空（Diff Via Keepout）`New`
- **单击自动配对 + 多对框选 + 全板批量**：点击差分对内任一过孔自动匹配 150 mil 内同对最近过孔直接生成胶囊形 `ROUTE KEEPOUT` 反焊盘（非差分孔自动回退点选第二颗）；框选多对过孔按 `diffpair` 自动分组防跨对误配，右键支持 `Done` / `Oops` / `Cancel` 事务回滚；全板批量支持最大中心距过滤、差分对搜索多选与单次 `axlDBCloak` 加速。
- **工程化细节**：四级焊盘直径回退（目标层 → 起始层 → `ETCH/TOP` → `bBox`），原生兼容盲/埋孔与微孔；支持多层同步挖空（`全层` / `仅内层` / `仅参考平面` 快捷筛选），自动附加 `vias_allowed` 与 `routes_allowed`；基于 `axlDBGetShapes("ROUTE KEEPOUT")` 双圆心精准判重，界面内置动态 SVG 反焊盘示意图与 `mil/mm` 自动换算。

### 03 · PCB 配色复用（PCB Color Reuse）`New`
- **6 套经 Allegro `axlColorGet(1..96)` 实测校准主题**：内置 **Altium 经典**（正宗顶红 `#21` / 底蓝 `#28` / 黄丝印）、**KiCad 现代**（珊瑚红 / 钴蓝 / 暖黄）、**嘉立创 EDA**（亮红 / 天蓝 / 紫板框）、**PADS 经典绿**、**PADS 暗红** 与 **Allegro 护眼**。
- **统一显示参数 & 跨板提取还原**：所有预设格点统一为中性灰 `#34`，默认全局亮度 **`70%`**、铜皮透明度 **`50%`**（`1%` 整数步进滑块），支持多引脚 `GND*` 网络自动着色、板框与过孔阻焊解耦、超 16 层循环着色；支持从任意 `.brd` 提取真实 RGB 色卡保存为个人方案跨板复用，应用前自动备份当前会话配色、随时一键「还原上次」。

### 04 · 封装库路径管理（Library Paths）`New`
- **4 类路径可视化统一管理**：`psmpath` / `padpath` / `steppath` / `devpath` 分 Tab 查看编辑，支持目录浏览/粘贴、多目标一键置顶添加、优先级上移/下移、资源管理器直达与删除。
- **终结传统 SKILL 路径脚本痛点**：改用 `axlGetVariableList` 直接读写列表，写入 `env` 自动为**含空格路径加双引号**，大小写无关去重并**完整保留原始大小写**，绝不误清未勾选路径；`永久 ENV` / `仅本次会话` 全操作一致生效；自动豁免 `symbols` / `step` / `devices` 等相对路径，精准标红缺失绝对路径并支持「一键清理失效」、完整换行显示与一键撤销。

> **同时上线 · 自定义 SKILL 托管 `Beta`**：支持导入个人 `.il` 脚本自动重写 `axlForm*` 调用，在 BoomFlow 内以现代流式 / 经典网格布局实时接管渲染并与 Allegro 双向联动执行（后续进阶路线见 [TODO.md](TODO.md)）。
>
> **首页与交互同步升级**：首页重构为 **4+2 混合 Bento 网格**（`一键建库（立创）` 跨列主卡 + 2 列关键词小卡，Capture `1 + 2×2`、Allegro `1 + 2×6` 对称无落单）与 **64px 底部固定实时说明栏**（悬停零遮挡查看完整描述）；全项目滚动列表升级为随主窗口高度弹性铺满（`lib-path` / `export-symbol` / `capture-bom`）或 `clamp(...vh...)` 响应式高度；立创导出弹窗紧凑重构，进度条常驻滚动区外。

---

## 主题风格与企业级兼容

> 涵盖 `v0.2.2` – `v0.3.0` 视觉规范与底层环境加固，详见 [docs/releases/v0.2.2.md](docs/releases/v0.2.2.md)。

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/showcase-themes-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/showcase-themes-light.png" />
  <img alt="BoomFlow 6 套官方 shadcn 主题风格（Lyra 直角 / Nova 默认 / Maia 柔和）与 SPB 多版本隔离切换实机预览" src="docs/assets/showcase-themes-light.png" width="100%" />
</picture>
</div>

<br />

- **6 套官方 shadcn 主题风格 + 全量圆角/直角复核**：内置 `Vega` / `Nova` / `Lyra` / `Maia` / `Mira` / `Luma` 六套官方样式、3 套字体（`Inter` / `Figtree` / `JetBrains Mono`）、3 套图标库（`Hugeicons` / `Lucide` / `Remix Icon`）与明暗双色；全项目统一为语义圆角令牌，`Lyra` 模式下严格呈现 `0px` 工业直角。
- **Cadence SPB 多版本自动发现与严格隔离（16.6 – 24.1 · 告别 `0xC000007B`）**：自动整合注册表、`CDSROOT` 与 `PATH` 识别本机全部 SPB / OrCAD 版本（`16.6` / `17.2` / `17.4` / `22.1` / `23.1` / `24.1`），在**设置页**与**立创导出弹窗**双入口一键切换；子进程编译时自动剥离其他版本 `PATH`、按 PE 位数（32/64 位）自动配对 `tclsh` 与 `orDb_Dll_Tcl` 并动态适配 `olb.xsd`，杜绝 32/64 位 DLL 混载与 Schema 报错。
- **企业透明加密环境兼容模式（告别 `0xC0000005`）**：针对公司 DLP / 透明加密软件拦截无头后台进程的问题，支持在立创导出弹窗开启「加密环境兼容模式」——以可见 Allegro 窗口自动编译并退出，叠加 `AllegroUiStateGuard` 注册表停靠布局护盾，异常时自动保留单版本隔离脚本 `run_allegro_build.bat` 供一键手动兜底。

---

## 立创商城一键建库

> 完整更新说明见 [docs/releases/v0.2.0.md](docs/releases/v0.2.0.md)（`v0.2.2` 新增多版本 SPB 隔离与加密环境兼容模式，`v0.3.0` 重构紧凑导出弹窗与常驻进度条，`v0.3.3` 新增 Cadence SPB 16.6 双端适配与通用原理图符号转换强化）。

在 **Capture** 与 **Allegro** 双标签页顶部主卡提供 **「一键建库（立创）」**，输入型号（如 **`SY8368`**）或立创编号（如 `C207642`），支持窄屏侧边栏与宽屏双栏自适应布局，一站式跑通 **检索 / 批量队列 → 四宫格交互核对 → 原生双端编译 → 直接放进当前原理图**：

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/showcase-lcsc-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/showcase-lcsc-light.png" />
  <img alt="BoomFlow 立创商城一键建库实机界面（搜索 SY8368 / C207642 QFN-12 宽屏双栏四宫格预览：实物图、WebGL 3D、原理图符号、异形 PCB 封装）" src="docs/assets/showcase-lcsc-light.png" width="100%" />
</picture>
</div>

<br />

```mermaid
flowchart LR
    A["立创搜索 / 批量队列<br/>Cxxxxxx · 型号 · 关键词"] --> B["四宫格交互预览<br/>实物图 · WebGL 3D · 符号 · 封装 · PDF"]
    B --> C["OrCAD .olb 原生编译<br/>tclsh + XMATIC_XML2OLB<br/>锁预检 · 自动备份 · 校验回滚"]
    B --> D["Allegro 封装编译<br/>.dra / .psm / .pad / .ssm<br/>无头隔离 / 加密兼容 · 布局护盾"]
    B --> E["纯 Rust STEP 清洗器<br/>去正反面 LCEDA / EasyEDA Logo<br/>axlStepSet 自动校准绑定"]
    C --> F["一键放入当前<br/>OrCAD Capture 原理图"]
    D --> G["完整 Cadence 封装库<br/>直接用于 Layout"]
    E --> G
```

<details>
<summary><strong>展开查看核心工程细节</strong></summary>

- **四宫格高精交互预览**：实物图支持拖拽与光标中心缩放；WebGL 3D 预览内置拓扑保真顶点聚类抽稀，近 10 万面的 `STM32` LQFP 封装也能流畅旋转无破面；数据手册 `PDF` 直接缓存至库目录 `Datasheet/`，不占 C 盘。
- **纯 Rust ISO-10303-21 STEP B-Rep 清洗器**：无损处理 GBK 编码 STEP 文件，精准剥离**独立实体型**与**合并实体型（凸台/凹刻/共面印字）**正反面 LCEDA / EasyEDA Logo，完整保留芯片本体、Pin 1 凹点与真实引脚；清洗后自动执行 B-Rep 拓扑完整性自检，异常自动回退原文件。
- **Allegro 窗口布局零干扰**：默认后台无头编译隔离 `HOME/pcbenv` 并以 `-safe -product` 启动（加密环境可一键切换可见窗口兼容模式），同时对 Windows 注册表中的 Qt 停靠状态（`dockState`）加装 RAII 递归快照护盾，**绝不清空你的 Allegro 界面布局**。
- **工业级焊盘与工艺规范**：真实映射椭圆/矩形槽孔（`OVAL_SLOT`）与 NPTH 定位孔；异形多边形焊盘统一规范为 CCW 顶点序并自动生成外扩阻焊开窗（`.ssm`）；面积 `≥ 9 mm²` 散热焊盘可选 IPC-7525 **钢网分窗开孔**；同时支持 **31 字符经典封装名兼容模式**。
- **`.olb` 安全增量追加**：追加前检测文件写锁，自动生成时间戳双备份（`.olb.bak`），追加后经 `DboSession` 校验原有全部器件无缺失，异常自动回滚；无本地 Cadence 环境自动降级输出 `.edf`。

</details>

---

## 真矢量丝印引擎

> 完整更新说明见 [docs/releases/v0.2.1.md](docs/releases/v0.2.1.md)。

纯 Rust 零外部依赖的 Allegro **矢量丝印工具（Vector Silkscreen）**，告别传统 BMP 像素方块堆叠：
- **真矢量系统字体**：DirectWrite + `ttf-parser` 矢量字形轮廓，支持中英多行、字号预设、自定义宽高/间距、对齐、**真矢量加粗 / 斜体 / 下划线（`B / I / U`）** 与 **反白文字**，下拉菜单直接以字体本身预览字形。
- **SVG / 位图 / 16 种 PCB 标牌**：支持 SVG 矢量直导、多格式位图拖拽及 <kbd>Ctrl</kbd>+<kbd>V</kbd> 剪贴板粘贴、5 种单色识别表达与 16 种内置标准认证/警示标牌。
- **Allegro 原生圆弧与无干扰落板**：输出 `L2A/2` 原生圆弧（`axlPathArcCenter`）、Shape / Line（45° 扫描填充）、背面层自动镜像、实时图层同步、真实尺寸跟手放置框与一键撤销，并自动保留/恢复 Allegro 的 `Application Mode`。

---

## 完整工具箱

内置 **18 个独立工具**（Capture 5 个 · Allegro 14 个，其中「一键建库（立创）」双端置顶），均支持首页关键词检索与拖拽排序。

### OrCAD Capture CIS（原理图侧 · 5）

| 工具 | 关键词 | 说明 |
| :--- | :--- | :--- |
| **一键建库（立创）** `New` | `.olb · 封装 · 3D` | 搜索立创元器件，四宫格预览实物 / 3D / 符号 / 封装，原地编译或增量追加 `.olb`，并**一键放置到当前活动原理图页面** |
| **BOM工具** | `汇总 · 表格导出` | 实时穿透读取当前原理图 BOM（兼容多页与 Occurrence 属性），自适应窗口高度浏览，支持分组汇总与导出 |
| **位号重新标注** | `按页重排位号` | 按原理图页面智能重新标注位号（Reference Designator），支持分块加载与精准定位 |
| **跨页连接** | `Off-Page · 标号` | 为选中的引脚、导线或命名网络批量放置 `IN` / `OUT` / `INOUT` 页间连接符，或自动拉线并附带网络标号 |
| **DNP / NC** | `不焊 · 悬空标记` | 对选中器件一键标记、清除或切换 **DNP（不贴片）** / **NC（空贴）**，同步 BOM 属性、值前缀与置灰显示 |

### Allegro PCB Editor（PCB 侧 · 14）

| 工具 | 关键词 | 说明 |
| :--- | :--- | :--- |
| **一键建库（立创）** `New` | `.olb · 封装 · 3D` | 编译 `.dra` / `.psm` / `.pad` / `.ssm` + `devices/*.txt` + 自动校准绑定去 Logo 3D STEP；支持多版本隔离与加密兼容模式 |
| **差分过孔挖空** `New` | `反焊盘 · 批量挖空` | 一键单击自动配对 / 多对框选分组 / 全板批量生成胶囊形 `ROUTE KEEPOUT` 反焊盘，四级焊盘回退、双圆心判重与事务回滚 |
| **焊盘四角挖空** `New` | `圆角避铜 · 点选/框选` | 点选/框选焊盘或整颗器件，自动在四角铺铜挖除圆角小方块（默认 `10×10 mil, R2.5 mil`），支持 Manual Void（无 P-K DRC）与 Keepout |
| **PCB 配色工具** `New` | `AD · PADS · KiCad` | 6 套实测校准 192 色板层主题（Altium / KiCad / 嘉立创 / PADS / 护眼），统一格点灰 `#34` 与 `70%` 亮度，支持跨板提取与一键还原 |
| **封装库路径管理** `New` | `psm · pad · step` | 可视化管理 4 类库路径，完整保留空格与大小写，优先级排序、相对路径豁免、失效检测一键清理与 `ENV`/会话模式切换 |
| **自定义 SKILL 托管** `Beta` | `.il 界面托管` | 导入个人 `.il` 脚本自动重写 `axlForm*`，支持现代流式 / 经典网格双布局实时渲染并与 Allegro 双向闭环执行 |
| **矢量丝印工具** | `文字 · SVG · 标牌` | DirectWrite 真矢量系统字体、SVG/位图/剪贴板粘贴与 16 种内置标牌，输出 `L2A/2` 原生圆弧、背面镜像与跟手放置框 |
| **Gerber一键导出** | `Gerber · 钻孔 · SMT` | 一键静默批量输出钻孔表、5:5 Gerber 光绘（含负片）、NC 钻孔/铣边、装配图、SMT 坐标/BOM、PDF、DXF 与 IPC-356 网表 |
| **自动过孔** | `网络阵列打孔` | 在 `ROUTE KEEPIN` 内自动避让走线、焊盘与禁布区，按设定间距与格点批量打 GND 阵列过孔 |
| **快速网格** | `mil / mm 切换` | `mil` / `mm` 工作格点一键瞬切，自动适配当前设计单位 |
| **计算器** | `线宽 · 过孔换算` | 高精度 `mil ↔ mm` 及 PCB 常用参数即时换算 |
| **创建焊盘** | `自定义焊盘` | 可视化参数创建自定义 SMD、通孔（圆/方/椭圆槽孔）及过孔 `.pad` 文件 |
| **导出符号** | `封装 · 焊盘导出` | 读取当前 `.brd` 全部封装列表（自适应高度滚动），勾选后一键批量导出 `.dra` |
| **添加动态铜皮** *维护中* | `动态铜皮区域` | 动态铜皮与热焊盘快速铺设 *（维护优化中）* |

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
| **Cadence SPB 17.2 – 24.1** | `17.2` / `17.4` / `22.1` / `23.1` / `24.1` | 64 位 OrCAD Capture (Tcl 8.6) & Allegro PCB Editor；全功能支持，支持多版本并存隔离与全局切换 |
| **Cadence SPB 16.6** | **已支持**（`SPB_16.6` / `OrCAD_16.6`） | 32 位 Allegro 16.6 & OrCAD Capture 16.6 (Tcl 8.4)；内置 Tcl 8.4 按需兼容层、32 位 `tclsh84` + `orDb_Dll_Tcl.dll` 自动配对与 `olb.xsd` 动态适配，支持与 17.2+ 多版本共存隔离 |
| **企业加密环境** | 支持（兼容模式） | 立创导出内置「加密环境兼容模式」，避免 DLP 拦截导致无头导出 `0xC0000005` |

---

## 快速上手

1. **下载安装**：前往 [GitHub Releases](https://github.com/boooomkoko/BoomFlow/releases/latest) 下载最新的 `BoomFlow_x.x.x_x64-setup.exe` 并安装。
2. **一键部署 Cadence 桥接**：打开 BoomFlow → 首次启动自动探测本机 Cadence SPB 路径（也可在 **设置页 → Cadence 连接设置** 手动切换多版本并一键部署），幂等写入 `allegro.ilinit` 与 `capAutoLoad/boomflow_autoload.tcl`。
3. **重启 EDA 开始使用**：重新打开 OrCAD Capture / Allegro PCB Editor，底部状态栏显示「已连接」即可使用全部工具。

> [!TIP]
> 升级到 `v0.3.0` 后，因新增了 `diff_via_keepout.il`、`color_preset.il`、`lib_path.il` 与 `skill_host.il` 桥接工具脚本，请在 **设置页** 重新执行一次桥接部署/修复，并重启已打开的 Allegro PCB Editor。

---

## 本地开发与构建

> 仅开发/打包机需要以下工具链，**最终用户运行安装包不需要任何开发环境**。

- Windows 10 / 11 (x64)
- Node.js 20+
- Rust / Cargo（Tauri v2）
- Go 1.21+（用于编译 `Native/cadence_bridge_server`）

```bash
# 1. 克隆仓库
git clone https://github.com/boooomkoko/BoomFlow.git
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
│  ├─ allegro/                   # Allegro SKILL 桥接与工具脚本（差分挖空 / 配色复用 / 库路径 / SKILL 托管 / 丝印 / 导出等）
│  └─ capture/                   # OrCAD Capture Tcl 桥接脚本与内置符号资源
├─ Native/
│  └─ cadence_bridge_server/     # 纯 Go 零依赖原生 TCP 桥接服务端（Allegro + Capture）
├─ Frontend/                     # Tauri v2 (Rust) + React 19 + Vite + shadcn/ui 桌面应用
│  ├─ src/                       # 前端页面、4+2 Bento 首页、立创四宫格预览器、SkillFormRenderer、6 套主题、i18n
│  ├─ src-tauri/                 # Rust 后端（桥接通信、custom_skill 改写器、立创解析/修复、STEP 清洗器、多版本隔离）
│  ├─ scripts/                   # 构建、本地签名、GitHub latest.json 生成与自托管 OTA 发布脚本
│  └─ docs/                      # OTA 与 CI 文档
├─ Backend/                      # 可选私有自托管 OTA 服务端（Go + Docker / 1Panel）
├─ docs/                         # 发版日志、设计方案、架构文档、Cadence 参考手册与 README 宣传图源码（assets/）
└─ TODO.md                       # 近期计划、自定义 SKILL 托管路线图与版本演进记录
```

</details>

<details>
<summary><strong>OTA 自动更新与私有部署</strong></summary>

#### 1. 默认模式：主选国内 OTA + GitHub Releases 自动回退
- 官方构建默认优先检查并下载 `https://ota.flow.boooom.cn/ota/stable/{{target}}/{{arch}}/{{current_version}}`，异常或超时时自动回退至 `https://github.com/boooomkoko/BoomFlow/releases/latest/download/latest.json`（Fork 仓库在未显式设置 `BOOMFLOW_RESOURCE_OTA_BASE_URL` 时仍仅使用自身 GitHub Releases）。
- 推送 `v*` 标签即可由 `.github/workflows/release.yml` 自动完成 Go 测试、Tauri 打包、签名、`latest.json` 生成与 Release 发布（自动读取 `docs/releases/vX.Y.Z.md`）；配置 Secret `BOOMFLOW_OTA_ADMIN_TOKEN` 后还会自动反向推送到主选 OTA 服务器。
- 如需免编译补推已有历史 Release，可在 GitHub Actions 手动触发 `.github/workflows/sync-ota.yml`。

#### 2. 可选模式：私有 / 自托管 OTA
- 仓库保留了 [Backend/](Backend/README.md) Go OTA 服务端（支持 Docker / 1Panel 部署）：在构建或运行时配置 `BOOMFLOW_RESOURCE_OTA_BASE_URL` 或 `BOOMFLOW_RESOURCE_OTA_FEED_URL` 即可切换。
- 启动统计遥测在本地源码构建与 Fork 中默认关闭；官方 Release 构建（`boooomkoko/BoomFlow`）默认向 `https://ota.flow.boooom.cn` 上报匿名启动信息（随机安装 ID、哈希设备标识、应用/系统/Cadence 版本与组件状态，不含任何工程文件），可通过设置环境变量 `BOOMFLOW_TELEMETRY_BASE_URL=none` 关闭。
- 如需在本地使用私钥生成带 `.sig` 签名的安装包，可使用 `npm run build:desktop:signed`（同样直接打包明文 `Cadence/` 脚本）。

</details>

<details>
<summary><strong>深度文档与历史版本日志</strong></summary>

- [v0.3.3 完整更新日志](docs/releases/v0.3.3.md)（Cadence SPB 16.6 双端兼容 / 通用原理图符号转换强化 / 全面移除脚本加密层）
- [v0.3.2 完整更新日志](docs/releases/v0.3.2.md)（OTA 更新日志与 GitHub 跳转 / 异形焊盘 PASTEMASK 与 3D STEP 通用居中修复）
- [v0.3.1 完整更新日志](docs/releases/v0.3.1.md)（焊盘四角挖空 / 多会话错误本地化 / README 实机 UI 宣传图升级）
- [v0.3.0 完整更新日志](docs/releases/v0.3.0.md)（差分过孔挖空 / PCB 配色工具 / 库路径管理 / 自定义 SKILL 托管 Beta / Bento 首页重构）
- [v0.2.2 完整更新日志](docs/releases/v0.2.2.md)（企业加密兼容 / SPB 多版本隔离 / 6 套 shadcn 主题圆角规范）
- [v0.2.1 完整更新日志](docs/releases/v0.2.1.md)（真矢量丝印引擎升级）
- [v0.2.0 完整更新日志](docs/releases/v0.2.0.md)（立创商城一键建库 + 纯 Rust STEP 清洗器）
- [项目 TODO 与功能路线图](TODO.md)
- [功能扩展路线图](docs/feature-roadmap.md)
- [Bridge 双向通信架构说明](docs/bridge_architecture.md)
- [PDF 方框图矢量重绘到 OrCAD Capture 实战流程](docs/orcad-capture-pdf-vector-redraw.md)
- [Desktop OTA 与私有部署指南](Frontend/docs/resource-ota.md)
- [CI / Release 自动化发版配置](Frontend/docs/ota-ci.md)

</details>

---

## AI / MCP 生态联动

如果想让 **Claude Desktop、Claude Code、Cursor、Antigravity、Codex、Windsurf** 直接读写和控制正在运行的 OrCAD Capture 与 Allegro PCB，推荐搭配我们的开源通用 MCP Server：

- **[boomflow-cadence-mcp](https://github.com/boooomkoko/boomflow-cadence-mcp)** —— 同样零依赖、单 Go 二进制，让 AI 直接查原理图电源域冲突、按 Datasheet 批量改数百个 BTB/SoC 引脚、自动矢量重绘系统框图。
- **BoomFlow Desktop + boomflow-cadence-mcp**：一个负责日常高频可视化点击操作，一个负责复杂多步 AI 自动化，两套工具互不冲突。

---

## 参与贡献 & 开源协议

欢迎通过 [Issues](https://github.com/boooomkoko/BoomFlow/issues) 反馈问题、提交高频 EDA 效率工具想法，或直接发起 Pull Request。

- 本项目基于 [MIT License](LICENSE) 开源。
- 立创商城一键建库功能的公开元器件与 3D 数据来源归属 [嘉立创EDA / EasyEDA](https://lceda.cn/)。
- 矢量丝印核心引擎（`Frontend/src-tauri/crates/silk-core` 与 `L2A/2` 原生圆弧几何协议）改编自 MIT 开源项目 SilkImport。

<div align="center">
  <br />
  <sub>Built for Hardware &amp; PCB Engineers — 如果 BoomFlow 帮你少画了一个封装，欢迎点一颗 ⭐</sub>
</div>
