const { getDefaultConfig } = require('expo/metro-config');
const { startCompanionApiTunnelWatcher } = require('./scripts/companion-tunnel.cjs');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Cap Metro transform workers so high-core machines don't spawn too many
// parallel Node jest-worker processes and exhaust system RAM (ENOMEM).
config.maxWorkers = 2;

// When `npx expo start --tunnel` is run directly (bypassing `scripts/dev.cjs`),
// automatically attach the companion `<prefix>-8099.exp.direct` backend tunnel
// onto Expo's ngrok agent in the main Metro server process only.
const usesTunnel = process.argv.some((arg) => arg === '--tunnel' || arg.startsWith('--tunnel='));
const isExpoExport = process.argv.includes('export');
if (
  usesTunnel &&
  !isExpoExport &&
  !process.env.JEST_WORKER_ID &&
  !process.env.CI &&
  !process.env.BHARATPATH_COMPANION_TUNNEL_ACTIVE
) {
  startCompanionApiTunnelWatcher({ label: 'metro' });
}

module.exports = config;
