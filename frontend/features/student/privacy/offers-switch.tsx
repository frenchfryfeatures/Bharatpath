"use client";

import { Skeleton } from "@/components/common/loading";
import {
  useGetNotificationPreferencesQuery,
  useUpdateNotificationPreferencesMutation,
} from "@/store/api/notification-api";

import { OFFERS_CONSENT, OFFERS_LABEL } from "./policy-content";

/**
 * The only choice a student has about alerts (client, 2026-12-23), the same as
 * in the app. Messages that are part of the service have no switch; the clause
 * above this says so.
 */
export function OffersSwitch() {
  const { data, isError, refetch } = useGetNotificationPreferencesQuery();
  const [update, saving] = useUpdateNotificationPreferencesMutation();
  const on = data?.options?.marketing === true;

  return (
    <div className="flex flex-col gap-2 rounded-[14px] border border-[#E7E0D4] p-4">
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-[14px] font-medium leading-5 text-[#0A1931]">{OFFERS_LABEL}</p>
          <p className="text-[12px] leading-[18px] text-[#5F6B80]">{OFFERS_CONSENT}</p>
        </div>
        {data ? (
          <button
            type="button"
            role="switch"
            aria-label={OFFERS_LABEL}
            aria-checked={on}
            aria-disabled={saving.isLoading}
            onClick={() =>
              // Not `disabled`: that would lose a keyboard's place on a long page.
              !saving.isLoading &&
              void update({
                options: on
                  ? { marketing: false }
                  : {
                      marketing: true,
                      consent_version: "jobs-v2",
                      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
                    },
              })
            }
            className={`flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/40 focus-visible:ring-offset-2 ${on ? "justify-end bg-[#5F4DB2]" : "bg-[#B9B2A5]"}`}
          >
            <span className="size-4 rounded-full bg-white" />
          </button>
        ) : isError ? (
          <button
            type="button"
            onClick={() => void refetch()}
            className="shrink-0 cursor-pointer text-[13px] font-semibold text-[#5F4DB2] underline underline-offset-2 hover:text-[#4A3E8F]"
          >
            Try again
          </button>
        ) : (
          <Skeleton width={44} height={24} />
        )}
      </div>
      {isError && !data && (
        <p role="alert" className="text-[13px] text-[#993A22]">Your choice could not be loaded.</p>
      )}
      {saving.isError && saving.originalArgs?.options?.marketing !== on && (
        <p role="alert" className="text-[13px] text-[#993A22]">
          Your choice could not be saved. Check your connection and try again.
        </p>
      )}
    </div>
  );
}
