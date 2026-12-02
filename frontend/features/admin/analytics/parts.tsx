"use client";

/** Pieces every Analytics tab shares: loading, failure, export, grid, a KPI's value. */

import type { ReactNode } from "react";
import { Download } from "lucide-react";

import { ErrorState } from "@/components/ui";
import { Button } from "@/components/ui/button";
import type { Kpi } from "@/store/api/admin-analytics-api";

import { ChartSkeleton } from "./charts";
import { formatCount, formatHours, formatMoney, formatRate } from "./format";

export function Loading() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ChartSkeleton height={120} />
      <ChartSkeleton height={120} />
      <ChartSkeleton />
      <ChartSkeleton />
    </div>
  );
}

export function Failed({
  error,
  retry,
}: {
  readonly error: unknown;
  readonly retry: () => void;
}) {
  return (
    <ErrorState
      error={error}
      title="Analytics could not be loaded"
      fallback="Try again in a moment."
      variant="block"
      onRetry={retry}
    />
  );
}

export function ExportButton({ onClick }: { readonly onClick: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={onClick}
      icon={<Download className="h-3.5 w-3.5" />}
    >
      Download CSV
    </Button>
  );
}

export function Grid({
  children,
  cols = 2,
}: {
  readonly children: ReactNode;
  readonly cols?: 2 | 3;
}) {
  return (
    <div
      className={`grid gap-4 ${cols === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}
    >
      {children}
    </div>
  );
}

export function kpiValue(kpi: Kpi): string {
  if (kpi.value === null) return "—";
  switch (kpi.unit) {
    case "money_minor":
      return formatMoney(kpi.value, { compact: true });
    case "ratio":
      return formatRate(kpi.value);
    case "hours":
      return formatHours(kpi.value);
    default:
      return formatCount(kpi.value);
  }
}
