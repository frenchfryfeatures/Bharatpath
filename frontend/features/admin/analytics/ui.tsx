"use client";

/**
 * The analytics look (2026-12-02), after the client's reference: warm
 * neutral cards with a soft border, a grey inner panel whose rows are split
 * by hairlines, rounded pills that pair a grey label with a dark value,
 * tinted status chips that always carry an icon and a word (never colour
 * alone), a small mono tag, and a two-tone headline beside a thin accent
 * rule. One accent, used sparingly: the rule and the tag.
 */

import type { ComponentType, ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

/** The palette, in one place. */
export const UI = {
  ink: "#18181b",
  ink2: "#52525b",
  muted: "#71717a",
  faint: "#a1a1aa",
  line: "#e7e7ea",
  hair: "#ededf0",
  panel: "#fafafa",
  pill: "#f2f2f4",
  accent: "#8a5a12",
} as const;

export const CARD = "rounded-2xl border border-[#e7e7ea] bg-white";
export const PANEL = "rounded-xl border border-[#ededf0] bg-[#fafafa]";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** A small mono tag: what kind of page this is. */
export function Eyebrow({ children }: { readonly children: ReactNode }) {
  return (
    <span className="inline-flex w-fit rounded-[4px] bg-[#f6efe3] px-2 py-1 font-mono text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#7a5a2b]">
      {children}
    </span>
  );
}

/**
 * The opening of a page: tag, a two-tone headline (what it is, then what it
 * answers, in grey), and a line of plain words. The thin rule at the left is
 * the page's one accent.
 */
export function PageIntro({
  eyebrow,
  title,
  tagline,
  lead,
  aside,
}: {
  readonly eyebrow: string;
  readonly title: string;
  readonly tagline?: string;
  readonly lead?: ReactNode;
  readonly aside?: ReactNode;
}) {
  return (
    <header className="relative flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="flex max-w-[720px] flex-col gap-3">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="relative text-[30px] font-medium leading-[1.12] tracking-[-0.02em] text-[#18181b] sm:text-[34px]">
          <span
            aria-hidden="true"
            className="absolute -left-4 top-1 hidden h-[calc(100%-8px)] w-[2px] rounded-full bg-[#8a5a12] sm:block"
          />
          {title}
          {tagline && <span className="text-[#52525b]"> {tagline}</span>}
        </h1>
        {lead && (
          <p className="text-[14.5px] leading-[1.6] text-[#52525b]">{lead}</p>
        )}
      </div>
      {aside}
    </header>
  );
}

/** A rounded pill: an icon, a grey label and a dark value. */
export function MetaPill({
  icon: IconComponent,
  label,
  value,
  bordered = false,
}: {
  readonly icon?: Icon;
  readonly label?: string;
  readonly value: ReactNode;
  /** The reference's "intake" pill: white with a border instead of grey. */
  readonly bordered?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1 text-[12.5px] ${
        bordered
          ? "rounded-md border border-[#e7e7ea] bg-white"
          : "rounded-full bg-[#f2f2f4]"
      }`}
    >
      {IconComponent && (
        <IconComponent className="h-3.5 w-3.5 text-[#71717a]" aria-hidden />
      )}
      {label && <span className="text-[#71717a]">{label}</span>}
      <span className="font-medium text-[#18181b]">{value}</span>
    </span>
  );
}

const TONES = {
  good: "bg-[#e9f3ec] text-[#2f6b47] ring-[#d3e7da]",
  warn: "bg-[#fbf1de] text-[#8a5a12] ring-[#f1e0bd]",
  bad: "bg-[#fbebea] text-[#a23b36] ring-[#f3d4d1]",
  info: "bg-[#eaeff8] text-[#3c5a8a] ring-[#d7e0f0]",
  neutral: "bg-[#f2f2f4] text-[#52525b] ring-[#e7e7ea]",
} as const;
export type Tone = keyof typeof TONES;

/** A status chip. It always has words, and an icon when one helps. */
export function Chip({
  tone,
  icon: IconComponent,
  children,
}: {
  readonly tone: Tone;
  readonly icon?: Icon;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ring-1 ring-inset ${TONES[tone]}`}
    >
      {IconComponent && <IconComponent className="h-3.5 w-3.5" aria-hidden />}
      {children}
    </span>
  );
}

/** The dark button with a chevron: the one way forward from a card. */
export function PrimaryLink({
  href,
  children,
}: {
  readonly href: string;
  readonly children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md bg-[#18181b] pl-3 pr-2 text-[12.5px] font-medium text-white transition-colors hover:bg-[#2c2c31] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18181b]"
    >
      {children}
      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  );
}

/** A square holding an icon, as in the reference's list of reasons. */
export function IconTile({ icon: IconComponent }: { readonly icon: Icon }) {
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-[#dfe9e2] bg-[#eef5f0] text-[#3c6e4f]">
      <IconComponent className="h-3.5 w-3.5" aria-hidden />
    </span>
  );
}
