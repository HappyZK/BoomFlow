# BoomFlow

BoomFlow 是一个面向 Cadence Allegro / OrCAD Capture 的工具集合仓库，包含：
- `SKILL` 脚本与桥接代码（`Code/`）
- React + Electron 桌面前端（`Frontend/`）
- 使用文档与 API 资料（`Doc/`）

## 项目定位

本项目用于把常见 PCB 设计辅助能力工程化，提供更直观的桌面入口，并通过桥接机制与 Allegro / Capture 交互，降低 SKILL 工具的使用门槛。

## 功能概览

当前前端工具页主要包含：
- Silk Import Tool：丝印文本转 BMP / BMP 导入
- Calculator：常用 PCB 数值换算
- Export Symbol：封装/符号导出
- Auto Via：自动过孔处理
- Add Dynamic Shape：自动添加动态铜皮
- Create Pad：焊盘创建
- Package Manager：工具包管理
- Capture BOM：读取并导出 OrCAD Capture BOM

## 仓库结构

```text
BoomFlow/
├─ Code/                     # SKILL 脚本与桥接代码
│  ├─ allegro/boomflow_bridge.il
│  ├─ allegro/tcp_bridge_server.js
│  └─ ...
├─ Frontend/                 # React + Vite + Electron 前端
│  ├─ src/
│  ├─ electron/
│  └─ package.json
├─ Doc/                      # 项目文档与 SKILL API 资料
├─ pic/                      # 截图与演示资源
├─ install.scr
└─ README.md
```

## 环境要求

- Windows 10/11（桌面桥接场景）
- Node.js 18+（建议 Node.js 20+）
- npm 9+
- Cadence Allegro / OrCAD Capture（实际调用桥接能力时需要）

## 本地开发

### 1. 安装依赖

```bash
cd Frontend
npm install
```

### 2. 启动 Web 预览（不含 Electron 桥接）

```bash
npm run dev:web
```

说明：浏览器预览模式下，涉及本地桥接的按钮会显示不可用，这属于预期行为。

### 3. 启动 Electron 桌面开发模式（推荐）

```bash
npm run dev:electron
```

## 构建与打包

在 `Frontend/` 目录执行：

```bash
# 前端构建
npm run build

# Electron 便携版（默认）
npm run build:electron

# Electron NSIS 安装包
npm run build:electron:nsis

# Electron 目录产物
npm run build:electron:dir
```

## 初次使用建议

1. 打开应用后进入 `Settings`。
2. 配置或自动检测：
   - Allegro executable
   - OrCAD Capture executable
3. 先执行 `Diagnose` 检查环境。
4. 需要注入启动入口时执行 `Install`。

## 关键文档

- `Doc/bridge_architecture.md`
- `Doc/tcp_bridge.md`
- `Doc/orcad-capture-integration-plan.md`
- [PDF 方框图绘制到 OrCAD Capture：通信、矢量提取与保存校验](Doc/orcad-capture-pdf-vector-redraw.md)
- `Doc/SKILL语法用户手册_Chinese.pdf`
- `Doc/SKILL语法用户手册_English.pdf`
- `Doc/skill语言API_关键函数定义_16.3.pdf`
- `Doc/skill语言API_axl函数定义_16.3.pdf`
- `Doc/skill语言API_ipc函数定义_16.3.pdf`

## 常见问题

### 1) 为什么在浏览器里“桥接不可用”？

因为 `dev:web` 只启动前端页面，不会启动 Electron 主进程与本地 IPC 桥接。请使用 `npm run dev:electron`。

### 2) 为什么 Git 网页显示中文乱码？

通常是文件编码不是 UTF-8（例如 GBK 或带异常 BOM）。本仓库建议统一使用：
- UTF-8（无 BOM）
- LF 或 CRLF 均可，但团队需保持一致

---

如需贡献新工具，建议先在 `Code/` 中完成 SKILL 能力，再在 `Frontend/src/features/boomflow/` 中增加对应 UI 与桥接调用。
