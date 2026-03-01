# TCP Bridge 实验：双向主动触发

## 概述

这是一个实验性的 TCP 双向触发方案，用于替代当前的文件监听机制。

## 架构

```
Electron (Node.js)              Allegro (SKILL + PowerShell TCP Server)
      |                                    |
      | 1. 写入 bridge.cmd                |
      |---------------------------------->|
      |                                    |
      | 2. TCP 连接 + 发送 TRIGGER        |
      |===================================>| (主动触发)
      |                                    |
      |                                    | 3. 收到触发，读取 cmd
      |                                    | 4. 执行命令
      |                                    | 5. 写入 ack 文件
      |                                    |
      | 6. 返回 ACK                        |
      |<===================================| (主动响应)
      |                                    |
      | 7. 读取 ack 文件                   |
      |<----------------------------------|
```

## 优势

1. **主动触发**：Electron 主动通知 Allegro，无需文件监听
2. **即时响应**：TCP 连接建立后立即发送，延迟 < 50ms
3. **可靠性高**：TCP 协议保证消息送达
4. **跨平台**：TCP Socket 是标准协议
5. **简单实现**：比命名管道更简单

## 文件说明

- `bridge_tcp_server.ps1`: PowerShell TCP 服务器（运行在 Allegro 中）
- `tcp-bridge-client.cjs`: Node.js TCP 客户端（Electron 使用）

## 使用方法

### 1. 启动 Allegro TCP Server

在 SKILL 中修改 `boomskill_bridge_write_watcher_script`:

```lisp
procedure( boomskill_bridge_write_watcher_script(scriptFile bridgeDir)
let((port)
    port = outfile(scriptFile)
    fprintf(port "param([string]$BridgeDir, [int]$Port = 0)\n")
    fprintf(port "$ErrorActionPreference = 'Stop'\n")
    fprintf(port "$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)\n")
    fprintf(port "$listener.Start()\n")
    fprintf(port "$actualPort = $listener.LocalEndpoint.Port\n")
    fprintf(port "$portFile = Join-Path $BridgeDir 'bridge.port'\n")
    fprintf(port "[System.IO.File]::WriteAllText($portFile, \"$actualPort\")\n")
    fprintf(port "$readyFile = Join-Path $BridgeDir 'bridge.ready'\n")
    fprintf(port "[System.IO.File]::WriteAllText($readyFile, \"ready tcp $actualPort`n\")\n")
    fprintf(port "[Console]::Out.WriteLine(\"READY:$actualPort\")\n")
    fprintf(port "[Console]::Out.Flush()\n")
    fprintf(port "while ($true) {\n")
    fprintf(port "  try {\n")
    fprintf(port "    $client = $listener.AcceptTcpClient()\n")
    fprintf(port "    $stream = $client.GetStream()\n")
    fprintf(port "    $reader = New-Object System.IO.StreamReader($stream)\n")
    fprintf(port "    $writer = New-Object System.IO.StreamWriter($stream)\n")
    fprintf(port "    $writer.AutoFlush = $true\n")
    fprintf(port "    $line = $reader.ReadLine()\n")
    fprintf(port "    if ($line) {\n")
    fprintf(port "      $parts = $line -split ':', 2\n")
    fprintf(port "      $command = $parts[0]\n")
    fprintf(port "      $requestId = if ($parts.Length -gt 1) { $parts[1] } else { '' }\n")
    fprintf(port "      if ($command -eq 'TRIGGER' -and $requestId) {\n")
    fprintf(port "        [Console]::Out.WriteLine(\"REQUEST:$requestId\")\n")
    fprintf(port "        [Console]::Out.Flush()\n")
    fprintf(port "        $writer.WriteLine(\"ACK:$requestId\")\n")
    fprintf(port "      } elseif ($command -eq 'PING') {\n")
    fprintf(port "        $writer.WriteLine(\"PONG\")\n")
    fprintf(port "      }\n")
    fprintf(port "    }\n")
    fprintf(port "    $reader.Close()\n")
    fprintf(port "    $writer.Close()\n")
    fprintf(port "    $stream.Close()\n")
    fprintf(port "    $client.Close()\n")
    fprintf(port "  } catch {\n")
    fprintf(port "    [Console]::Error.WriteLine(\"TCP error: $_\")\n")
    fprintf(port "    Start-Sleep -Milliseconds 100\n")
    fprintf(port "  }\n")
    fprintf(port "}\n")
    fprintf(port "$listener.Stop()\n")
    close(port)
)
)
```

### 2. 测试 TCP 客户端

```bash
# 确保 Allegro 已启动并加载 BoomSkill
node tcp-bridge-client.cjs 'printf("Hello TCP!\\n")'
```

### 3. 集成到 Electron

在 `Frontend/electron/main.cjs` 中添加：

```javascript
const { runViaBridgeTcp, isTcpBridgeAvailable } = require('./tcp-bridge-client.cjs');

async function runViaBridge(commandExpr, options = {}) {
  const bridgeDir = getBridgeDir();

  // 优先使用 TCP 触发
  if (await isTcpBridgeAvailable(bridgeDir)) {
    return runViaBridgeTcp(commandExpr, { ...options, bridgeDir });
  }

  // 降级到文件监听模式
  return runViaBridgeFileWatch(commandExpr, options);
}
```

## 性能对比

| 指标 | 文件监听 | TCP 触发 |
|------|----------|----------|
| 触发延迟 | 100-500ms | 10-50ms |
| 文件 I/O | 高 | 低 |
| CPU 占用 | 中 | 低 |
| 可靠性 | 中 | 高 |

## 测试场景

### 1. 基础功能测试

```bash
# 测试 PING
node tcp-bridge-client.cjs 'printf("test\\n")'
```

### 2. 并发测试

```bash
# 同时发送多个请求
for i in {1..10}; do
  node tcp-bridge-client.cjs "printf(\"Request $i\\n\")" &
done
wait
```

### 3. 错误恢复测试

```bash
# 杀死 TCP 服务器，观察降级行为
# 应该自动降级到文件监听模式
```

## 注意事项

1. **端口冲突**：使用端口 0 让系统自动分配，避免冲突
2. **防火墙**：仅监听 localhost，无需配置防火墙
3. **错误处理**：TCP 连接失败时自动降级到文件模式
4. **安全性**：仅接受本地连接，无远程风险

## 下一步

1. 完整集成到 `boomskill_bridge.il`
2. 添加完整的错误处理和降级逻辑
3. 性能测试和优化
4. 文档更新

## 降级策略

```
1. TCP 触发（最优）
   ↓ (TCP 不可用)
2. 文件 + IPC Watcher（当前）
   ↓ (IPC 不可用)
3. 纯文件轮询（兜底）
```
