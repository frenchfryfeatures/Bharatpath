"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { useMarketingHref } from "./marketing-routes";

export default function MarketingLink({ href, ...props }: ComponentProps<typeof Link>) {
  const marketingHref = useMarketingHref();
  const destination = typeof href === "string"
    ? marketingHref(href)
    : { ...href, pathname: href.pathname ? marketingHref(href.pathname) : href.pathname };

  return <Link href={destination} {...props} />;
}
