// bridge_ipc_server.ps1 - TCP Server for Allegro
param([string]$BridgeDir, [int]$Port = 0)

$ErrorActionPreference = 'Stop'

# 创建 TCP Listener（端口 0 表示自动分配）
$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
$actualPort = $listener.LocalEndpoint.Port

# 写入端口信息到文件，让 Electron 知道
$portFile = Join-Path $BridgeDir 'bridge.port'
[System.IO.File]::WriteAllText($portFile, "$actualPort")

# 写入 ready 文件
$readyFile = Join-Path $BridgeDir 'bridge.ready'
[System.IO.File]::WriteAllText($readyFile, "ready tcp $actualPort`n")

[Console]::Out.WriteLine("READY:$actualPort")
[Console]::Out.Flush()

# 主循环
while ($true) {
    try {
        # 等待客户端连接（阻塞）
        $client = $listener.AcceptTcpClient()
        $stream = $client.GetStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $writer = New-Object System.IO.StreamWriter($stream)
        $writer.AutoFlush = $true

        # 读取请求
        $line = $reader.ReadLine()
        if ($line) {
            $parts = $line -split ':', 2
            $command = $parts[0]
            $requestId = if ($parts.Length -gt 1) { $parts[1] } else { '' }

            if ($command -eq 'TRIGGER' -and $requestId) {
                # 通知 SKILL 处理命令
                [Console]::Out.WriteLine("REQUEST:$requestId")
                [Console]::Out.Flush()

                # 等待 SKILL 完成（通过 stdin 接收）
                # 这里简化处理：立即返回 ACK，让 Electron 去读 ack 文件
                $writer.WriteLine("ACK:$requestId")
            }
            elseif ($command -eq 'PING') {
                $writer.WriteLine("PONG")
            }
        }

        $reader.Close()
        $writer.Close()
        $stream.Close()
        $client.Close()

    } catch {
        [Console]::Error.WriteLine("TCP error: $_")
        Start-Sleep -Milliseconds 100
    }
}

$listener.Stop()
