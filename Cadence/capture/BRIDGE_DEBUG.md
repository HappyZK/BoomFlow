# BoomFlow Capture Bridge 调试指南

## 概述

Capture Bridge 是一个运行在 OrCAD Capture 中的 Tcl TCP 服务端，监听端口 8330。可以通过 `debug_bridge.py` 直接发送命令进行调试，无需经过 Tauri 应用。

## 认证协议

1. 连接后服务端发送一行 JSON：`{"challenge":"<hex_string>"}`
2. 客户端用 HMAC-SHA256 计算：`mac = hmac(HMAC_KEY, challenge)`
3. 发送请求：`{"id":"xxx","command":"<cmd>","params":{...},"hmac":"<mac>"}\n`
4. 服务端返回一行 JSON 响应

HMAC_KEY = `boomflow-bridge-hmac-v1-9f3a7c2e8d1b`

## 使用方式

```bash
cd e:/Code/BoomSkill
python Cadence/capture/debug_bridge.py <command> [params_json]
```

## 常用命令

### ping — 检查连接
```bash
python Cadence/capture/debug_bridge.py ping
```

### reload — 热重载脚本
修改 `capture_bridge.tcl` 后执行，无需重启 Capture：
```bash
python Cadence/capture/debug_bridge.py reload
```
内部会先 `stopBridge` 关闭旧 TCP 监听，再 `source` 重新加载，自动重启服务。

### debugSelection — 查看当前选中对象
在 Capture 原理图中选中对象后执行：
```bash
python Cadence/capture/debug_bridge.py debugSelection
```
返回内容：
- `rawClass` / `normalizedClass` — Dbo 对象类型（如 DboPortInstScalar, DboWire）
- `kind` — 分类（pin / wire / port / offpage）
- `isPin` / `isWire` / `isPort` — 类型判断
- `netName` — 网络名
- `names` — 所有名称方法的返回值（GetPinName, GetName 等）
- `coords` — 所有坐标方法的返回值（GetStartPoint, GetHotSpot 等）
- `parentCoords` — 父元件坐标（仅 pin 对象，GetLocation/GetOrigin）

### createOffpage — 创建 Off-Page / Wire+Net
```bash
# Wire + Net 模式（输入方向）
python Cadence/capture/debug_bridge.py createOffpage '{"direction":"input","mode":"wire-net"}'

# Wire + Net 模式（输出方向）
python Cadence/capture/debug_bridge.py createOffpage '{"direction":"output","mode":"wire-net"}'

# Off-Page 连接器模式
python Cadence/capture/debug_bridge.py createOffpage '{"direction":"input","mode":"offpage"}'
python Cadence/capture/debug_bridge.py createOffpage '{"direction":"output","mode":"offpage"}'
python Cadence/capture/debug_bridge.py createOffpage '{"direction":"bidirectional","mode":"offpage"}'
```

参数说明：
- `direction`：`input` | `output` | `bidirectional`
- `mode`：`wire-net`（wire + net alias）| `offpage`（Off-Page 连接器）

Off-Page 符号（位于 `OFF-PAGE.OLB`）：
- `OFFPAGE-IN`：输入方向（→），连接点在左侧
- `OFFPAGE-OUT`：输出方向（←），连接点在左侧
- `OFFPAGE-INOUT`：双向（↔），连接点在左侧

## 关键技术细节

### Dbo 对象类型识别
- `DboPortInstScalar` — IC 引脚（pin），不是 port
- `DboWire` — 导线
- `DboPort` / `DboPortScalar` — 原理图端口（schematic port）
- 区分 pin 和 port：`isPortLikeObject` 先检查 `^DboPortInst` 正则排除 pin

### 引脚坐标获取
`DboPortInstScalar` 的坐标是**相对于父元件原点**的局部坐标，需要加上父元件绝对坐标：
- `GetHotSpot` — 引脚连线端点（优先使用）
- `GetStartPoint` — 引脚靠近元件体的一端
- 父元件通过 `GetOwner` 获取，用 `GetLocation` 取绝对坐标
- 绝对坐标 = 父元件坐标 + 引脚局部坐标

### Wire+Net 模式逻辑
1. 获取引脚 HotSpot 绝对坐标作为 wire 起点
2. 计算引脚朝向：`HotSpot - StartPoint` 的方向向量
3. Wire 从 HotSpot 沿引脚朝向延伸，长度 = net名字符数 × 0.12 + 0.4 英寸
4. Net alias 放在 wire 远端

### Off-Page 模式逻辑
1. 使用自定义 `OFF-PAGE.OLB` 库（位于脚本同目录）
2. 符号映射：input→`OFFPAGE-IN`, output→`OFFPAGE-OUT`, bidirectional→`OFFPAGE-INOUT`
3. 所有符号连接点在左侧，文字在右侧
4. 复用 `placeOffpageConnector` 放置，自动对齐到引脚
5. 支持 4 方向引脚检测，自动旋转连接器匹配引脚朝向

### 引脚方向检测与连接器旋转
- `detectPinDirection` 通过 `HotSpot - StartPoint` 差值判断引脚朝向（left/right/up/down）
- 基础符号连接点在左侧，需要旋转来匹配其他方向：
  - 左 (left) → 0°（连接点保持在左侧）
  - 右 (right) → 180°（连接点移到右侧）
  - 上 (up) → 270° 顺时针（连接点移到下方）
  - 下 (down) → 90° 顺时针（连接点移到上方）
- 旋转围绕 connector 原点（GetLocation）进行，原点不动
- Pin 连接点偏移通过 bounds 计算：`pinOff = (bMinX - originX, bMinY - originY)`
- 旋转后偏移变换：CW 90°→(y,-x), 180°→(-x,-y), 270°→(-y,x)
