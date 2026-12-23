import { Skeleton } from "@/components/common/loading";

export function GridSkeleton() {
  return (
    <div className="grid gap-4 py-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-52 w-full" />)}
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div className="space-y-4 py-4">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-10 w-56" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}
