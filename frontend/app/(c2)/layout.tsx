import type { Metadata, Viewport } from "next";

import { metadata as marketingMetadata } from "@/app/(marketing)/layout";
import { MarketingRouteProvider } from "@/components/marketing/marketing-routes";
import { RevealOnScroll } from "@/components/marketing/reveal-on-scroll";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";

import "@/components/marketing/c2-theme.css";

export const metadata: Metadata = {
  ...marketingMetadata,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#887EB8",
};

export default function C2Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <MarketingRouteProvider c2>
      <div className="bp-marketing bp-c2 min-h-screen bg-cream text-ink">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-paper focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <RevealOnScroll />
      </div>
    </MarketingRouteProvider>
  );
}
