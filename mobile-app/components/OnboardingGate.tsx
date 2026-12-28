import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useAuthContext } from '@/context/AuthContext';
import { getOnboardingState } from '@/services/api/onboardingState';
import { OPEN_BEFORE_HOME } from '@/services/profile/signUpProgress';
import { logger } from '@/utils/logger';

/**
 * One check in front of every page (2026-12-28). It stood on Home alone, and a
 * tapped notification or link opened the rest to somebody who had not paid.
 */
export function OnboardingGate() {
  const { session, isLoading } = useAuthContext();
  const pathname = usePathname();
  const router = useRouter();
  const user = session?.userId || session?.email || null;
  // Home is never taken away again, so each member is asked about once.
  const member = useRef<string | null>(null);

  useEffect(() => {
    if (isLoading || !user || member.current === user || OPEN_BEFORE_HOME.includes(pathname)) return;
    let left = false;
    getOnboardingState().then((state) => {
      if (state.next_step === 'HOME') member.current = user;
      else if (!left) router.replace('/?step=continue' as any);
    }).catch((error) => {
      // It says nothing about the person: nobody is moved, and the next page asks again.
      logger.warn('OnboardingGate', 'Could not check where this student is', error);
    });
    return () => { left = true; };
  }, [isLoading, user, pathname, router]);

  return null;
}
