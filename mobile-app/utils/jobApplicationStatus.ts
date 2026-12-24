import { stageLabel, type ApplicationStage } from '@/types/application';
import type { EligibilityStatus } from '@/types/job';
import { SCORE_NEEDED_LABEL } from '@/screens/score/score-view';

export function jobApplicationStatus(eligibility: EligibilityStatus, stage?: ApplicationStage | null, loading = false, error = false, experienceMet?: boolean) {
  if (stage) return { label: stage === 'SUBMITTED' ? 'Applied' : stageLabel(stage), kind: 'application' as const };
  if (loading) return { label: 'Checking application status…', kind: 'unknown' as const };
  if (error) return { label: 'Status unavailable · pull to retry', kind: 'unknown' as const };
  if (experienceMet === false) return { label: 'Needs more experience', kind: 'eligibility' as const };
  return { label: eligibility === 'ELIGIBLE' ? 'You can apply' : eligibility === 'SCORE_PENDING' ? SCORE_NEEDED_LABEL : 'Not eligible', kind: 'eligibility' as const };
}
