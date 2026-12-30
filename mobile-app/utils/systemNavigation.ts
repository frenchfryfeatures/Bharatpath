export type SystemBarTone = 'light' | 'dark';

export function systemNavigationLayout(height: number, bottomInset: number, tone: SystemBarTone = 'light') {
  const bottom = Number.isFinite(bottomInset) ? Math.min(Math.max(0, bottomInset), Math.max(0, height)) : 0;
  return { bottom, contentHeight: Math.max(0, height - bottom), backgroundColor: tone === 'dark' ? '#000000' : '#FFFFFF', buttonStyle: tone === 'dark' ? 'light' as const : 'dark' as const };
}

/** Pages whose content scrolls on behind the phone's own bar. Whatever they pin to the bottom makes room for it (`insets.bottom`). */
const SCROLLS_BEHIND = new Set([
  '/home', '/jobs', '/board', '/you', '/application-detail', '/application-sent', '/notifications', '/who-has-seen-me',
  '/college', '/courses', '/course-detail', '/addons', '/saved-jobs', '/job-preferences', '/profile-insights', '/profile-details',
  '/privacy-policy', '/terms', '/refer-earn', '/rewards', '/score', '/score-details', '/score-improve', '/streak', '/subscription',
  '/resume-history', '/interview-sessions', '/interview-report', '/device-check', '/ai-interviews', '/mock-interview', '/video-setup',
]);
/** What is pinned to the bottom of these is not the colour of the page. */
const PINNED: Record<string, string> = {
  '/job-detail': '#F1EDFB', '/external-jobs': '#F1EDFB',
  '/course-detail': '#FFFFFF', '/mock-interview': '#FFFFFF', '/video-setup': '#FFFFFF', '/ai-interview': '#FFFFFF',
};
/** How the page shown ends: the colour under the phone's bar, or the page itself. */
export const pageBottom = (path: string) => ({ behind: SCROLLS_BEHIND.has(path), color: PINNED[path] ?? '#FFFCF7' });
/** Three buttons are taller than a line, and nothing is read or pressed behind them. */
export const SLIM_BAR = 36;
