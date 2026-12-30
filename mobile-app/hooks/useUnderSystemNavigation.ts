import { useCallback, useContext } from 'react';
import { useFocusEffect } from 'expo-router';
import { UnderSystemNavigation, useSystemWindowMetrics } from '@/components/layout/SystemNavigationFrame';

/** For a page that goes to the very bottom, behind the phone's own bar however
 *  tall that is, while it is the one shown. Returns the room its last line needs.
 *  Most pages need only be named in `utils/systemNavigation`. */
export function useUnderSystemNavigation() {
  const setUnder = useContext(UnderSystemNavigation);
  useFocusEffect(useCallback(() => { setUnder?.(true); return () => setUnder?.(false); }, [setUnder]));
  return useSystemWindowMetrics()?.insets.bottom ?? 0;
}
