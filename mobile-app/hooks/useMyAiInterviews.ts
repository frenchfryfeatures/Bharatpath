/** The employers' AI Interviews this student was invited to, read again each
 * time the screen comes back: one is often answered in between. */
import { useCallback, useState } from 'react';
import { useScreenRefresh } from '@/hooks/useScreenRefresh';
import { listMyAiInterviews, type MyAiInterviewSummary } from '@/services/api/aiInterviews';

export function useMyAiInterviews() {
  /** Null until they were read once. */
  const [items, setItems] = useState<MyAiInterviewSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      setItems(await listMyAiInterviews());
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }, []);
  const { refreshing, onRefresh } = useScreenRefresh(load, { skipFirstFocus: false, focusGapMs: 0 });
  return { items, error, refreshing, onRefresh };
}
