"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { Button, DataTable, ErrorState, type ColumnDef } from "@/components/ui";
import { StatusBadge } from "@/components/ui/status-badge";
import { AdminToolbar } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { type StaffRole, useGetAccessRolesQuery } from "@/store/api/admin-access-api";

import { RoleDrawer } from "./role-drawer";

export function RolesTab() {
  const canManage = useMayAct("roles.manage");
  const { data: roles = [], isFetching, error } = useGetAccessRolesQuery();
  // "new" is an empty form; otherwise the id of the open role.
  const [open, setOpen] = useState<string | null>(null);
  const openRole = roles.find((role) => role.id === open) ?? null;

  const columns: ColumnDef<StaffRole>[] = [
    {
      id: "role",
      header: "Role",
      headerClassName: "min-w-[320px]",
      cellClassName: "min-w-[320px]",
      cell: (role) => (
        <div>
          <p className="text-[13px] font-semibold text-[#172033]">{role.name}</p>
          <p className="text-[11px] text-[#7b8494]">{role.description ?? "No description"}</p>
        </div>
      ),
    },
    {
      id: "type",
      header: "Type",
      cell: (role) => (
        <StatusBadge label={role.is_system ? "Built-in" : "Custom"} tone={role.is_system ? "neutral" : "info"} />
      ),
    },
    { id: "permissions", header: "Permissions", cell: (role) => role.permissions.length },
    { id: "people", header: "People", cell: (role) => role.holders },
    {
      id: "actions",
      header: "Actions",
      cell: (role) => (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(role.id)}>
          {canManage ? "Edit" : "View"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {canManage ? (
        <AdminToolbar
          actions={
            <Button type="button" icon={<Plus size={15} aria-hidden="true" />} onClick={() => setOpen("new")}>
              New role
            </Button>
          }
        />
      ) : null}
      {error ? <ErrorState error={error} fallback="The roles could not be loaded." /> : null}
      <DataTable<StaffRole>
        columns={columns}
        data={roles}
        keyExtractor={(role) => role.id}
        hidePagination
        isLoading={isFetching && roles.length === 0}
        emptyTitle="No roles found"
      />
      {open === "new" || openRole ? (
        <RoleDrawer key={open} role={openRole} onClose={() => setOpen(null)} onOpen={setOpen} />
      ) : null}
    </div>
  );
}
