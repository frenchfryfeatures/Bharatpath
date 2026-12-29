"use client";

import { useState } from "react";
import Image from "next/image";
import { CalendarClock, Headset, MessageSquareText } from "lucide-react";

import { OFFERS_CONSENT } from "@/features/student/privacy/policy-content";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { useUpdateNotificationPreferencesMutation } from "@/store/api/notification-api";

import { PillButton, StepHeader } from "./ui";

const ABOUT = [
  { icon: CalendarClock, text: "Interview invitations and time changes" },
  { icon: MessageSquareText, text: "Shortlists and employer messages" },
  { icon: Headset, text: "Support replies and important account updates" },
];

/**
 * The only page of sign-up that asks for the one yes. The website sends no
 * alerts of its own, so this asks about offers alone: an empty box, saved only
 * when it is ticked and Continue is pressed.
 */
export function NotificationsStep({ onDone }: Readonly<{ onDone: () => void }>) {
  const [offers, setOffers] = useState(false);
  const [save, saving] = useUpdateNotificationPreferencesMutation();

  async function goOn() {
    if (offers) {
      try {
        // The yes, its words and where they are: the same as the switch in Privacy Policy.
        await save({
          options: {
            marketing: true,
            consent_version: "jobs-v2",
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
          },
        }).unwrap();
      } catch {
        // Said, and it holds nothing else up.
        showErrorFeedback("We could not save your choice about offers. You can turn them on in your Profile, under Privacy Policy.");
      }
    }
    onDone();
  }

  return (
    <div className="flex flex-col gap-5">
      <StepHeader title="Can we message you?" subtitle="So you never miss the news that matters in your job search." />

      <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1fr)_200px]">
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {ABOUT.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 rounded-[16px] border border-[#E7E0D4] bg-white px-4 py-3.5 text-[14px] font-medium leading-5 text-[#0A1931]">
              <Icon size={20} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" /> {text}
            </li>
          ))}
        </ul>
        <Image src="/images/onboarding/notify-bell.webp" alt="" width={480} height={320} className="mx-auto h-auto w-full max-w-[200px]" />
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-[16px] border border-[#E7E0D4] bg-white p-4">
        <input type="checkbox" checked={offers} disabled={saving.isLoading} onChange={(event) => setOffers(event.target.checked)}
          className="mt-px size-5 shrink-0 cursor-pointer accent-[#5F4DB2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]" />
        <span className="flex flex-col gap-1">
          <span className="text-[14px] font-medium leading-5 text-[#0A1931]">Also send me job suggestions, reminders and offers</span>
          <span className="text-[12px] leading-[18px] text-[#5F6B80]">{`${OFFERS_CONSENT} You can turn this off any time in your Profile, under Privacy Policy.`}</span>
        </span>
      </label>

      <div className="flex flex-col gap-2">
        <PillButton isLoading={saving.isLoading} onClick={() => void goOn()} className="min-h-14 w-full">Continue</PillButton>
        <PillButton variant="ghost" disabled={saving.isLoading} onClick={onDone} className="min-h-11 w-full">Not now</PillButton>
      </div>
    </div>
  );
}
