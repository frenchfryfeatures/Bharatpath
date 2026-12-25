"use client";

import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import {
  useGetNotificationPreferencesQuery,
  useUpdateNotificationPreferencesMutation,
} from "@/store/api/notification-api";

/** An email an owner gets only by asking for it. The rest of the settings went on 2026-12-23. */
export function DailySummary() {
  const { data } = useGetNotificationPreferencesQuery();
  const [update, saving] = useUpdateNotificationPreferencesMutation();
  const { user } = useSessionIdentity();
  // It is sent to the owner alone, so nobody else is offered it.
  if (!data || user?.backendRole !== "EMPLOYER_OWNER") return null;

  return (
    <div className="rounded-2xl border border-[#e7e9ee] bg-white px-5 py-3 text-[#151b2b]">
      <label className="flex cursor-pointer items-center gap-3 text-[13px] font-medium">
        <input
          type="checkbox"
          className="size-4 accent-[#315c9f]"
          checked={data.options?.digest === true}
          disabled={saving.isLoading || !data.email_enabled}
          onChange={(event) => void update({ options: { digest: event.target.checked } })}
        />
        Daily email summary of pending applications
      </label>
      {saving.isError && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          Your choice could not be saved. Please try again.
        </p>
      )}
    </div>
  );
}
