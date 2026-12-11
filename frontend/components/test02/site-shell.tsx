"use client";

import { Montserrat } from "next/font/google";
import { usePathname } from "next/navigation";
import Link from "@/components/marketing/marketing-link";
import { MarketingRouteProvider } from "@/components/marketing/marketing-routes";
import { BrandIcon } from "@/components/common/brand-icon";
import { RevealOnScroll } from "@/components/marketing/reveal-on-scroll";
import { t2MarketingHref } from "@/lib/marketing-routes";
import s from "@/app/test02/test02.module.css";
import "@/components/marketing/c2-theme.css";
import "./t2-theme.css";

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  style: ["normal", "italic"],
});

const NAV = [
  { label: "Home", href: "/test02", active: true },
  { label: "Students", href: "/students" },
  { label: "Employers", href: "/employers" },
  { label: "Colleges", href: "/colleges" },
  { label: "Jobs", href: "/jobs" },
  { label: "Government Jobs", href: "/government-jobs" },
  { label: "About", href: "/about" },
  { label: "FAQ", href: "/faq" },
  { label: "Contact", href: "/contact" },
];

export function Test02Shell({ children, home = false }: { children: React.ReactNode; home?: boolean }) {
  const pathname = usePathname();
  return (
    <MarketingRouteProvider t2>
    <div className={`${s.page} ${montserrat.className}`}>
      <header className={s.header}>
        <Link href="/test02" className={s.brand} aria-label="BharatPath home">
          <BrandIcon className={s.brandIcon} sizes="56px" />
          <span className={s.wordBharat}>
            BHARAT<span className={s.wordPath}>PATH</span>
          </span>
        </Link>
        <nav className={s.nav} aria-label="Main">
          {NAV.map((item) => (
            <Link key={item.label} href={item.href} className={pathname === t2MarketingHref(item.href) ? s.navActive : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <details className={s.mobileMenu}>
          <summary>Menu</summary>
          <nav aria-label="Mobile navigation">
            {NAV.map((item) => (
              <Link key={item.label} href={item.href} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>
                {item.label}
              </Link>
            ))}
          </nav>
        </details>
      </header>

      <main id="main" className={home ? undefined : "bp-marketing bp-c2 bp-t2"}>{children}</main>
      {!home && <RevealOnScroll />}
      {/* 11. Footer — 299px */}
      <footer className={s.footer}>
        <nav className={s.footerNav} aria-label="Footer">
          {NAV.map((item) => (
            <Link key={item.label} href={item.href}>
              {item.label}
            </Link>
          ))}
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
        <div className={s.footerBottom}>
          <Link href="/test02" className={`${s.brand} ${s.brandLight}`} aria-label="BharatPath home">
            <BrandIcon className={s.brandIcon} sizes="56px" />
            <span className={s.wordBharat}>
              BHARAT<span className={s.wordPath}>PATH</span>
            </span>
          </Link>
          <p className={s.copyright}>© {new Date().getFullYear()} BharatPath. All rights reserved.</p>
        </div>
      </footer>
    </div>
    </MarketingRouteProvider>
  );
}
