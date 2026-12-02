"use client";

import { DiscountsStrip } from "@/features/admin/analytics/strips";
import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAdminHeader } from "@/features/admin/shared/layout";
import { useAdminListFilters } from "@/features/admin/shared/list-filters";
import { ErrorState } from "@/components/ui";
import { StatusBadge, type StatusBadgeTone } from "@/components/ui/status-badge";
import { DataTable, type ColumnDef } from "@/components/ui/table";
import {
  type DiscountCode,
  useGetAdminDiscountCodesQuery,
  useGetAdminIdentityQuery,
} from "@/store/api/admin-api";

import { CodeDrawer } from "./code-drawer";
import { CreateCodeDrawer } from "./create-code-drawer";
import { AUDIENCE_LABEL, formatDate, valueLabel } from "./format";

const STATUS_TONE: Record<DiscountCode["status"], StatusBadgeTone> = {
  ACTIVE: "success",
  SCHEDULED: "info",
  EXPIRED: "muted",
  EXHAUSTED: "warning",
  DISABLED: "danger",
};

export function DiscountCodesPage() {
  useAdminHeader("discount-codes", "Create promotions and investigate successful redemptions");

  const filters = useAdminListFilters("discounts");
  const [pageSize, setPageSize] = useState(10);
  // cursors[n] is the cursor that loads page n + 1; page 1 has none.
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [seenFilters, setSeenFilters] = useState(filters.key);
  if (seenFilters !== filters.key) {
    setSeenFilters(filters.key);
    setCursors([undefined]);
  }
  const page = cursors.length;
  const { data: identity } = useGetAdminIdentityQuery();
  const canWrite = identity?.role === "PLATFORM_ADMIN";
  const { data, isLoading, isFetching, error } = useGetAdminDiscountCodesQuery({
    ...filters.params,
    limit: pageSize,
    cursor: cursors[page - 1],
  });

  const resetPaging = () => setCursors([undefined]);
  const items = data?.items ?? [];
  // Read the open code from the list so a disable shows without a re-open.
  const selected = items.find((code) => code.id === selectedId) ?? null;

  const columns: ColumnDef<DiscountCode>[] = [
    {
      id: "code",
      header: "Code",
      headerClassName: "min-w-[220px]",
      cellClassName: "min-w-[220px]",
      cell: (code) => (
        <div className="min-w-0">
          <p className="truncate font-mono text-[13px] font-semibold text-[#172033]">{code.code}</p>
          <p className="truncate text-[11px] leading-4 text-[#7b8494]">{code.label || "No label"}</p>
        </div>
      ),
    },
    {
      id: "audience",
      header: "Audience",
      headerClassName: "min-w-[120px]",
      cellClassName: "min-w-[120px] whitespace-nowrap text-[12px] text-[#344054]",
      cell: (code) => AUDIENCE_LABEL[code.audience],
    },
    {
      id: "discount",
      header: "Discount",
      headerClassName: "min-w-[120px]",
      cellClassName: "min-w-[120px] whitespace-nowrap text-[12px] font-semibold text-[#172033]",
      cell: (code) => valueLabel(code),
    },
    {
      id: "uses",
      header: "Uses",
      headerClassName: "min-w-[100px]",
      cellClassName: "min-w-[100px] whitespace-nowrap text-[12px] text-[#344054]",
      cell: (code) => `${code.usage_count} / ${code.usage_limit ?? "∞"}`,
    },
    {
      id: "validity",
      header: "Validity",
      headerClassName: "min-w-[200px]",
      cellClassName: "min-w-[200px] whitespace-nowrap text-[12px] text-[#7b8494]",
      cell: (code) => (
        <>
          {formatDate(code.valid_from)}
          <br />
          to {code.valid_until ? formatDate(code.valid_until) : "no end date"}
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      headerClassName: "min-w-[110px]",
      cellClassName: "min-w-[110px]",
      cell: (code) => (
        <StatusBadge
          label={code.status.charAt(0) + code.status.slice(1).toLowerCase()}
          tone={STATUS_TONE[code.status]}
        />
      ),
    },
    {
      id: "actions",
      header: "Actions",
      headerClassName: "min-w-[100px]",
      cellClassName: "min-w-[100px]",
      cell: (code) => (
        <Button type="button" variant="outline" size="sm" onClick={() => setSelectedId(code.id)}>
          View
        </Button>
      ),
    },
  ];

  return (
    <div className="min-w-0">
      <div className="mb-4">
        <DiscountsStrip />
      </div>
      {filters.renderControls(
        canWrite ? (
          <Button
            type="button"
            className="h-11"
            icon={<Plus size={15} aria-hidden="true" />}
            onClick={() => setCreateOpen(true)}
          >
            Create code
          </Button>
        ) : null,
      )}

      {error ? <ErrorState error={error} fallback="Discount codes could not be loaded." className="mb-3" /> : null}

      <DataTable<DiscountCode>
        columns={columns}
        data={items}
        keyExtractor={(code) => code.id}
        paginationMode="cursor"
        pageSize={pageSize}
        currentPage={page}
        hasNextPage={Boolean(data?.next_cursor)}
        onNextPage={() => data?.next_cursor && setCursors((current) => [...current, data.next_cursor ?? undefined])}
        onPreviousPage={() => setCursors((current) => current.slice(0, -1))}
        onPageSizeChange={(size) => {
          setPageSize(size);
          resetPaging();
        }}
        itemLabel="codes"
        searching={filters.searching}
        emptyTitle="No discount codes found"
        emptySubtitle={
          filters.searching
            ? "Try a different code or clear the filters."
            : canWrite
              ? "Create a code to offer a discount at checkout."
              : "Codes appear here once a platform admin creates one."
        }
        isLoading={isLoading || isFetching}
      />

      {createOpen ? <CreateCodeDrawer onClose={() => setCreateOpen(false)} /> : null}
      {selected ? (
        <CodeDrawer code={selected} canWrite={canWrite} onClose={() => setSelectedId(null)} />
      ) : null}
    </div>
  );
}
