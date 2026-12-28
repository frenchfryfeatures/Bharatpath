/**
 * What Home still has to do for a member (2026-12-28): the card about their
 * profile and resume, the score that starts after paying, and its first reveal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { finishOnboarding, getOnboardingState, type OnboardingState } from '@/services/api/onboardingState';
import { getRevealMark, setRevealMark, type RevealMark } from '@/services/storage/scoreReveal';
import type { MissingScore } from '@/screens/score/score-view';

const ASK_EVERY_MS = 10_000;
/** Ten minutes. After that it is asked again when Home is next opened. */
const MOST_ASKS = 60;

export function useHomeSetup({ userId, score, missingScore, refreshScore, openScore }: {
  userId: string | null | undefined;
  score?: number;
  missingScore?: MissingScore | null;
  refreshScore: () => unknown;
  openScore?: () => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<OnboardingState | null>(null);
  const [mark, setMark] = useState<RevealMark | null>(null);
  const refresh = useRef(refreshScore);
  refresh.current = refreshScore;
  const asking = useRef(false);

  const load = useCallback(async () => {
    if (!userId || asking.current) return;
    asking.current = true;
    try {
      setMark(await getRevealMark(userId));
      const next = await getOnboardingState();
      setState(next);
      if (!next.score_due) return;
      // They paid and approved a resume, and the app closed before it was sent.
      setState(await finishOnboarding());
      await setRevealMark(userId, 'waiting');
      setMark('waiting');
      refresh.current();
    } catch { /* what was read before stays, and the next visit asks again */ } finally {
      asking.current = false;
    }
  }, [userId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // Decided by the first answer about their score, and never by a failed one.
  const kind = missingScore?.kind;
  const first: RevealMark | null = score != null ? 'seen' : kind === 'pending' || kind === 'ask' ? 'waiting' : null;
  useEffect(() => {
    if (!userId || !first) return;
    let left = false;
    void getRevealMark(userId).then(async (kept) => {
      if (!kept) await setRevealMark(userId, first);
      if (!left) setMark(kept ?? first);
    });
    return () => { left = true; };
  }, [userId, first]);

  const pending = kind === 'pending';
  useFocusEffect(useCallback(() => {
    if (!pending) return;
    let asks = 0;
    const timer = setInterval(() => {
      asks += 1;
      if (asks > MOST_ASKS) clearInterval(timer);
      else refresh.current();
    }, ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [pending]));

  const pressScore = () => {
    if (score != null && mark === 'waiting') router.push('/?step=score' as any);
    else openScore?.();
  };
  return { state, reload: load, pressScore };
}
