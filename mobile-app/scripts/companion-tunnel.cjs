/**
 * Attaches companion `<prefix>-<port>.exp.direct` HTTPS tunnels onto Expo's
 * local ngrok agent (`127.0.0.1:4040..4045`) whenever Metro runs in `--tunnel`
 * mode without an explicit `EXPO_PUBLIC_API_BASE_URL`:
 *   - Backend API (`:8099` by default)
 *   - LocalStack S3 (`:54566` / `:4566` when listening locally), so presigned
 *     resume, photo, and interview audio uploads/downloads work on physical
 *     phones over `--tunnel`.
 */
const net = require('node:net');

const METRO_TUNNEL_HOST = /^([a-z0-9-]+)-\d+\.exp\.direct$/i;

function isLocalPortOpen(port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, '127.0.0.1');
  });
}

async function ensurePortTunnel({ ngrokPort, tunnels, prefix, targetPort, tunnelName, label, state }) {
  const targetHost = `${prefix}-${targetPort}.exp.direct`;
  const matching = tunnels.find((t) => {
    try {
      return new URL(t.public_url).hostname.toLowerCase() === targetHost.toLowerCase();
    } catch {
      return false;
    }
  });
  if (matching) {
    return true;
  }

  const stale = tunnels.filter((t) => t?.name && String(t.name).startsWith(tunnelName));
  for (const old of stale) {
    try {
      await fetch(`http://127.0.0.1:${ngrokPort}/api/tunnels/${encodeURIComponent(old.name)}`, {
        method: 'DELETE',
      });
    } catch {
      // Ignore cleanup errors and attempt creation below.
    }
  }

  const created = await fetch(`http://127.0.0.1:${ngrokPort}/api/tunnels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: tunnelName,
      proto: 'http',
      addr: targetPort,
      hostname: targetHost,
      bind_tls: true,
    }),
  });

  state.announced = state.announced || {};
  if (created.ok && state.announced[tunnelName] !== targetHost) {
    state.announced[tunnelName] = targetHost;
    const suffix = tunnelName.includes('api') ? '/api/v1' : '';
    console.log(
      `\n[${label}] Companion tunnel ready: https://${targetHost}${suffix} -> http://localhost:${targetPort}${suffix}\n`,
    );
  }
  return created.ok;
}

async function ensureCompanionApiTunnel({
  apiPort = 8099,
  storagePorts = [54566, 4566],
  checkLocalPort = isLocalPortOpen,
  label = 'metro',
  state = {},
} = {}) {
  const candidatePorts = new Set([apiPort, ...storagePorts]);

  for (let ngrokPort = 4040; ngrokPort <= 4045; ngrokPort += 1) {
    let data;
    try {
      const res = await fetch(`http://127.0.0.1:${ngrokPort}/api/tunnels`);
      if (!res.ok) continue;
      data = await res.json();
    } catch {
      continue;
    }

    const tunnels = Array.isArray(data?.tunnels) ? data.tunnels : [];
    const metroTunnel = tunnels.find((t) => {
      try {
        const host = new URL(t.public_url).hostname.toLowerCase();
        if (!METRO_TUNNEL_HOST.test(host)) return false;
        for (const p of candidatePorts) {
          if (host.endsWith(`-${p}.exp.direct`)) return false;
        }
        return true;
      } catch {
        return false;
      }
    });
    if (!metroTunnel) continue;

    const metroHost = new URL(metroTunnel.public_url).hostname;
    const match = METRO_TUNNEL_HOST.exec(metroHost);
    if (!match) return false;
    const prefix = match[1];

    const apiOk = await ensurePortTunnel({
      ngrokPort,
      tunnels,
      prefix,
      targetPort: apiPort,
      tunnelName: `bharatpath-api-${apiPort}`,
      label,
      state,
    });

    for (const storagePort of storagePorts) {
      try {
        if (await checkLocalPort(storagePort)) {
          await ensurePortTunnel({
            ngrokPort,
            tunnels,
            prefix,
            targetPort: storagePort,
            tunnelName: `bharatpath-storage-${storagePort}`,
            label,
            state,
          });
        }
      } catch {
        // Optional LocalStack tunnel; ignore if unavailable.
      }
    }

    return apiOk;
  }

  return false;
}

function startCompanionApiTunnelWatcher({
  apiPort = Number(process.env.BHARATPATH_API_PORT || 8099),
  label = 'metro',
  intervalMs = 2000,
} = {}) {
  if (process.env.EXPO_PUBLIC_API_BASE_URL && process.env.EXPO_PUBLIC_API_BASE_URL.trim().length > 0) {
    return null;
  }

  const state = { announced: {} };
  const tick = () => {
    ensureCompanionApiTunnel({ apiPort, label, state }).catch(() => undefined);
  };

  tick();
  const watcher = setInterval(tick, intervalMs);
  if (typeof watcher.unref === 'function') {
    watcher.unref();
  }
  return watcher;
}

module.exports = {
  ensureCompanionApiTunnel,
  startCompanionApiTunnelWatcher,
};
