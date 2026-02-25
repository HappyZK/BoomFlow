const fs = require('fs');
const os = require('os');
const path = require('path');

async function sleep(ms){return new Promise(r=>setTimeout(r,ms));}

async function main(){
  const expr = process.argv.slice(2).join(' ').trim();
  if(!expr){
    console.error('usage: node send-bridge-command.cjs <skill-expr>');
    process.exit(1);
  }
  const bridgeDir = path.join(os.tmpdir(), 'boomskill_bridge');
  const cmdPath = path.join(bridgeDir, 'bridge.cmd');
  if(!fs.existsSync(bridgeDir)){
    console.error('bridgeDir missing:', bridgeDir);
    process.exit(2);
  }
  if(fs.existsSync(cmdPath)){
    console.error('bridge busy:', cmdPath);
    process.exit(3);
  }

  const reqId = `${Date.now()}-${Math.random().toString(16).slice(2,10)}`;
  const ackPath = path.join(bridgeDir, `ack-${reqId}.txt`);
  const tmpPath = path.join(bridgeDir, `bridge-${reqId}.tmp`);
  const payload = `${reqId}\n${ackPath.replace(/\\/g,'/')}\n${expr}\n`;

  fs.writeFileSync(tmpPath, payload, 'utf8');
  fs.renameSync(tmpPath, cmdPath);

  const t0 = Date.now();
  while(Date.now() - t0 < 15000){
    if(fs.existsSync(ackPath)) break;
    await sleep(50);
  }

  if(!fs.existsSync(ackPath)){
    console.error('ack timeout');
    process.exit(4);
  }

  const text = String(fs.readFileSync(ackPath,'utf8')||'').trim();
  try{ fs.unlinkSync(ackPath);}catch{}
  console.log(text);
}

main().catch((e)=>{console.error(e&&e.stack?e.stack:String(e));process.exit(9);});
