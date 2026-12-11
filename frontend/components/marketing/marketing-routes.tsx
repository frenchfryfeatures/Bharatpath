"use client";

import { createContext, useContext } from "react";

import { c2MarketingHref, t2MarketingHref } from "@/lib/marketing-routes";

const RouteContext = createContext<"original" | "c2" | "t2">("original");

export function MarketingRouteProvider({ c2 = false, t2 = false, children }: { c2?: boolean; t2?: boolean; children: React.ReactNode }) {
  return <RouteContext.Provider value={t2 ? "t2" : c2 ? "c2" : "original"}>{children}</RouteContext.Provider>;
}

export function useMarketingHref() {
  const variant = useContext(RouteContext);
  return (href: string) => variant === "t2" ? t2MarketingHref(href) : variant === "c2" ? c2MarketingHref(href) : href;
}
