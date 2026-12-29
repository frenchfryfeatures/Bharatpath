"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";

import { standing } from "@/features/student/ai-interviews/interview-words";
import { StudentPage } from "@/features/student/shell";
import { useGetMyAiInterviewsQuery } from "@/store/student/ai-interviews.api";
import { useStudentBoardInfiniteQuery } from "./board-api";
import { defaults, tabKeys, tabs, type Tab } from "./board-filters";

const views = [...tabKeys.slice(0, 2), "AI_INTERVIEWS", ...tabKeys.slice(2)] as const;

type BoardTabsProps = {
  counts?: Record<Tab, number>;
} & (
  | { selected: Tab; onChange: (tab: Tab) => void }
  | { selected: "AI_INTERVIEWS"; onChange?: never }
);

export function BoardTabs({ counts, selected, onChange }: BoardTabsProps) {
  const nav = useRef<HTMLElement>(null);
  const { data } = useGetMyAiInterviewsQuery(undefined, {
    refetchOnMountOrArgChange: selected !== "AI_INTERVIEWS",
  });
  const waiting = data?.filter((interview) => standing(interview).next !== null).length;

  useEffect(() => {
    const active = nav.current?.querySelector('[aria-current="page"], [aria-pressed="true"]');
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  return (
    <nav
      ref={nav}
      aria-label="Board views"
      className="bp-scrollbar flex gap-5 overflow-x-auto border-b border-[#E9E1D5] sm:gap-7"
    >
      {views.map((key) => {
        const active = key === selected;
        const interviews = key === "AI_INTERVIEWS";
        const count = interviews ? waiting : counts?.[key];
        const urgent = (interviews || key === "ACTION") && count;
        const className =
          "flex shrink-0 items-center gap-2 border-b-2 px-0.5 py-3 text-sm font-semibold " +
          (active
            ? "border-[#604AB7] text-[#503A9B]"
            : "border-transparent text-slate-600 hover:text-[#5944AC]");
        const label = (
          <>
            {interviews ? "AI Interviews" : tabs[key]}
            <span
              className={
                "rounded-full px-2 py-0.5 text-xs " +
                (urgent ? "bg-orange-100 text-orange-900" : active ? "bg-[#EDE7FC]" : "bg-[#F2EEE7]")
              }
            >
              {count ?? "–"}
              {interviews && count != null && <span className="sr-only"> awaiting response</span>}
            </span>
          </>
        );
        if (!interviews && onChange) {
          return (
            <button key={key} aria-pressed={active} onClick={() => onChange(key)} className={className}>
              {label}
            </button>
          );
        }
        return (
          <Link
            key={key}
            href={interviews ? "/student/ai-interviews" : "/student/board?tab=" + key}
            aria-current={active ? "page" : undefined}
            className={className}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function InterviewBoard({ children }: { children: ReactNode }) {
  const { data } = useStudentBoardInfiniteQuery(defaults);
  return (
    <StudentPage className="!pt-0">
      <div className="mx-auto max-w-[1440px]">
        <div className="sticky top-0 z-10 bg-[#FFFCF7] pb-3 pt-2">
          <BoardTabs selected="AI_INTERVIEWS" counts={data?.pages[0]?.counts} />
        </div>
        {children}
      </div>
    </StudentPage>
  );
}
