const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SHIM = path.join(__dirname, '../../server/electron-shim/index.js');

const run = (script) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-unit-'));
  try {
    return spawnSync(process.execPath, ['-e', script], {
      env: { ...process.env, BRUNO_WEB_DATA: data, SHIM },
      encoding: 'utf8',
      timeout: 20000
    });
  } finally {
    fs.rmSync(data, { recursive: true, force: true });
  }
};

test('an uncaught exception is reported like Electron does, and the process keeps running', () => {
  const res = run(`
    require(process.env.SHIM).__bruno_web__.keepRunningOnUncaughtException();
    setTimeout(() => { throw new TypeError('boom in a listener'); });
    setTimeout(() => { console.log('still running'); process.exit(0); }, 100);
  `);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /still running/);
  assert.match(res.stderr, /\[dialog\] A JavaScript error occurred in the main process: Uncaught Exception:\nTypeError: boom in a listener/);
});

test('an application handler of its own takes over, as in Electron', () => {
  const res = run(`
    require(process.env.SHIM).__bruno_web__.keepRunningOnUncaughtException();
    process.on('uncaughtException', (e) => { console.log('app handler: ' + e.message); });
    setTimeout(() => { throw new Error('boom'); });
    setTimeout(() => process.exit(0), 100);
  `);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /app handler: boom/);
  assert.doesNotMatch(res.stderr, /A JavaScript error occurred/);
});

test('without it, an uncaught exception still ends the process (startup failures exit)', () => {
  const res = run(`
    require(process.env.SHIM);
    setTimeout(() => { throw new Error('failed to start'); });
    setTimeout(() => process.exit(0), 100);
  `);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /failed to start/);
});
