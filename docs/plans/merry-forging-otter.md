# 元件库搜索/同步 — 实现计划

## Context

BoomFlow 需要一个独立的元件库管理系统，让用户在工具内搜索元件并直接放置到 OrCAD Capture 原理图中。经过调研，Ultra Librarian、SamacSys 等服务均无公开 API，因此采用自建 MySQL 数据库 + Go 微服务的方案，服务器统一管理元件数据和 CAD 文件。

## 架构概览

```
BoomFlow (Electron)                  Component Library Server (Go + MySQL)
┌──────────────────┐                 ┌───────────────────────┐
│  React 前端       │── fetch() ──>  │  REST API             │
│  搜索/浏览/详情   │<── JSON ─────  │  /api/components      │
│                  │                 │  /api/categories      │
│  点击"放置"      │                 │  /api/files/:id/dl    │
│    ↓             │                 │                       │
│  Electron IPC    │                 │  Admin Dashboard      │
│    ↓             │                 │  /admin (嵌入式HTML)   │
│  下载.olb到缓存  │── HTTP GET ──> │                       │
│    ↓             │                 │  文件存储 (本地磁盘)   │
│  Tcl Bridge      │                 │  MySQL 8.0            │
│    ↓             │                 └───────────────────────┘
│  OrCAD Capture   │
└──────────────────┘
```

## Phase 1 — Go 微服务 (ComponentLibrary/)

### MySQL Schema

```sql
-- 元件分类（支持层级）
CREATE TABLE categories (
    id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(128) NOT NULL,
    parent_id   BIGINT UNSIGNED NULL,
    sort_order  INT NOT NULL DEFAULT 0,
    UNIQUE KEY uq_name_parent (name, parent_id)
);

-- 核心元件表
CREATE TABLE components (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    part_number     VARCHAR(128) NOT NULL UNIQUE,
    description     TEXT NOT NULL DEFAULT '',
    category_id     BIGINT UNSIGNED NULL,
    manufacturer    VARCHAR(128) NOT NULL DEFAULT '',
    package_type    VARCHAR(64) NOT NULL DEFAULT '',
    value           VARCHAR(64) NOT NULL DEFAULT '',
    datasheet_url   VARCHAR(512) NOT NULL DEFAULT '',
    status          ENUM('active','deprecated','obsolete') NOT NULL DEFAULT 'active',
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FULLTEXT KEY ft_search (part_number, description, manufacturer, package_type, value)
);

-- CAD 文件元数据
CREATE TABLE component_files (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    component_id    BIGINT UNSIGNED NOT NULL,
    file_type       ENUM('olb','dra','pad','psm','bsm') NOT NULL,
    original_name   VARCHAR(256) NOT NULL,
    stored_path     VARCHAR(512) NOT NULL,
    file_size       BIGINT NOT NULL DEFAULT 0,
    sha256          CHAR(64) NOT NULL DEFAULT '',
    uploaded_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_cf_component FOREIGN KEY (component_id) REFERENCES components(id) ON DELETE CASCADE
);

-- 灵活参数（EAV）
CREATE TABLE component_params (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    component_id    BIGINT UNSIGNED NOT NULL,
    param_name      VARCHAR(128) NOT NULL,
    param_value     VARCHAR(512) NOT NULL DEFAULT '',
    UNIQUE KEY uq_comp_param (component_id, param_name),
    CONSTRAINT fk_cp_component FOREIGN KEY (component_id) REFERENCES components(id) ON DELETE CASCADE
);
```

### Go 项目结构

```
ComponentLibrary/
  cmd/component-server/main.go
  internal/
    config/config.go
    database/mysql.go, migrations/001_initial.sql
    model/component.go
    repository/component_repo.go, category_repo.go, file_repo.go
    service/component_svc.go, csv_import.go
    httpapi/router.go, handlers.go, admin.go, admin.html, middleware.go
    storage/filestore.go
  go.mod
  Dockerfile
  docker-compose.yml
```

### REST API 端点

**公开接口（BoomFlow 客户端调用）：**

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/components?q=&category_id=&manufacturer=&page=&per_page=` | 搜索元件 |
| GET | `/api/components/{id}` | 元件详情（含文件列表和参数） |
| GET | `/api/files/{fileId}/download` | 下载 CAD 文件 |
| GET | `/api/categories` | 分类树 |

**管理接口（Bearer Token 认证）：**

| Method | Path | 说明 |
|--------|------|------|
| POST | `/api/admin/components` | 创建元件 |
| PUT | `/api/admin/components/{id}` | 更新元件 |
| DELETE | `/api/admin/components/{id}` | 删除元件（级联删除文件和参数） |
| POST | `/api/admin/components/{id}/files` | 上传 CAD 文件 |
| DELETE | `/api/admin/files/{fileId}` | 删除 CAD 文件 |
| POST | `/api/admin/components/{id}/params` | 批量设置参数 |
| POST | `/api/admin/import/csv` | CSV 批量导入 |
| GET | `/admin` | 管理后台页面（嵌入式 HTML） |

### Admin 后台

复用现有 OTA 服务器的 `//go:embed admin.html` 模式，单个 HTML 文件内嵌 CSS/JS，通过 Bearer Token 认证调用 admin API。

### 部署 (Docker Compose)

MySQL 8.0 + Go 服务容器，CAD 文件存储挂载到宿主机 volume。

## Phase 2 — BoomFlow 前端视图

### 工具注册

[constants.ts](Frontend/src/features/boomflow/constants.ts) — `SKILL_TOOL_ITEMS` 新增：

```ts
{ id: "component-library", title: "元件库", description: "搜索并放置共享元件库中的元件", tags: ["schematic", "management"], category: "capture" }
```

### 新建视图

[component-library-view.tsx](Frontend/src/features/boomflow/views/component-library-view.tsx):

- 搜索栏（防抖输入 + 分类筛选 + 厂商筛选）
- 结果表格（料号、描述、厂商、封装、可用文件）
- 展开行查看参数详情和文件列表
- "放置" 按钮（bridge ready 时启用）

### API 层

新建 [component-library-api.ts](Frontend/src/features/boomflow/api/component-library-api.ts)：

- 搜索/详情直接 `fetch()` 调用服务器（不走 Electron IPC）
- 文件下载和放置操作走 IPC

### 新增类型

[types.ts](Frontend/src/features/boomflow/types.ts) 添加 `LibraryComponent`、`LibraryComponentFile`、`ComponentSearchParams`、`ComponentSearchResult`、`PlaceComponentPayload` 等接口。

### Settings 扩展

Settings 页面新增 "元件库服务器地址" 配置项，存入 settings.json。

## Phase 3 — Electron IPC + 本地缓存

### 新模块

[component-cache.cjs](Frontend/electron/component-cache.cjs)：

- 缓存目录：`{userData}/component-cache/{componentId}/`
- 通过 sha256 校验缓存有效性
- 先写 `.tmp` 再重命名（原子写入）

### IPC Handler

[main.cjs](Frontend/electron/main.cjs) 新增：

- `component-library:download-file` — 下载 CAD 文件到本地缓存，返回本地路径
- `component-library:place-component` — 下载 .olb + 发送放置命令到 Tcl bridge

### Preload

[preload.cjs](Frontend/electron/preload.cjs) 暴露 `downloadComponentFile` 和 `placeComponent`。

## Phase 4 — Tcl Bridge

[capture_bridge.tcl](Cadence/capture/capture_bridge.tcl) 的 `dispatchCommand` 新增 `placeFromLibrary` 命令：

1. 接收参数：`olbPath`（本地 .olb 路径）、`partNumber`（元件名）
2. 通过 Capture Dbo API 添加库文件并触发交互式放置
3. Capture 进入放置模式，用户在原理图中点击放置位置

## Phase 5 — Admin 功能完善

- CSV 导入（支持批量创建元件）
- 文件上传 UI（拖拽上传 .olb/.dra/.pad）
- 分类管理（树形 CRUD）

## 数据流

```
用户在 BoomFlow 搜索 "STM32"
  → fetch("/api/components?q=STM32")
  → 服务器 MySQL FULLTEXT 搜索
  → 返回 JSON 结果列表
  → 用户选中 STM32F103C8T6，点击 "放置"
  → IPC: component-library:place-component
  → Electron 下载 .olb 到 component-cache/ (或使用缓存)
  → runViaCaptureBridge({ command: "placeFromLibrary", params: { olbPath, partNumber } })
  → capture_bridge.tcl 调用 Capture API 放置元件
  → OrCAD Capture 进入交互式放置模式
```

## 关键文件

| 文件 | 修改内容 |
|------|---------|
| `ComponentLibrary/` (新建) | 整个 Go 微服务 |
| `Frontend/src/features/boomflow/constants.ts` | 注册新工具 |
| `Frontend/src/features/boomflow/types.ts` | 新增类型定义 |
| `Frontend/src/features/boomflow/api/component-library-api.ts` (新建) | 搜索 API 客户端 |
| `Frontend/src/features/boomflow/views/component-library-view.tsx` (新建) | 搜索视图 |
| `Frontend/electron/main.cjs` | 新增 IPC handler |
| `Frontend/electron/component-cache.cjs` (新建) | 文件缓存模块 |
| `Cadence/capture/capture_bridge.tcl` | 新增 placeFromLibrary 命令 |

## 验证方式

1. **微服务**: `docker-compose up`，curl 测试所有 API 端点，admin 后台可访问
2. **前端**: 搜索页面能正常搜索、筛选、分页；元件详情正确显示
3. **端到端**: 搜索元件 → 点击放置 → .olb 下载到缓存 → OrCAD Capture 进入放置模式
4. **缓存**: 第二次放置同一元件时无需重新下载
