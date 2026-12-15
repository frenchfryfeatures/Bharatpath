import { StatusBadge } from "@/components/ui/status-badge";
import { riskLabel } from "@/lib/auth/access-admin";
import type { PermissionRisk } from "@/store/api/admin-access-api";

/** What using a permission will ask of the person. */
export function RiskTag({ risk, asksReason }: { readonly risk: PermissionRisk; readonly asksReason: boolean }) {
  const label = riskLabel(risk, asksReason);
  if (!label) return null;
  return <StatusBadge label={label} tone={risk === "HIGH" ? "warning" : "danger"} />;
}

export function FormError({ message }: { readonly message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-[#fff0f0] px-3 py-2 text-[12px] font-medium text-[#b42318]">
      {message}
    </p>
  );
}
