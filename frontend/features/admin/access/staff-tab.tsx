"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";

import { Button, DataTable, ErrorState, SearchInput, SelectDropdown, type ColumnDef } from "@/components/ui";
import { StatusBadge } from "@/components/ui/status-badge";
import { AdminToolbar, formatAdminDate } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { type StaffMember, useGetAccessStaffQuery } from "@/store/api/admin-access-api";

import { InviteStaffDialog } from "./invite-staff-dialog";
import { StaffMemberDrawer } from "./staff-member-drawer";

const STATUSES = [
  { value: "", label: "All staff" },
  { value: "ACTIVE", label: "Active" },
  { value: "REVOKED", label: "Suspended" },
];

export function StaffTab() {
  const canInvite = useMayAct("admins.invite");
  const me = useSessionIdentity().user?.id;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [pageSize, setPageSize] = useState(10);
  // cursors[n] loads page n + 1; page 1 has none.
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const q = useDebouncedSearch(search);
  const page = cursors.length;

  const { data, currentData, isFetching, error } = useGetAccessStaffQuery({
    q: q || undefined,
    status: (status || undefined) as "ACTIVE" | "REVOKED" | undefined,
    cursor: cursors[page - 1],
    limit: pageSize,
  });
  const resetPaging = () => setCursors([undefined]);

  const columns: ColumnDef<StaffMember>[] = [
    {
      id: "person",
      header: "Person",
      headerClassName: "min-w-[240px]",
      cellClassName: "min-w-[240px]",
      cell: (member) => (
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-[#172033]">
            {member.email ?? "No email"}
            {member.user_id === me ? <span className="ml-1.5 text-[11px] font-semibold text-[#5b4fcf]">You</span> : null}
          </p>
          <p className="text-[11px] text-[#7b8494]">{member.signed_in ? "Has signed in" : "Not signed in yet"}</p>
        </div>
      ),
    },
    {
      id: "roles",
      header: "Roles",
      headerClassName: "min-w-[220px]",
      cellClassName: "min-w-[220px]",
      cell: (member) => (
        <div className="flex flex-wrap gap-1">
          {member.roles.length === 0 ? <span className="text-[12px] text-[#7b8494]">No role</span> : null}
          {member.roles.map((role) => (
            <StatusBadge
              key={role.id}
              label={role.expired ? `${role.role_name} (ended)` : role.role_name}
              tone={role.expired ? "muted" : "info"}
            />
          ))}
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (member) => (
        <StatusBadge
          label={member.status === "ACTIVE" ? "Active" : "Suspended"}
          tone={member.status === "ACTIVE" ? "success" : "danger"}
        />
      ),
    },
    {
      id: "added",
      header: "Added",
      cellClassName: "whitespace-nowrap text-[12px] text-[#7b8494]",
      cell: (member) => formatAdminDate(member.joined_at),
    },
    {
      id: "actions",
      header: "Actions",
      cell: (member) => (
        <Button type="button" variant="outline" size="sm" onClick={() => setSelectedId(member.user_id)}>
          Manage
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <AdminToolbar
        actions={
          canInvite ? (
            <Button type="button" icon={<UserPlus size={15} aria-hidden="true" />} onClick={() => setInviteOpen(true)}>
              Invite staff
            </Button>
          ) : null
        }
      >
        <SearchInput
          containerClassName="w-full max-w-[320px]"
          placeholder="Search by email"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            resetPaging();
          }}
          onClear={() => setSearch("")}
        />
        <div className="w-[180px]">
          <SelectDropdown
            ariaLabel="Status"
            options={STATUSES}
            value={status}
            onChange={(value) => {
              setStatus(value);
              resetPaging();
            }}
          />
        </div>
      </AdminToolbar>

      {error ? <ErrorState error={error} fallback="The staff list could not be loaded." /> : null}

      <DataTable<StaffMember>
        columns={columns}
        data={data?.items ?? []}
        keyExtractor={(member) => member.user_id}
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
        itemLabel="staff"
        searching={Boolean(q || status)}
        emptyTitle="No staff found"
        emptySubtitle={q || status ? "Try a different email or clear the filter." : "Invite somebody to give them access."}
        // Not on a background refetch: swapping the rows out would swallow a click.
        isLoading={isFetching && !currentData}
      />

      {inviteOpen ? <InviteStaffDialog onClose={() => setInviteOpen(false)} /> : null}
      {selectedId ? <StaffMemberDrawer userId={selectedId} onClose={() => setSelectedId(null)} /> : null}
    </div>
  );
}
