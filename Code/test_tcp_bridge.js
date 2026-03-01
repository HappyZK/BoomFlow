#!/usr/bin/env node
/**
 * TCP Bridge 测试脚本
 *
 * 用途：验证 TCP Bridge 通信是否正常工作
 *
 * 使用方法：
 *   node Code/test_tcp_bridge.js
 *
 * 前提条件：
 *   1. Allegro 已启动并加载 boomskill_bridge.il
 *   2. TCP Server 正在运行（端口信息在 bridge.ready 中）
 */

const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

// 读取端口
const readyFile = path.join(os.tmpdir(), 'boomskill_bridge', 'bridge.ready');
try {
  const content = fs.readFileSync(readyFile, 'utf8');
  console.log('bridge.ready content:', content.trim());

  const match = content.match(/tcp (\d+)/);
  if (!match) {
    console.error('No TCP port found in bridge.ready');
    process.exit(1);
  }

  const port = parseInt(match[1]);
  console.log(`\nConnecting to TCP bridge on port ${port}...`);

  const client = net.connect(port, '127.0.0.1', () => {
    console.log('✓ Connected!');

    const request = JSON.stringify({
      id: 'test-' + Date.now(),
      command: 'axlVersion()',
      timeout: 5000
    }) + '\n';

    console.log('\nSending request:', request.trim());
    client.write(request);
  });

  client.on('data', (data) => {
    console.log('\n✓ Response received:', data.toString().trim());
    client.end();
    console.log('\n✓ TCP communication verified!');
  });

  client.on('error', (err) => {
    console.error('\n✗ Error:', err.message);
    process.exit(1);
  });

  client.on('end', () => {
    process.exit(0);
  });

} catch (error) {
  console.error('Error:', error.message);
  process.exit(1);
}
