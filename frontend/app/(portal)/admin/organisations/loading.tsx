import { Skeleton, TableSkeleton } from "@/components/common/loading";

export default function AdminOrganisationsLoading() {
  return (
    <div className="min-w-0 space-y-0">
      <div className="flex h-[42px] items-center gap-1 border-b border-[#e5e8ee]">
        <Skeleton className="mx-4" width={72} height={12} radius={6} />
        <Skeleton className="mx-4" width={76} height={12} radius={6} />
      </div>
      <div className="py-4">
        <Skeleton width={246} height={38} radius={8} />
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#e5e8ee] bg-white">
        <TableSkeleton columns={6} rows={9} />
      </div>
    </div>
  );
}
