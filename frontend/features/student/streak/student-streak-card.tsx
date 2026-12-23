"use client";

import { Check } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/common/loading";
import { StudentErrorState } from "@/features/student/components/student-error-state";
import type { StudentStreak } from "@/features/student/types";
import { givesWay } from "@/lib/api/error-message";
import {
  useGetStudentStreakCalendarQuery,
  useGetStudentStreakSessionQuery,
} from "@/store/student";

import {
  activeDateKeys,
  statusClasses,
  statusLabel,
  toDateKey,
  WEEKDAY_LABELS,
  weekFor,
} from "./streak-utils";

const cardStyle =
  "@container flex h-full min-h-[214px] flex-col justify-between gap-3 rounded-[22px] border border-[#edeaff] bg-linear-to-br from-white to-[#f8f8ff] px-4 py-4 text-[#24324A] shadow-[0_4px_16px_rgba(70,50,170,0.08)] sm:px-5";

function StreakFlame({ small = false }: { small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-radial from-orange-100 to-orange-50/50 ${small ? "size-7" : "size-[clamp(46px,24cqw,76px)]"}`}
    >
      <svg viewBox="0 0 48 60" className="h-4/5 drop-shadow-[0_3px_6px_#ff892433]">
        <path
          fill="#ff8526"
          d="M27 2C18 3 12 14 16 23c2 4 1 9-2 9-4 0-2-9-6-7C3 29 1 36 3 43c2 10 11 16 22 15s20-9 20-21c0-7-3-14-9-19C30 13 27 9 29 4c.5-1.5 0-2.5-2-2Z"
        />
        <path fill="#ffc16b" d="M18 41c0-3 4-2 7-2s7-2 7 1c0 4-4 7-8 7s-6-3-6-6Z" />
      </svg>
    </span>
  );
}

function StreakTitle() {
  return (
    <span className="flex items-center gap-1.5 text-sm font-semibold">
      <StreakFlame small />
      Daily Streak
    </span>
  );
}

export function StudentStreakCard() {
  const streak = useGetStudentStreakSessionQuery();

  if (streak.isLoading) {
    return <StudentStreakCardSkeleton />;
  }

  if (!streak.data || givesWay(streak)) {
    return (
      <div className={cardStyle}>
        <StreakTitle />
        <StudentErrorState
          variant="inline"
          error={streak.error}
          fallback="We could not load your daily streak."
          onRetry={() => void streak.refetch()}
        />
      </div>
    );
  }

  const data = streak.data;
  return (
    <Link
      href="/student/streak"
      className={`${cardStyle} transition-shadow hover:shadow-[0_8px_24px_rgba(70,50,170,0.14)] focus-visible:outline-2 focus-visible:outline-[#5738ed]`}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <StreakTitle />
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${statusClasses(data.status)}`}
        >
          <span className="size-2 rounded-full bg-current" />
          {statusLabel(data.status)}
        </span>
      </span>

      <span className="grid grid-cols-[auto_1fr_1fr] items-center text-center tabular-nums">
        <StreakFlame />
        <span className="flex flex-col items-center gap-1 font-semibold">
          <span className="text-[clamp(32px,13cqw,42px)] leading-none tracking-tight">
            {data.currentStreak}
          </span>
          <span className="text-[clamp(12px,5cqw,16px)] font-medium leading-tight">
            {data.currentStreak === 1 ? "day" : "days"} streak
          </span>
        </span>
        <span className="flex flex-col items-center gap-1.5 border-l border-[#e6e5fa] py-1 pl-2">
          <span className="text-[28px] font-medium leading-none">{data.longestStreak}</span>
          <span className="text-xs font-medium text-[#454579]">Longest streak</span>
        </span>
      </span>

      <StreakWeek streak={data} />
    </Link>
  );
}

function StreakWeek({ streak }: { streak: StudentStreak }) {
  const calendar = useGetStudentStreakCalendarQuery({ period: "week", date: streak.today });
  const active = activeDateKeys(streak, calendar.currentData?.days);

  return (
    <span className="relative flex justify-between border-t border-[#edecfa] pt-3">
      <span className="absolute inset-x-3 top-[21px] h-0.5 bg-[#eeecfc]" />
      {weekFor(streak.today).map((date, index) => {
        const key = toDateKey(date);
        const completed = active.has(key);
        const today = key === streak.today;
        return (
          <span
            key={key}
            aria-current={today ? "date" : undefined}
            className={`relative flex w-6 flex-col items-center gap-1.5 text-[11px] ${today ? "font-semibold text-[#4526cb]" : "font-medium text-[#454579]"}`}
          >
            <span
              className={`grid size-5 place-items-center rounded-full ${completed ? "bg-[#5738ed] text-white" : "bg-[#e4e4f4] shadow-inner"}`}
            >
              {completed && <Check size={13} strokeWidth={3} aria-hidden="true" />}
            </span>
            {WEEKDAY_LABELS[index]}
            <span className="sr-only">
              {completed ? " active" : key > streak.today ? " upcoming" : " no activity recorded"}
            </span>
          </span>
        );
      })}
    </span>
  );
}

function StudentStreakCardSkeleton() {
  return (
    <div role="status" aria-busy="true" className={cardStyle}>
      <span className="sr-only">Loading daily streak</span>
      <div className="flex justify-between gap-3">
        <Skeleton width="36%" height={24} radius={6} />
        <Skeleton width="42%" height={26} radius={999} />
      </div>
      <div className="flex items-center justify-between">
        <Skeleton width={64} height={64} circle />
        <Skeleton width="27%" height={48} radius={8} />
        <Skeleton width="27%" height={40} radius={8} />
      </div>
      <div className="flex justify-between border-t border-[#edecfa] py-3">
        {WEEKDAY_LABELS.map((day) => <Skeleton key={day} width={20} height={20} circle />)}
      </div>
    </div>
  );
}
