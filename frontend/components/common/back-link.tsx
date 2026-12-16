import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The "Back to …" control at the top of a detail page, in every portal.
 *
 * One look, two tones: `portal` for admin, employer and college, `student`
 * for the warmer student portal. Give it `href` wherever the destination is a
 * page (so it opens in a new tab like any link), and `onClick` only when going
 * back changes what is shown on the same page.
 *
 * Onboarding and wizard steps keep their own larger back buttons.
 */
interface BackLinkProps {
  readonly children: ReactNode;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly tone?: "portal" | "student";
  readonly className?: string;
}

const PILL =
  "group inline-flex h-9 w-fit shrink-0 cursor-pointer items-center gap-2 self-start rounded-full border bg-white pl-1.5 pr-4 text-[13px] font-semibold leading-none shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2";

const CHIP =
  "grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors";

const TONES = {
  portal: {
    pill: "border-[#e2e6ee] text-[#283247] hover:border-[#c9d1e0] hover:bg-[#f8f9fb] hover:text-[#151b2b] focus-visible:outline-[#315c9f]",
    chip: "bg-[#eef1f6] text-[#283247] group-hover:bg-[#e2e8f2]",
  },
  student: {
    pill: "border-[#E7E0D4] text-[#0A1931] hover:border-[#D6CCBA] hover:bg-[#FFFCF7] focus-visible:outline-[#5F4DB2]",
    chip: "bg-[#F1EAF7] text-[#5F4DB2] group-hover:bg-[#E9DFF3]",
  },
} as const;

export function BackLink({
  children,
  href,
  onClick,
  tone = "portal",
  className = "",
}: BackLinkProps) {
  const style = TONES[tone];
  const classes = `${PILL} ${style.pill} ${className}`;
  const content = (
    <>
      <span className={`${CHIP} ${style.chip}`}>
        <ArrowLeft
          size={14}
          strokeWidth={2.25}
          aria-hidden="true"
          className="transition-transform group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
        />
      </span>
      {children}
    </>
  );

  if (href) {
    return (
      <Link href={href} onClick={onClick} className={classes}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={classes}>
      {content}
    </button>
  );
}
