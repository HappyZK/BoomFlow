# Library Creator 设计文档

## 概述

BoomFlow 新增 Library Creator 工具：输入芯片型号、上传引脚截图/datasheet、或手动填参数，自动创建 Capture 原理图符号（.olb）和 Allegro PCB 封装（.dra/.pad/.psm）。

## 三入口设计

1. **型号搜索** → Nexar GraphQL API（聚合 Ultra Librarian + SnapEDA）→ 下载原生 Cadence 库
2. **AI 识别** → 上传截图/PDF → Claude/OpenAI vision API → 草稿 → 人工确认
3. **手动参数** → 选封装模板 → 填尺寸 → 定义引脚 → 生成

所有入口汇入共享的 **预览 + 生成** 步骤，可选上传到 ComponentLibrary 后端。

## 技术选型

- **在线搜索**: Nexar GraphQL API（免费 1000次/月）
- **AI 识别**: Claude API + OpenAI GPT-4V（用户选择 + 填 API Key）
- **封装模板**: IPC-7351 标准尺寸，TypeScript 静态数据
- **预览**: 前端 SVG 渲染
- **生成**: 主要通过 SKILL/TCL bridge，预留离线生成接口

## 分期实现

- Phase 1: 基础框架 + 手动建库（被动元件 + IC）
- Phase 2: Nexar 在线搜索
- Phase 3: AI 识别
- Phase 4: 扩展完善
