import type { Metadata } from "next";
import { Test02Shell } from "@/components/test02/site-shell";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Test02PagesLayout({ children }: { children: React.ReactNode }) {
  return <Test02Shell>{children}</Test02Shell>;
}
