"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { AccountDestinationLoading } from "@/components/common/account-destination-loading";
import { ErrorState } from "@/components/ui";
import { canAccessPortalPath, homeForUser, type ProtectedPortal } from "@/lib/auth/route-access";
import { isPublicAuthPath } from "@/lib/auth/session-routes";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";

export function PortalAccessGuard({ portal, children }: { portal: ProtectedPortal; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isResolving, isUnreachable, retry } = useSessionIdentity();
  const isPublic = isPublicAuthPath(pathname);
  const allowed = Boolean(user && canAccessPortalPath(user, portal, pathname));

  useEffect(() => {
    if (isPublic || isResolving || isUnreachable || allowed) return;
    router.replace(user ? homeForUser(user, portal) : "/login");
  }, [allowed, isPublic, isResolving, isUnreachable, portal, router, user]);

  if (isPublic || allowed) return <>{children}</>;
  if (!isUnreachable) return <AccountDestinationLoading portal={portal} />;
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <ErrorState variant="block" message="We could not reach BharatPath. Your sign-in is safe." onRetry={retry} />
    </main>
  );
}
