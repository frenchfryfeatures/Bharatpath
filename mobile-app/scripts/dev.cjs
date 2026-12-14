#!/usr/bin/env node
/**
 * `npm run dev` on every platform (BP-18).
 *
 * The script used to be `EXPO_NO_TELEMETRY=1 expo start`: an inline POSIX
 * environment assignment, which Windows' cmd.exe treats as a command, so Expo
 * never started there. This sets the variable itself and passes any further
 * arguments through (`npm run dev -- --web`).
 */
const { spawn } = require('node:child_process');

const child = spawn('npx', ['expo', 'start', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, EXPO_NO_TELEMETRY: '1' },
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
