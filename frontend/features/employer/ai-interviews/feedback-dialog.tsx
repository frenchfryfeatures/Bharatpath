"use client";

import { useGetApplicantFeedbackQuery } from "@/store/employer/ai-interviews";

import { FeedbackWindow } from "./feedback-window";

/** AI feedback on an applicant's answers, for the employer who invited them. Keep
 * it mounted and change `open`, so the window has time to leave. */
export function FeedbackDialog({
  open,
  applicationId,
  name,
  onClose,
}: Readonly<{ open: boolean; applicationId: string; name: string; onClose: () => void }>) {
  // Written down as an opening each time, so coming back to the tab does not ask again.
  const { currentData: data, isError, error, refetch } = useGetApplicantFeedbackQuery(applicationId, {
    skip: !open,
    refetchOnFocus: false,
    refetchOnReconnect: false,
    refetchOnMountOrArgChange: true,
  });

  return (
    <FeedbackWindow
      open={open}
      name={name}
      data={data}
      error={isError && !data ? error : null}
      onRetry={() => void refetch()}
      onClose={onClose}
    />
  );
}
