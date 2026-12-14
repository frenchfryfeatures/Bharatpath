import { Swoosh } from "@/components/marketing/accent-title";
import { ButtonLink } from "@/components/marketing/ui";
import { HeroPhotography } from "@/components/marketing/photography";

interface Action {
  href: string;
  label: string;
}

/**
 * Headline and actions alongside a photo collage or the page's product preview.
 */
export function PageHero({
  lines,
  lead,
  primary,
  secondary,
  fragment,
  stage = "lavender",
  children,
  photography,
  underline = false,
}: {
  lines: [string, string];
  lead: string;
  primary?: Action;
  secondary?: Action;
  fragment?: React.ReactNode;
  photography?: "home" | "students" | "employers" | "colleges";
  stage?: "lavender" | "purple" | "gold";
  children?: React.ReactNode;
  underline?: boolean;
}) {
  const stageCls = { lavender: "bg-lavender", purple: "bg-purple", gold: "bg-gold-soft" }[stage];
  return (
    <section className={`shell pb-10 lg:pb-16 ${photography ? "pt-16 sm:pt-20" : "pt-6 sm:pt-10"}`}>
      <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
        <div className="min-w-0">
          {photography && <p className="mb-5 text-[14px] font-semibold uppercase tracking-[0.16em] text-purple">People. Skills. Possibilities.</p>}
          <h1 className="text-[clamp(40px,5.4vw,76px)] font-semibold leading-[1.02] tracking-[-0.035em] 2xl:text-[84px]">
            <span className="mask-line">
              <span>{lines[0]}</span>
            </span>
            <span className="mask-line">
              <span className="bp-accent">{lines[1]}{underline && <Swoosh />}</span>
            </span>
          </h1>
          <div className="fade-up">
            <p className="mt-5 max-w-[50ch] text-[17px] text-body sm:text-[18px]">{lead}</p>
            {children}
            {(primary || secondary) && (
              <div className="mt-8 flex flex-wrap items-center gap-3">
                {primary && (
                  <ButtonLink href={primary.href} size="lg">
                    {primary.label}
                  </ButtonLink>
                )}
                {secondary && (
                  <ButtonLink href={secondary.href} tone="secondary" size="lg">
                    {secondary.label}
                  </ButtonLink>
                )}
              </div>
            )}
          </div>
        </div>
        {photography ? <HeroPhotography audience={photography} /> : <div inert className={`bp-mock fade-up flex min-w-0 items-center justify-center rounded-[28px] p-4 sm:p-8 lg:min-h-[540px] lg:p-10 ${stageCls}`}>
          <div className="w-full min-w-0 max-w-[460px]">{fragment}</div>
        </div>}
      </div>
    </section>
  );
}
