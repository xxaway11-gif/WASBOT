const { spawn } = require('node:child_process');
const { existsSync, writeFileSync } = require('node:fs');
const path = require('node:path');

// Optional VPS / panel launcher (Render continues using `npm start` -> `node server.ts`).
// Set SESSION_ID in your Render/VPS environment variables OR paste it inside config.env.
const SESSION_ID = process.env.SESSION_ID || '';

let nodeRestartCount = 0;
const maxNodeRestarts = 5;
const restartWindowMs = 30000;
let lastRestartTime = Date.now();

const configPath = path.resolve(process.cwd(), 'config.env');
if (SESSION_ID && !existsSync(configPath)) {
  writeFileSync(configPath, `VPS=true\nSESSION_ID=${SESSION_ID}\n`, 'utf-8');
}

function startWasbot() {
  const child = spawn(process.execPath, ['server.ts'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || 'production',
      ...(SESSION_ID ? { SESSION_ID } : {}),
    },
  });

  child.on('exit', (code) => {
    if (code === 0 || code === null) return;
    const now = Date.now();
    if (now - lastRestartTime > restartWindowMs) {
      nodeRestartCount = 0;
    }
    lastRestartTime = now;
    nodeRestartCount += 1;

    if (nodeRestartCount > maxNodeRestarts) {
      console.error('WASBOT process restarted too many times in 30s. Stopping retries.');
      process.exit(1);
    }

    console.log(`WASBOT exited with code ${code}. Restarting... (Attempt ${nodeRestartCount}/${maxNodeRestarts})`);
    setTimeout(startWasbot, 1500);
  });
}

startWasbot();
