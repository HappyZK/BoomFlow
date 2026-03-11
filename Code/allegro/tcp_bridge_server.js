#!/usr/bin/env node
/**
 * TCP Bridge Server - Allegro <-> Electron 通信桥梁
 *
 * 工作原理：
 * 1. 由 Allegro SKILL 通过 ipcBeginProcess 启动
 * 2. 监听固定端口 8330（可通过环境变量 BOOMSKILL_TCP_PORT 覆盖）
 * 3. 接收 Electron 的命令请求，通过 stdout 转发给 Allegro
 * 4. 接收 Allegro 的响应（通过 stdin），转发回 Electron
 *
 * 安全机制 — Challenge-Response 认证：
 * 每个 TCP 连接建立后，server 立即发送一个随机 challenge。
 * 客户端必须在首条请求中携带 HMAC-SHA256(challenge, SHARED_KEY) 签名。
 * SHARED_KEY 硬编码在 tcp_bridge_server.js 和 electron/main.cjs 中，
 * 逆向门槛远高于读文件，且不产生任何磁盘文件。
 */

const crypto = require('crypto');
const net = require('net');
const readline = require('readline');

// 固定端口（可通过环境变量覆盖）
const FIXED_PORT = parseInt(process.env.BOOMSKILL_TCP_PORT || '8330', 10);
const BRIDGE_SIGNATURE = 'boomskill-allegro-bridge';

/**
 * 共享 HMAC 密钥 — 与 Electron main.cjs 中的 BRIDGE_HMAC_KEY 保持一致。
 * 用于 Challenge-Response 握手，防止非授权进程连接桥接端口。
 */
const BRIDGE_HMAC_KEY = 'boomskill-bridge-hmac-v1-9f3a7c2e8d1b';

// 存储活跃的请求
const pendingRequests = new Map();

// 每个连接的认证状态
const socketAuthState = new WeakMap();

function generateChallenge() {
  return crypto.randomBytes(16).toString('hex');
}

function computeHmac(challenge) {
  return crypto.createHmac('sha256', BRIDGE_HMAC_KEY).update(challenge).digest('hex');
}

// 创建 TCP 服务器
const server = net.createServer((socket) => {
  const clientAddr = `${socket.remoteAddress}:${socket.remotePort}`;
  process.stderr.write(`[TCP] Client connected: ${clientAddr}\n`);

  // 生成 challenge 并发送给客户端
  const challenge = generateChallenge();
  socketAuthState.set(socket, { authenticated: false, challenge });
  socket.write(JSON.stringify({ challenge }) + '\n');

  let buffer = '';

  socket.on('data', (chunk) => {
    buffer += chunk.toString();

    // 处理完整的 JSON 消息（以换行符分隔）
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);

      if (!line.trim()) continue;

      try {
        const request = JSON.parse(line);
        const { id, command, timeout } = request;

        if (!id || !command) {
          socket.write(JSON.stringify({
            id: id || 'unknown',
            error: 'INVALID_REQUEST',
            message: 'Missing id or command'
          }) + '\n');
          continue;
        }

        // Challenge-Response 认证
        const authState = socketAuthState.get(socket);
        if (!authState || !authState.authenticated) {
          // 首条请求必须携带 hmac 字段
          const expectedHmac = computeHmac(authState ? authState.challenge : '');
          if (!request.hmac || request.hmac !== expectedHmac) {
            socket.write(JSON.stringify({
              id,
              error: 'AUTH_FAILED',
              message: 'Challenge-Response authentication failed'
            }) + '\n');
            socket.destroy();
            return;
          }
          // 认证通过
          authState.authenticated = true;
          process.stderr.write(`[TCP] Client authenticated: ${clientAddr}\n`);
        }

        // 存储请求，等待 Allegro 响应
        if (String(command).trim().toLowerCase() === 'ping') {
          const endpoint = server.address();
          const activePort =
            endpoint && typeof endpoint === 'object' && Number.isInteger(endpoint.port)
              ? endpoint.port
              : FIXED_PORT;
          socket.write(
            JSON.stringify({
              id,
              status: 'OK',
              result: {
                pong: true,
                bridge: BRIDGE_SIGNATURE,
                port: activePort
              }
            }) + '\n'
          );
          continue;
        }

        pendingRequests.set(id, {
          socket,
          timestamp: Date.now(),
          timeout: timeout || 45000
        });

        // 通过 stdout 发送给 Allegro
        console.log(`REQUEST:${id}:${command}`);
        process.stderr.write(`[TCP] Request received: ${id}\n`);

      } catch (error) {
        socket.write(JSON.stringify({
          id: 'parse-error',
          error: 'PARSE_ERROR',
          message: error.message
        }) + '\n');
      }
    }
  });

  socket.on('error', (error) => {
    process.stderr.write(`Socket error: ${error.message}\n`);
  });

  // 使用 close 而非 end：socket.destroy() 不一定触发 end，但一定触发 close
  socket.on('close', () => {
    process.stderr.write(`[TCP] Client disconnected: ${clientAddr}\n`);
    // 清理该 socket 的所有待处理请求
    for (const [id, req] of pendingRequests.entries()) {
      if (req.socket === socket) {
        pendingRequests.delete(id);
      }
    }
  });
});

// 监听固定端口
server.listen(FIXED_PORT, '127.0.0.1', () => {
  const port = server.address().port;
  // 通过 stdout 告诉 Allegro 端口号
  console.log(`READY:${port}`);
  process.stderr.write(`[TCP] Server listening on port ${port}\n`);
});

// 监听 stdin，接收 Allegro 的响应
const rl = readline.createInterface({
  input: process.stdin,
  terminal: false
});

rl.on('line', (line) => {
  if (!line.trim()) return;

  try {
    // 格式: RESPONSE:requestId:status:result
    const match = line.match(/^RESPONSE:([^:]+):([^:]+):(.*)$/);
    if (!match) {
      process.stderr.write(`Invalid response format: ${line}\n`);
      return;
    }

    const [, requestId, status, result] = match;
    const pending = pendingRequests.get(requestId);

    if (!pending) {
      process.stderr.write(`No pending request for id: ${requestId}\n`);
      return;
    }

    // 发送响应给 Electron
    if (pending.socket.writable) {
      pending.socket.write(JSON.stringify({
        id: requestId,
        status,
        result
      }) + '\n');
      process.stderr.write(`[TCP] Response sent: ${requestId}\n`);
    } else {
      process.stderr.write(`[TCP] Socket not writable for: ${requestId}\n`);
    }

    // 清理
    pendingRequests.delete(requestId);

  } catch (error) {
    process.stderr.write(`Error processing response: ${error.message}\n`);
  }
});

// 超时检查（每秒检查一次）
setInterval(() => {
  const now = Date.now();
  for (const [id, req] of pendingRequests.entries()) {
    if (now - req.timestamp > req.timeout) {
      // 尝试发送超时响应（socket 可能已关闭）
      try {
        req.socket.write(JSON.stringify({
          id,
          error: 'TIMEOUT',
          message: 'Request timed out'
        }) + '\n');
      } catch (err) {
        process.stderr.write(`[TCP] Failed to send timeout response: ${err.message}\n`);
      }
      pendingRequests.delete(id);
      process.stderr.write(`[TCP] Request timeout: ${id}\n`);
    }
  }
}, 1000);

// 错误处理
server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    process.stderr.write(`[TCP] Port ${FIXED_PORT} is already in use.\n`);
  }
  process.stderr.write(`Server error: ${error.message}\n`);
  process.exit(1);
});

process.on('SIGTERM', () => {
  server.close();
  process.exit(0);
});

process.on('SIGINT', () => {
  server.close();
  process.exit(0);
});
