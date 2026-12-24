/**
 * What a member is told about their plan. The website says the same, in
 * `features/student/subscription/plan-status.ts`.
 *
 * A college seat opens everything a plan does, but it is not a plan of the
 * student's own: it has no end date to show, and nothing to renew or cancel.
 */
export interface PlanReading {
  state: string;
  has_access: boolean;
  through_college?: boolean;
  current_period_end: string | null;
}

export interface PlanStatus {
  /** For a badge. Never the server's own word for the state. */
  label: string;
  access: string;
  /** Paid features are open. */
  open: boolean;
  /** They are open because of a plan the candidate bought. */
  ownPlan: boolean;
  period: string | null;
}

export const SEAT_NOTE =
  'Your college seat already gives you full access. You only need a plan of your own if the seat ends.';

/** A plan that has ended stays ACTIVE on the server until the hourly job closes it. */
const CLOSED_LABELS: Record<string, string> = {
  ACTIVE: 'Ended',
  GRACE: 'Ended',
  LAPSED: 'Ended',
  CANCELLED: 'Cancelled',
  PENDING: 'Payment pending',
};

export function formatPlanDate(iso: string | null | undefined): string | null {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function planStatus(subscription: PlanReading | null | undefined): PlanStatus {
  if (subscription?.through_college) {
    return { label: 'College seat', access: 'Access through your college', open: true, ownPlan: false, period: null };
  }
  const end = formatPlanDate(subscription?.current_period_end);
  if (subscription?.has_access) {
    return {
      label: subscription.state === 'GRACE' ? 'Payment due' : 'Active',
      access: 'Access active',
      open: true,
      ownPlan: true,
      period: end && `Until ${end}`,
    };
  }
  return {
    label: CLOSED_LABELS[subscription?.state ?? ''] ?? 'No plan',
    access: 'No active membership',
    open: false,
    ownPlan: false,
    period: end && `Ended ${end}`,
  };
}

/**
 * A payment for a plan is done when that plan opens, not because a seat already had.
 * A course or an interview is theirs with the payment, whatever their plan says.
 */
export function paidFor(kind: string, subscription: PlanReading): boolean {
  return kind !== 'membership' || (subscription.has_access && !subscription.through_college);
}
