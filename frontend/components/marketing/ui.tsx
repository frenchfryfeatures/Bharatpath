import Link from "@/components/marketing/marketing-link";

import { AccentTitle } from "@/components/marketing/accent-title";

/**
 * Shared primitives, in the student portal's language: pill buttons, tinted
 * cards, a section heading with an optional "see all" link.
 */

type Tone = "primary" | "secondary" | "ghost" | "light" | "gold";

const BUTTON: Record<Tone, string> = {
  primary: "bg-purple text-white shadow-purple hover:bg-purple-deep",
  secondary: "border border-line bg-paper text-ink hover:border-lilac-line hover:bg-sand",
  ghost: "text-ink hover:bg-sand",
  light: "bg-paper text-ink hover:bg-lavender",
  gold: "bg-gold text-ink hover:bg-[#efcb63]",
};

export function buttonClass(tone: Tone = "primary", size: "md" | "lg" = "md") {
  return `bp-btn inline-flex items-center justify-center gap-2 rounded-full font-semibold ${
    size === "lg" ? "min-h-[52px] px-6 text-[16px]" : "min-h-[44px] px-5 text-[15px]"
  } ${BUTTON[tone]}`;
}

export function ButtonLink({ href, tone = "primary", size = "md", children, className = "" }: { href: string; tone?: Tone; size?: "md" | "lg"; children: React.ReactNode; className?: string }) {
  const external = href.startsWith("http");
  if (external) {
    return (
      <a href={href} className={`${buttonClass(tone, size)} ${className}`}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={`${buttonClass(tone, size)} ${className}`}>
      {children}
    </Link>
  );
}

/** Section heading. On desktop the title sits left and the lead (and any
 *  "see all" link) sits right, so a heading never leaves the row half empty. */
export function SectionHeading({ title, lead, action, id, underline = false }: { title: string; lead?: string; action?: { href: string; label: string }; id?: string; underline?: boolean }) {
  const link = action && (
    <Link href={action.href} className="shrink-0 text-[15px] font-semibold text-purple hover:text-purple-deep hover:underline">
      {action.label} →
    </Link>
  );
  return (
    <div className={`mb-8 grid gap-4 sm:mb-10 lg:items-end lg:gap-16 ${lead ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "sm:flex sm:items-end sm:justify-between"}`}>
      <h2 id={id} className="bp-h2">
        <AccentTitle text={title} underline={underline} />
      </h2>
      {lead ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
          <p className="max-w-[58ch] text-[16px] text-muted sm:text-[17px]">{lead}</p>
          {link}
        </div>
      ) : (
        link
      )}
    </div>
  );
}

export function Chip({ children, tone = "sand" }: { children: React.ReactNode; tone?: "sand" | "lavender" | "gold" | "green" | "white" }) {
  const t = {
    sand: "bg-sand text-body",
    lavender: "bg-lavender text-purple-deep",
    gold: "bg-gold-soft text-gold-ink",
    green: "bg-green-soft text-green",
    white: "bg-paper text-body border border-line",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold leading-none ${t}`}>{children}</span>;
}
