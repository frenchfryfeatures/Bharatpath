"use client";

import { useState } from "react";

import { Button, DataTable, ErrorState, type ColumnDef } from "@/components/ui";
import { formatAdminDateTime } from "@/features/admin/shared/layout";
import { accessEventLabel } from "@/lib/auth/access-admin";
import {
  type AccessEvent,
  useGetAccessHistoryQuery,
  useGetAccessRolesQuery,
  useGetAccessStaffQuery,
} from "@/store/api/admin-access-api";

export function HistoryTab() {
  const [pageSize, setPageSize] = useState(10);
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const page = cursors.length;
  const { data, currentData, isFetching, error, refetch } = useGetAccessHistoryQuery({ cursor: cursors[page - 1], limit: pageSize });
  // Names for the ids the history carries.
  const { data: people } = useGetAccessStaffQuery({ limit: 200 });
  const { data: roles } = useGetAccessRolesQuery();

  const person = (id: string | null) =>
    id ? people?.items.find((member) => member.user_id === id)?.email ?? id.slice(0, 8) : "—";

  function about(event: AccessEvent) {
    if (event.target_type === "staff_member") return person(event.target_id);
    if (event.target_type === "staff_role") {
      return roles?.find((role) => role.id === event.target_id)?.name ?? String(event.metadata.key ?? "A role");
    }
    if (event.target_type === "console_route") return `${event.metadata.method ?? ""} ${event.metadata.path ?? ""}`.trim();
    return "—";
  }

  const columns: ColumnDef<AccessEvent>[] = [
    {
      id: "when",
      header: "When",
      cellClassName: "whitespace-nowrap text-[12px] text-[#7b8494]",
      cell: (event) => formatAdminDateTime(event.occurred_at),
    },
    { id: "who", header: "Who", cellClassName: "whitespace-nowrap text-[12px]", cell: (event) => person(event.actor_id) },
    {
      id: "what",
      header: "What",
      cellClassName: "text-[12px] font-semibold",
      cell: (event) => accessEventLabel(event.action),
    },
    { id: "about", header: "About", cellClassName: "text-[12px] break-all", cell: about },
    { id: "reason", header: "Reason", cellClassName: "text-[12px]", cell: (event) => String(event.metadata.reason ?? "—") },
  ];

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-[#7b8494]">
        Every access change and every sensitive action, newest first. Opening this list is recorded too.
      </p>
      {error ? (
        <div className="flex flex-wrap items-center gap-3">
          <ErrorState error={error} fallback="The history could not be loaded." />
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      <DataTable<AccessEvent>
        columns={columns}
        data={error ? [] : data?.items ?? []}
        keyExtractor={(event) => event.id}
        paginationMode="cursor"
        pageSize={pageSize}
        currentPage={page}
        hasNextPage={Boolean(data?.next_cursor)}
        onNextPage={() => data?.next_cursor && setCursors((current) => [...current, data.next_cursor ?? undefined])}
        onPreviousPage={() => setCursors((current) => current.slice(0, -1))}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setCursors([undefined]);
        }}
        itemLabel="entries"
        emptyTitle="Nothing recorded yet"
        isLoading={isFetching && !currentData}
      />
    </div>
  );
}
