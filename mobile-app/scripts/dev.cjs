#!/usr/bin/env node
/**
 * `npm run dev` on every platform (BP-18).
 *
 * Sets `EXPO_NO_TELEMETRY=1` cross-platform and forwards arguments to `expo start`.
 * When `--tunnel` is active without an explicit `EXPO_PUBLIC_API_BASE_URL`, attaches
 * a companion `<prefix>-8099.exp.direct` HTTPS tunnel onto Expo's ngrok agent so
 * physical phones on `--tunnel` can reach the local `:8099` backend instead of timing out.
 */
const { spawn } = require('node:child_process');
const { startCompanionApiTunnelWatcher } = require('./companion-tunnel.cjs');

const args = process.argv.slice(2);
const usesTunnel = args.some((arg) => arg === '--tunnel' || arg.startsWith('--tunnel='));
const apiPort = Number(process.env.BHARATPATH_API_PORT || 8099);

const watcher = usesTunnel
  ? startCompanionApiTunnelWatcher({ apiPort, label: 'dev' })
  : null;

const child = spawn('npx', ['expo', 'start', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    EXPO_NO_TELEMETRY: '1',
    ...(watcher ? { BHARATPATH_COMPANION_TUNNEL_ACTIVE: '1' } : {}),
  },
});

child.on('exit', (code, signal) => {
  if (watcher) clearInterval(watcher);
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
