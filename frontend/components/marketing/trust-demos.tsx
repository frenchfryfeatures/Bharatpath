import { BadgeCheck, Building2, Check, Clock3, Eye, LockKeyhole, Mail, Phone, UserRound } from "lucide-react";

/** Small product pictures for the trust grid. Flat white items on a tinted
 *  panel: no inset shadow, so they read as clean illustrations. */

export function VerifiedEmployerDemo() {
  return (
    <div data-ui className="w-full rounded-2xl bg-white p-4 text-ink shadow-[0_18px_40px_-24px_rgba(20,12,60,0.6)]">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lavender text-purple"><Building2 className="h-5 w-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold">Multi-speciality hospital</span>
          <span className="block text-[12px] text-muted">Hiring in Nagpur</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e3f0e9] px-2.5 py-1 text-[12px] font-semibold text-[#1f6b45]">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-[12px] text-body">
        {["Business documents checked", "Reviewed by our team"].map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1">
            <Check className="h-3 w-3 text-[#1f6b45]" strokeWidth={3} aria-hidden="true" /> {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ViewedByDemo() {
  const rows = [
    ["Multi-speciality hospital", "2 days ago"],
    ["Healthcare diagnostics network", "5 days ago"],
  ];
  return (
    <ul data-ui className="w-full space-y-2">
      {rows.map(([org, when]) => (
        <li key={org} className="flex items-center justify-between gap-3 rounded-xl border border-[#ebe5f7] bg-white px-3 py-2.5 text-[13px]">
          <span className="flex min-w-0 items-center gap-2">
            <Eye className="h-3.5 w-3.5 shrink-0 text-purple" aria-hidden="true" />
            <span className="truncate font-medium">{org}</span>
          </span>
          <span className="shrink-0 text-muted">{when}</span>
        </li>
      ))}
    </ul>
  );
}

export function ApproveCvDemo() {
  return (
    <div data-ui className="w-full rounded-xl border border-[#ebe5f7] bg-white p-3 text-[13px]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">Staff nurse · 3 years</span>
        <span className="rounded-full bg-gold-soft px-2 py-0.5 text-[12px] font-medium text-gold-ink">Your review</span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-muted">Looks right?</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-purple px-3 py-1 text-[12px] font-semibold text-white">
          <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /> Confirm
        </span>
      </div>
    </div>
  );
}

export function ContactPrivacyDemo() {
  return (
    <ul data-ui className="w-full space-y-2">
      {([[Phone, "Phone number"], [Mail, "Email address"]] as const).map(([Icon, label]) => (
        <li key={label} className="flex items-center gap-2 rounded-xl border border-[#ebe5f7] bg-white px-3 py-2.5 text-[13px]">
          <Icon className="h-4 w-4 shrink-0 text-purple" aria-hidden="true" />
          <span className="flex-1 font-medium">{label}</span>
          <LockKeyhole className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
}

export function ProfileAccessDemo() {
  return (
    <div data-ui className="flex w-full items-center gap-3 rounded-xl border border-[#ebe5f7] bg-white p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-lavender text-purple">
        <UserRound className="h-4 w-4" aria-hidden="true" />
      </span>
      <div>
        <p className="text-[13px] font-semibold">Individual profile access</p>
        <p className="mt-1 flex items-center gap-1.5 text-[12px] text-muted">
          <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Hourly and daily limits
        </p>
      </div>
    </div>
  );
}
