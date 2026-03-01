const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * TCP 客户端：发送触发信号到 Allegro
 */
async function sendTriggerViaTcp(requestId, port, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    let settled = false;

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      client.destroy();
      if (err) reject(err);
      else resolve(result);
    };

    const timer = setTimeout(() => {
      finish(new Error('TCP trigger timeout'));
    }, timeoutMs);

    client.connect(port, '127.0.0.1', () => {
      client.write(`TRIGGER:${requestId}\n`);
    });

    let data = '';
    client.on('data', (chunk) => {
      data += chunk.toString();
      if (data.includes('\n')) {
        clearTimeout(timer);
        const line = data.trim();
        if (line.startsWith('ACK:')) {
          const ackId = line.substring(4);
          if (ackId === requestId) {
            finish(null, true);
          } else {
            finish(new Error(`Request ID mismatch: ${ackId} !== ${requestId}`));
          }
        } else {
          finish(new Error(`Unexpected response: ${line}`));
        }
      }
    });

    client.on('error', (err) => {
      clearTimeout(timer);
      finish(err);
    });

    client.on('close', () => {
      clearTimeout(timer);
      if (!settled) {
        finish(new Error('Connection closed without response'));
      }
    });
  });
}

/**
 * 读取 Allegro 的 TCP 端口
 */
function readBridgePort(bridgeDir) {
  const portFile = path.join(bridgeDir, 'bridge.port');
  if (!fs.existsSync(portFile)) {
    return null;
  }
  try {
    const content = fs.readFileSync(portFile, 'utf8').trim();
    const port = parseInt(content, 10);
    return port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

/**
 * 检查 TCP 服务是否可用
 */
async function isTcpBridgeAvailable(bridgeDir) {
  const port = readBridgePort(bridgeDir);
  if (!port) return false;

  return new Promise((resolve) => {
    const client = new net.Socket();
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      client.destroy();
      resolve(result);
    };

    const timer = setTimeout(() => finish(false), 1000);

    client.connect(port, '127.0.0.1', () => {
      client.write('PING\n');
    });

    client.on('data', (chunk) => {
      clearTimeout(timer);
      const data = chunk.toString().trim();
      finish(data === 'PONG');
    });

    client.on('error', () => {
      clearTimeout(timer);
      finish(false);
    });
  });
}

/**
 * 改进的 runViaBridge - TCP 触发版本
 */
async function runViaBridgeTcp(commandExpr, { timeoutMs = 45000, bridgeDir } = {}) {
  if (!bridgeDir) {
    bridgeDir = path.join(os.tmpdir(), 'boomskill_bridge');
  }

  const bridgeCmdPath = path.join(bridgeDir, 'bridge.cmd');

  // 检查是否繁忙
  if (fs.existsSync(bridgeCmdPath)) {
    try {
      const ageMs = Date.now() - fs.statSync(bridgeCmdPath).mtimeMs;
      if (ageMs > 30000) {
        fs.unlinkSync(bridgeCmdPath);
        console.log('[bridge] Removed stale command file.');
      }
    } catch {}
  }

  if (fs.existsSync(bridgeCmdPath)) {
    throw new Error('Bridge is busy. Please wait and retry.');
  }

  // 读取 TCP 端口
  const port = readBridgePort(bridgeDir);
  if (!port) {
    throw new Error('Bridge TCP port not found. Ensure Allegro bridge is running.');
  }

  const requestId = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const ackPath = path.join(bridgeDir, `ack-${requestId}.txt`);
  const tmpCmdPath = path.join(bridgeDir, `bridge-${requestId}.tmp`);

  // 1. 写入命令文件
  const payload = `${requestId}\n${ackPath.replace(/\\/g, '/')}\n${commandExpr}\n`;
  fs.writeFileSync(tmpCmdPath, payload, 'utf8');
  fs.renameSync(tmpCmdPath, bridgeCmdPath);
  console.log(`[bridge] Command queued: ${requestId}`);

  try {
    // 2. 发送 TCP 触发信号
    await sendTriggerViaTcp(requestId, port, 5000);
    console.log(`[bridge] Trigger sent: ${requestId}`);

    // 3. 等待 ack 文件（使用轮询，因为已经触发了）
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      if (fs.existsSync(ackPath)) {
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    if (!fs.existsSync(ackPath)) {
      throw new Error('Timeout waiting for ack file');
    }

    // 4. 读取结果
    const text = fs.readFileSync(ackPath, 'utf8').trim();
    fs.unlinkSync(ackPath);

    if (!text || text.toUpperCase() === 'OK' || text.toUpperCase().startsWith('OK:')) {
      console.log(`[bridge] Request done: ${requestId} (${text || 'OK'})`);
      return { ok: true, via: 'tcp', status: text || 'OK' };
    }

    throw new Error(`Execution failed: ${text}`);

  } catch (error) {
    // 清理
    try {
      if (fs.existsSync(bridgeCmdPath)) {
        const firstLine = fs.readFileSync(bridgeCmdPath, 'utf8').split(/\r?\n/, 1)[0].trim();
        if (firstLine === requestId) {
          fs.unlinkSync(bridgeCmdPath);
        }
      }
    } catch {}

    throw error;
  }
}

// 测试代码
async function main() {
  const expr = process.argv.slice(2).join(' ').trim() || 'printf("Hello from TCP bridge!\\n")';

  try {
    const bridgeDir = path.join(os.tmpdir(), 'boomskill_bridge');

    // 检查 TCP 可用性
    const available = await isTcpBridgeAvailable(bridgeDir);
    console.log(`TCP bridge available: ${available}`);

    if (!available) {
      console.error('TCP bridge not available. Ensure Allegro is running with TCP server.');
      process.exit(1);
    }

    // 执行命令
    const result = await runViaBridgeTcp(expr, { bridgeDir });
    console.log('Result:', result);

  } catch (error) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  sendTriggerViaTcp,
  readBridgePort,
  isTcpBridgeAvailable,
  runViaBridgeTcp
};
