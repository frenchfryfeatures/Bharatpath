import { planStatus, type PlanReading } from "./plan-status";

/**
 * After a payment: the plan is read until it is open, for a second and a half.
 * A payment for a plan is done when that plan opens, not because a college
 * seat already had. False: paid, and the plan still could not be read as open.
 */
export async function waitForPlan(read: () => Promise<PlanReading>): Promise<boolean> {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300));
    if (planStatus(await read()).ownPlan) return true;
  }
  return false;
}
