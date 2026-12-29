"use client";

import { useState, type ReactNode } from "react";
import { Gift, GraduationCap, Loader2, Tag, type LucideIcon } from "lucide-react";

import { CollegeConsentDialog } from "@/features/student/college/college-consent-dialog";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useClaimReferralMutation } from "@/store/student";

import { fieldBorder, fieldClass } from "./ui";

/** One code: its box, its button and what came of it. */
export function CodeRow({ id, icon: Icon, label, value, onChange, button, onPress, busy = false, disabled = false, locked = false, maxLength, ok, error, autoFocus }: Readonly<{
  id: string;
  icon: LucideIcon;
  label: string;
  value: string;
  onChange: (value: string) => void;
  button: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Used already: the box can no longer be typed in. */
  locked?: boolean;
  maxLength?: number;
  ok?: string | null;
  error?: string | null;
  autoFocus?: boolean;
}>) {
  const note = `${id}-note`;
  const stopped = busy || disabled;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex items-center gap-1.5 text-[13px] font-medium leading-5 text-[#0A1931]">
        <Icon size={15} className="text-[#5F6B80]" aria-hidden="true" /> {label}
      </label>
      <div className="flex gap-2.5">
        <input id={id} value={value} readOnly={locked || busy} maxLength={maxLength} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus={autoFocus}
          aria-invalid={Boolean(error) || undefined} aria-describedby={ok || error ? note : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (!stopped && !locked) onPress();
          }}
          className={`${fieldClass} ${fieldBorder(Boolean(error))} min-w-0 flex-1 read-only:bg-[#F7F4EC]`} />
        <button type="button" onClick={onPress} disabled={stopped} aria-label={`${button} ${label.toLowerCase()}`} aria-busy={busy || undefined}
          className="inline-flex min-h-11 w-[92px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDD6C7] bg-white text-[14px] font-semibold text-[#0A1931] transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none">
          {busy ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : button}
        </button>
      </div>
      {error ? (
        <p id={note} role="alert" className="m-0 text-[13px] leading-[18px] text-[#993A22]">{error}</p>
      ) : ok ? (
        <p id={note} role="status" className="m-0 text-[13px] leading-[18px] text-[#1F6B45]">{ok}</p>
      ) : null}
    </div>
  );
}

/** What a row says when Continue is pressed with its code typed and not sent. */
function unsent(button: string, refused: string | null): string {
  if (!refused) return `Press ${button}, or clear the box, to continue.`;
  // Some refusals already say how to go on.
  return /to continue|clear the box/i.test(refused) ? refused : `${refused} Clear the box to continue.`;
}

/** A friend's code and a college's: what is typed, and whether one still waits. */
export function usePlanCodes() {
  const [friend, setFriend] = useState("");
  const [friendAdded, setFriendAdded] = useState(false);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [claim, claiming] = useClaimReferralMutation();
  const [college, setCollege] = useState("");
  const [linked, setLinked] = useState(false);
  const [collegeError, setCollegeError] = useState<string | null>(null);

  return {
    friend: {
      value: friend,
      added: friendAdded,
      error: friendAdded ? null : friendError,
      busy: claiming.isLoading,
      type(value: string) { setFriend(value.toUpperCase()); setFriendError(null); },
      async add() {
        setFriendError(null);
        try {
          await claim(friend.trim()).unwrap();
          setFriendAdded(true);
        } catch (failure) {
          setFriendError(getApiErrorMessage(failure, "That code could not be added."));
        }
      },
    },
    college: {
      value: college,
      linked,
      error: linked ? null : collegeError,
      type(value: string) { setCollege(value.toUpperCase()); setCollegeError(null); },
      link() { setLinked(true); },
    },
    /** Paying first would lose the friend their points, or pay for what a college covers. */
    held(): boolean {
      const friendWaits = !friendAdded && Boolean(friend.trim());
      const collegeWaits = !linked && Boolean(college.trim());
      if (friendWaits) setFriendError((refused) => unsent("Add", refused));
      if (collegeWaits) setCollegeError((refused) => unsent("Link", refused));
      return friendWaits || collegeWaits;
    },
  };
}

/**
 * Every code a student can have, behind one line on the plans page.
 * `children` is the discount code's row, which the page itself prices.
 */
export function PlanCodes({ codes, children, onCollegeLinked }: Readonly<{
  codes: ReturnType<typeof usePlanCodes>;
  children: ReactNode;
  onCollegeLinked: () => void;
}>) {
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const { friend, college } = codes;

  if (!open) {
    return (
      <button type="button" aria-expanded={false} onClick={() => setOpen(true)}
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-lg text-[14px] font-semibold text-[#5F4DB2] hover:text-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">
        <Tag size={18} aria-hidden="true" /> Have a code?
      </button>
    );
  }
  return (
    <section aria-label="Your codes" className="flex flex-col gap-4">
      {children}
      <CodeRow id="friend-code" icon={Gift} label="Friend’s referral code" value={friend.value} onChange={friend.type} maxLength={40}
        locked={friend.added} busy={friend.busy} disabled={friend.added || !friend.value.trim()}
        button={friend.added ? "Added" : "Add"} onPress={() => void friend.add()}
        ok={friend.added ? "Your friend earns points after your first payment." : null} error={friend.error} />
      <CodeRow id="college-code" icon={GraduationCap} label="College code" value={college.value} onChange={college.type} maxLength={32}
        locked={college.linked} disabled={college.linked || !college.value.trim()}
        button={college.linked ? "Linked" : "Link"} onPress={() => setLinking(college.value.trim())}
        ok={college.linked ? "Your college is linked." : null} error={college.error} />
      <CollegeConsentDialog request={linking === null ? null : { kind: "link", code: linking }} onClose={() => setLinking(null)}
        onDone={() => { setLinking(null); college.link(); onCollegeLinked(); }} />
    </section>
  );
}
