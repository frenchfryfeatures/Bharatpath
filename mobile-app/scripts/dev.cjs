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

const args = process.argv.slice(2);
const usesTunnel = args.includes('--tunnel');
const apiPort = Number(process.env.BHARATPATH_API_PORT || 8099);

const child = spawn('npx', ['expo', 'start', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, EXPO_NO_TELEMETRY: '1' },
});

let watcher = null;
if (usesTunnel && !process.env.EXPO_PUBLIC_API_BASE_URL) {
  let lastHostname = null;
  const ensureApiTunnel = async () => {
    for (let port = 4040; port <= 4045; port += 1) {
      let data;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/tunnels`);
        if (!res.ok) continue;
        data = await res.json();
      } catch {
        continue;
      }
      const tunnels = Array.isArray(data?.tunnels) ? data.tunnels : [];
      const metroTunnel = tunnels.find((t) => {
        try {
          const host = new URL(t.public_url).hostname;
          return /^([a-z0-9-]+)-\d+\.exp\.direct$/i.test(host) && !host.endsWith(`-${apiPort}.exp.direct`);
        } catch {
          return false;
        }
      });
      if (!metroTunnel) continue;

      const metroHost = new URL(metroTunnel.public_url).hostname;
      const match = /^([a-z0-9-]+)-\d+\.exp\.direct$/i.exec(metroHost);
      if (!match) return;
      const apiHostname = `${match[1]}-${apiPort}.exp.direct`;
      const existing = tunnels.some((t) => {
        try {
          return new URL(t.public_url).hostname.toLowerCase() === apiHostname.toLowerCase();
        } catch {
          return false;
        }
      });
      if (existing) return;

      const created = await fetch(`http://127.0.0.1:${port}/api/tunnels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `bharatpath-api-${apiPort}`,
          proto: 'http',
          addr: apiPort,
          hostname: apiHostname,
          bind_tls: true,
        }),
      });
      if (created.ok && lastHostname !== apiHostname) {
        lastHostname = apiHostname;
        console.log(`\n[dev] Backend API tunnel ready: https://${apiHostname}/api/v1 -> http://localhost:${apiPort}/api/v1\n`);
      }
      return;
    }
  };
  watcher = setInterval(() => {
    ensureApiTunnel().catch(() => undefined);
  }, 2000);
  watcher.unref();
}

child.on('exit', (code, signal) => {
  if (watcher) clearInterval(watcher);
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
