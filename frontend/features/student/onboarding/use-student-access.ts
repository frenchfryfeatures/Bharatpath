import { useGetCandidateSubscriptionQuery } from "@/store/student/billing.api";

/**
 * A student has access through a paid membership or through a college seat.
 * The server decides which, and whether the seat still opens anything: a seat
 * is held even after the college's own plan has ended.
 */
export function useStudentHasAccess() {
  const subscription = useGetCandidateSubscriptionQuery();
  return { subscription, hasAccess: Boolean(subscription.data?.has_access) };
}
