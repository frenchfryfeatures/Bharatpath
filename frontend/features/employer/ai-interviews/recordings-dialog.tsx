"use client";

import { useGetApplicantRecordingsQuery } from "@/store/employer/ai-interviews";

import { RecordingsWindow } from "./recordings-window";

/** An applicant's answers, for the employer who invited them. */
export function RecordingsDialog({
  applicationId,
  name,
  onClose,
}: Readonly<{ applicationId: string; name: string; onClose: () => void }>) {
  // Each answer from the server is written down as an opening, so coming back
  // to the tab does not ask again.
  const { data, isError, error, refetch } = useGetApplicantRecordingsQuery(applicationId, {
    refetchOnFocus: false,
    refetchOnReconnect: false,
    refetchOnMountOrArgChange: true,
  });

  return (
    <RecordingsWindow
      name={name}
      data={data}
      error={isError && !data ? error : null}
      onRefresh={() => void refetch()}
      onClose={onClose}
    />
  );
}
