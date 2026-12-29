import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from './client';

export type ReferralSummary = {
  code: string;
  link: string;
  points: number;
  points_per_payment: number;
  registrations: number;
  paid: number;
  pending: number;
  eligible: number;
  history: { reference: string; registered_at: string; status: string; points: number }[];
};

export function referrals(offset: number) {
  return apiRequest<ReferralSummary>(`/candidate/referrals?offset=${offset}`);
}

const key = '@bharatpath:pending_invite';
type Invite = {
  code: string;
  journey_id?: string;
  email?: string;
  expires: number;
  tags?: Record<string, string>;
};
let pendingClick: Promise<Invite> | undefined;

export async function readInvite(): Promise<Invite | undefined> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(key)) ?? 'null');
    if (typeof saved?.code === 'string' && saved.expires > Date.now()) return saved;
  } catch { /* A missing invite never prevents ordinary sign-in. */ }
}

async function track(event: 'click' | 'start', invite: Invite) {
  return apiRequest<{ journey_id: string }>('/auth/referrals', {
    method: 'POST', skipAuthRefresh: true,
    body: { ...invite.tags, event, code: invite.code, journey_id: invite.journey_id },
  });
}

function fresh(code: string): Invite {
  return { code, expires: Date.now() + 30 * 86400000 };
}

export function captureInvite(code: string, journey: string | undefined, tags: Record<string, string>) {
  // A handoff from web already has a click. Direct app links need their own.
  pendingClick = (async () => {
    const invite = { ...fresh(code), tags };
    if (journey && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(journey)) {
      invite.journey_id = journey;
    } else {
      const result = await track('click', invite).catch(() => undefined);
      invite.journey_id = result?.journey_id;
    }
    await AsyncStorage.setItem(key, JSON.stringify(invite)).catch(() => undefined);
    return invite;
  })();
}

export async function beginInvite(raw: string, email: string) {
  const code = raw.trim().toUpperCase();
  const saved = (await pendingClick) ?? (await readInvite());
  pendingClick = undefined;
  if (!code) {
    await AsyncStorage.removeItem(key).catch(() => undefined);
    return;
  }
  const invite = saved?.code === code ? saved : fresh(code);
  const ticket = await track('start', invite);
  await AsyncStorage.setItem(key, JSON.stringify({
    ...invite, ...ticket, email: email.trim().toLowerCase(),
  }));
}

export async function resolveIdentity<T>(token: string, email: string) {
  const invite = await readInvite();
  if (!invite?.journey_id || invite.email !== email) {
    return apiRequest<T>('/auth/me', { token });
  }
  const me = await apiRequest<T>('/auth/referrals/complete', {
    method: 'POST', token, body: { journey_id: invite.journey_id },
  });
  await AsyncStorage.removeItem(key).catch(() => undefined);
  return me;
}

/** A friend's code typed on the plans page, after the account was made. */
export function claimReferral(code: string) {
  return apiRequest<void>('/candidate/referrals/claim', { method: 'POST', body: { code } });
}
