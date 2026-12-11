import { BrandIcon } from "@/components/common/brand-icon";
import { BrandWordmark } from "@/components/common/brand-wordmark";
import Link from "@/components/marketing/marketing-link";

export function Logo({ tone = "ink", largeIcon = false }: { tone?: "ink" | "light"; largeIcon?: boolean }) {
  return (
    <Link href="/" className="inline-flex shrink-0 items-center gap-2.5 rounded-lg" aria-label="BharatPath home">
      <BrandIcon className={largeIcon ? "h-[42px] w-[49px]" : "h-[29px] w-[34px]"} />
      <span className={`text-[26px] sm:text-[29px] font-bold leading-none tracking-[-0.035em] ${tone === "light" ? "text-white" : "text-ink"}`}>
        <BrandWordmark light={tone === "light"} />
      </span>
    </Link>
  );
}
