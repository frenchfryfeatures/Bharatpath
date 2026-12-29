import { useCallback, useContext } from 'react';
import { useFocusEffect } from 'expo-router';
import { UnderSystemNavigation, useSystemWindowMetrics } from '@/components/layout/SystemNavigationFrame';

/** For a page that scrolls to the very bottom, behind the phone's own bar, while
 *  it is the one shown. Returns the room its last line needs there. */
export function useUnderSystemNavigation() {
  const setUnder = useContext(UnderSystemNavigation);
  useFocusEffect(useCallback(() => { setUnder?.(true); return () => setUnder?.(false); }, [setUnder]));
  return useSystemWindowMetrics()?.insets.bottom ?? 0;
}
