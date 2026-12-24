"use client";
import { BrandWordmark } from "@/components/common/brand-wordmark";


import { LoadingImage } from "@/components/common/loading/loading-image";
import { BrandIcon } from "@/components/common/brand-icon";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { useGetProfileImageQuery } from "@/store/api/profile-image-api";
import {
  ArrowLeftToLine,
  LogOut,
  X,
} from "lucide-react";

import {
  adminNavigation,
  collegeNavigation,
  employerNavigation,
} from "@/config/navigation";

import {
  useAppDispatch,
} from "@/store/hooks";

import {
  clearTenant,
} from "@/store/common/slices/tenant.slice";

import {
  clearUser,
} from "@/store/common/slices/auth.slice";

import { authService } from "@/features/auth/services/auth.service";
import { canAccessPortalPath } from "@/lib/auth/route-access";
import { staffRoleLabel } from "@/lib/auth/staff-access";
import {
  identityDisplayLabel,
  identityInitials,
  roleLabel,
  useSessionIdentity,
} from "@/lib/auth/use-session-identity";

import { ConfirmModal } from "@/components/ui";
import { AccountDestinationLoading } from "@/components/common/account-destination-loading";
import { Skeleton } from "@/components/common/loading";
import { useGetCollegeOrganisationQuery } from "@/store/college/settings/settings.api";
import { useGetEmployerDashboardQuery } from "@/store/employer/dashboard";
import { useGetEmployerOrganisationQuery } from "@/store/employer/settings";
import { baseApi } from "@/store/api/base-api";
import { notificationApi } from "@/store/api/notification-api";

/*
 * The keyboard focus ring, drawn inside the control. The menu scrolls, so it
 * clips anything outside an item: the browser's own ring lost its top edge on
 * the first one.
 */
const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--indigo)";

interface PortalSidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  portal: "college" | "employer" | "student" | "admin";
  mobile?: boolean;
  onNavigate?: () => void;
  onClose?: () => void;
}

export function PortalSidebar({
  collapsed,
  onToggle,
  portal,
  mobile = false,
  onNavigate,
  onClose,
}: Readonly<PortalSidebarProps>) {
  const pathname = usePathname();
  const router = useRouter();

  const dispatch = useAppDispatch();
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  /*
   * ============================================================
   * SIGNED-IN ACCOUNT
   * ============================================================
   *
   * The person comes from the session; the organisation from the
   * portal's own organisation endpoint. Nothing here is a placeholder:
   * while either is loading, a skeleton is shown instead.
   */

  const { user: identity, isResolving: isIdentityResolving } =
    useSessionIdentity();
  const employerOrganisation = useGetEmployerOrganisationQuery(undefined, {
    skip: portal !== "employer",
  });
  const collegeOrganisation = useGetCollegeOrganisationQuery(undefined, {
    skip: portal !== "college",
  });

  const organisationName =
    portal === "employer"
      ? employerOrganisation.data?.legalName || null
      : portal === "college"
        ? collegeOrganisation.data?.name || null
        : portal === "admin"
          ? "BharatPath operations"
          : null;

  const accountRole = identity?.staff ? staffRoleLabel(identity.staff) : roleLabel(identity?.backendRole);
  const accountTitle = identityDisplayLabel(
    identity,
    accountRole ?? (portal === "admin" ? "Staff account" : "Signed-in account"),
  );
  const accountDetail =
    [accountRole, organisationName].filter(Boolean).join(" · ") ||
    (portal === "employer"
      ? "Employer account"
      : portal === "college"
        ? "College account"
        : "Staff account");
  const initials = identityInitials(accountTitle);

  const imageTarget =
    portal === "employer"
      ? "employer-logo"
      : portal === "college"
        ? "college-logo"
        : "photo";
  const photo = useGetProfileImageQuery(imageTarget, { skip: !identity });
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const photoUrl =
    photo.data?.url && photo.data.url !== failedPhoto ? photo.data.url : null;

  /*
   * ============================================================
   * APPLICATIONS BADGE
   * ============================================================
   *
   * Only employer has Applications.
   *
   * The paginated applications list only contains loaded rows. The dashboard
   * aggregate is the authoritative count across the full organisation.
   */

  const employerDashboardQuery = useGetEmployerDashboardQuery(
    { topJobs: 3 },
    { skip: portal !== "employer" },
  );
  const pendingApplications =
    portal === "employer"
      ? employerDashboardQuery.data?.applications.open ?? 0
      : 0;

  /*
   * ============================================================
   * NAVIGATION
   * ============================================================
   *
   * Employer has its own navigation.
   *
   * Student currently falls back to college navigation until
   * studentNavigation exists.
   */

  const navigation =
    portal === "employer"
      ? employerNavigation
      : portal === "admin"
        ? adminNavigation
        : collegeNavigation;

  /*
   * ============================================================
   * BASE PATH
   * ============================================================
   */

  const basePath =
    portal === "employer"
      ? "/employer"
      : portal === "admin"
        ? "/admin/dashboard"
      : portal === "student"
        ? "/student"
        : "/college";

  /*
   * ============================================================
   * PORTAL LABEL
   * ============================================================
   */

  const portalLabel =
    portal === "employer"
      ? "EMPLOYER"
      : portal === "admin"
        ? "ADMIN"
      : portal === "student"
        ? "STUDENT"
        : "COLLEGE";

  /*
   * ============================================================
   * LOGOUT
   * ============================================================
   */

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await authService.logout();
    } catch {
      // The auth service clears local credentials even when remote sign-out fails.
    }
    dispatch(clearUser());
    dispatch(clearTenant());
    dispatch(baseApi.util.resetApiState());
    dispatch(notificationApi.util.resetApiState());

    router.replace("/login");
  };

  return (
    <aside
      className={`
        ${mobile ? "flex" : "hidden lg:flex"}
        h-full
        shrink-0
        flex-col
        border-r
        border-[#e7e9ee]
        bg-white
        transition-all
        duration-200
      `}
      style={{
        width: mobile ? "100%" : collapsed ? 64 : 232,
      }}
    >
      {/* =========================================================
          SIDEBAR HEADER
      ========================================================= */}

      <div
        className={`group relative flex min-h-6 items-center gap-2.25 ${
          collapsed
            ? "justify-center px-2 py-5"
            : ""
        }`}
        style={
          collapsed
            ? undefined
            : {
                padding:
                  "20px 12px 16px 16px",
              }
        }
      >
        {collapsed ? (
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
            {/* =====================================================
                COLLAPSED LOGO
            ====================================================== */}

            <Link
              href={basePath}
              onClick={onNavigate}
              aria-label="Go to dashboard"
              className={`
                absolute
                inset-0
                cursor-pointer
                rounded-lg
                opacity-100
                transition-opacity
                group-hover:opacity-0
                ${FOCUS_RING}
              `}
            >
              <BrandIcon alt="" className="h-full w-full" sizes="32px" />
            </Link>

            {/* =====================================================
                EXPAND BUTTON
            ====================================================== */}

            <button
              type="button"
              onClick={onToggle}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className={`
                absolute
                inset-0
                grid
                cursor-pointer
                place-items-center
                rounded-lg
                opacity-0
                transition-opacity
                hover:bg-[#f3f4f7]
                group-hover:opacity-100
                focus-visible:bg-[#f3f4f7]
                focus-visible:opacity-100
                ${FOCUS_RING}
              `}
            >
              <ArrowLeftToLine
                size={16}
                className="rotate-180"
                style={{
                  color:
                    "var(--ink-muted)",
                }}
              />
            </button>
          </span>
        ) : (
          <>
            {/* =====================================================
                LOGO
            ====================================================== */}

            <Link
              href={basePath}
              onClick={onNavigate}
              aria-label="Go to dashboard"
              className={`
                h-8
                w-8
                shrink-0
                cursor-pointer
                rounded-lg
                ${FOCUS_RING}
              `}
            >
              <BrandIcon alt="" className="h-full w-full" sizes="32px" />
            </Link>

            {/* =====================================================
                BRAND
            ====================================================== */}

            <span className="flex min-w-0 flex-1 flex-col overflow-hidden whitespace-nowrap">
              <span
                style={{
                  font: '800 14px/17px "General Sans", sans-serif',
                  letterSpacing:
                    "-0.01em",
                  color: "#151b2b",
                }}
              >
                <BrandWordmark />
              </span>

              <span
                style={{
                  font: '700 10px/13px "General Sans", sans-serif',
                  letterSpacing:
                    "0.14em",
                  color:
                    "var(--ink-muted)",
                }}
              >
                {portalLabel}
              </span>
            </span>

            {/* =====================================================
                COLLAPSE BUTTON
            ====================================================== */}

            {mobile ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#5d6673] hover:bg-[#f3f4f7] ${FOCUS_RING}`}
              >
                <X size={18} />
              </button>
            ) : <button
              type="button"
              onClick={onToggle}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className={`
                grid
                h-7
                w-7
                shrink-0
                cursor-pointer
                place-items-center
                rounded-lg
                hover:bg-[#f3f4f7]
                ${FOCUS_RING}
              `}
            >
              <ArrowLeftToLine
                size={16}
                style={{
                  color:
                    "var(--ink-muted)",
                }}
              />
            </button>}
          </>
        )}
      </div>

      {/* =========================================================
          NAVIGATION
      ========================================================= */}

      <nav className="flex-1 overflow-y-auto px-3 bp-scrollbar">
        <div className="space-y-1">
          {navigation.filter((item) => {
            if (portal === "admin" || (portal === "employer" && item.key === "ai-search")) {
              return identity && canAccessPortalPath(identity, portal, item.href);
            }
            return true;
          }).map((item, index, visible) => {
            const Icon = item.icon;
            // A heading above the first item of each group (admin only).
            const group = "group" in item ? item.group : undefined;
            const previous = visible[index - 1];
            const startsGroup =
              !!group && (!previous || !("group" in previous) || previous.group !== group);

            /*
             * ======================================
             * RESOLVE HREF
             * ======================================
             */

            let href: string;

            if (portal === "employer" || portal === "admin") {
              /*
               * Employer navigation already contains
               * /employer/... paths.
               */
              href = item.href;
            } else if (portal === "student") {
              /*
               * Student currently uses the same navigation
               * structure as college, but under /student.
               */
              href =
                item.href === "/"
                  ? "/student"
                  : `/student${item.href}`;
            } else {
              /*
               * College navigation uses relative paths.
               */
              href =
                item.href === "/"
                  ? "/college"
                  : `/college${item.href}`;
            }

            /*
             * ======================================
             * ACTIVE STATE
             * ======================================
             */

            const isDashboard =
              portal === "employer"
                ? item.href === "/employer"
                : portal === "admin"
                  ? item.href === "/admin/dashboard"
                  : item.href === "/";

            const active = isDashboard
              ? pathname === href
              : pathname === href ||
                pathname.startsWith(
                  `${href}/`,
                );

            /*
             * ======================================
             * APPLICATIONS ITEM
             * ======================================
             *
             * We identify Applications using its key.
             *
             * This is safer than checking the label.
             */

            const isApplications =
              portal === "employer" &&
              item.key === "applications";

            return (
              <Fragment key={item.key}>
              {startsGroup && (
                collapsed
                  ? index > 0 && <div aria-hidden className="mx-2 my-2 border-t border-[#e7e9ee]" />
                  : (
                    <p className={`px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[#8a93a3] ${index > 0 ? "pt-4" : "pt-1"}`}>
                      {group}
                    </p>
                  )
              )}
              <Link
                href={href}
                onClick={onNavigate}
                title={
                  collapsed
                    ? item.label
                    : undefined
                }
                style={{
                  font: '600 13px/17px "General Sans", sans-serif',
                  color: active
                    ? "var(--navy)"
                    : "var(--ink-muted)",
                  whiteSpace: "nowrap",
                  background: active
                    ? "var(--indigo-bg)"
                    : undefined,
                }}
                className={`
                  relative
                  flex
                  min-h-10
                  cursor-pointer
                  items-center
                  gap-2.75
                  rounded-lg
                  px-2.75
                  py-2.5
                  transition
                  ${FOCUS_RING}
                  ${
                    collapsed
                      ? "justify-center px-2"
                      : "justify-start"
                  }
                  ${
                    active
                      ? ""
                      : "hover:bg-[#f5f6f8] hover:text-(--navy)"
                  }
                `}
              >
                {/* =================================================
                    ICON
                ================================================== */}

                <Icon
                  size={16}
                  strokeWidth={1.9}
                  className="shrink-0"
                />

                {!collapsed && (
                  <>
                    {/* =============================================
                        LABEL
                    ============================================== */}

                    <span className="min-w-0 flex-1 truncate">
                      {item.label}
                    </span>

                    {/* =============================================
                        APPLICATIONS BADGE
                    ==============================================

                        IMPORTANT:

                        This is intentionally rendered even when
                        Applications is the ACTIVE page.

                        Therefore:

                        Dashboard       → Applications 5
                        Jobs             → Applications 5
                        Candidates      → Applications 5
                        Applications    → Applications 5
                        Settings        → Applications 5

                        It disappears only when the pending count
                        becomes zero.
                    ============================================== */}

                    {isApplications &&
                      pendingApplications >
                        0 && (
                        <span
                          aria-label={`${pendingApplications} applications in pipeline`}
                          className="
                            grid
                            h-5
                            min-w-5
                            shrink-0
                            place-items-center
                            rounded-full
                            bg-[#c9342f]
                            px-1.5
                            text-[10px]
                            font-bold
                            leading-none
                            text-white
                          "
                        >
                          {pendingApplications >
                          99
                            ? "99+"
                            : pendingApplications}
                        </span>
                      )}
                  </>
                )}

                {/* =================================================
                    COLLAPSED SIDEBAR APPLICATION BADGE
                ==================================================

                    When sidebar is collapsed there is no label,
                    so we position a small badge over the item.

                    The Link has `relative`, so this stays attached
                    to the Applications navigation item.
                ================================================== */}

                {collapsed &&
                  isApplications &&
                  pendingApplications >
                    0 && (
                    <span
                      aria-label={`${pendingApplications} applications in pipeline`}
                      className="
                        absolute
                        right-[2px]
                        top-[2px]
                        grid
                        h-4
                        min-w-4
                        place-items-center
                        rounded-full
                        bg-[#c9342f]
                        px-1
                        text-[8px]
                        font-bold
                        leading-none
                        text-white
                        ring-2
                        ring-white
                      "
                    >
                      {pendingApplications >
                      99
                        ? "99+"
                        : pendingApplications}
                    </span>
                  )}
              </Link>
              </Fragment>
            );
          })}
        </div>
      </nav>

      {/* =========================================================
          BOTTOM USER SECTION
      ========================================================= */}

      <div
        className="mt-auto shrink-0 border-t"
        style={{
          borderColor:
            "var(--border-hair)",
        }}
      >
        <div
          className={`
            flex
            min-h-[76px]
            items-center
            gap-[10px]
            ${
              collapsed
                ? "group relative flex-col justify-center px-2 py-3"
                : "px-[16px]"
            }
          `}
        >
          {/* =====================================================
              USER AVATAR
          ====================================================== */}

          <span
            title={collapsed ? accountTitle : undefined}
            className={`
              grid
              h-10
              w-10
              shrink-0
              place-items-center
              rounded-full
              ${collapsed ? "transition-opacity group-hover:opacity-0 group-focus-within:opacity-0" : ""}
            `}
            style={{
              background:
                "var(--navy)",
              color: "#fff",
              font: '600 13px/16px "General Sans", sans-serif',
            }}
          >
            {isIdentityResolving ? (
              ""
            ) : photoUrl ? (
              <LoadingImage
                src={photoUrl}
                alt=""
                onError={() => setFailedPhoto(photoUrl)}
                className={`h-full w-full rounded-full ${imageTarget === "photo" ? "object-cover" : "bg-white object-contain"}`}
              />
            ) : (
              initials
            )}
          </span>

          {!collapsed && (
            <div className="min-w-0 flex-1">
              {!isIdentityResolving ? (
                <>
                  {/* ===========================================
                      SIGNED-IN PERSON
                  ============================================ */}

                  <div
                    className="truncate"
                    title={accountTitle}
                    style={{
                      font: '600 13px/17px "General Sans", sans-serif',
                      color:
                        "var(--navy)",
                    }}
                  >
                    {accountTitle}
                  </div>

                  {/* ===========================================
                      ROLE · ORGANISATION
                  ============================================ */}

                  <div
                    className="truncate"
                    title={accountDetail}
                    style={{
                      marginTop: "1px",
                      font: '400 12px/16px "General Sans", sans-serif',
                      color:
                        "var(--ink-muted)",
                    }}
                  >
                    {accountDetail}
                  </div>
                </>
              ) : (
                <div aria-busy="true" className="space-y-1.5">
                  <span className="sr-only">Loading account</span>
                  <Skeleton width="80%" height={12} radius={6} />
                  <Skeleton width="55%" height={10} radius={6} />
                </div>
              )}
            </div>
          )}

          {/* =================================================
              LOGOUT - replaces the avatar when collapsed
          ================================================== */}

          <button
            type="button"
            onClick={() => setLogoutModalOpen(true)}
            aria-label="Log out"
            title="Log out"
            className={`
              grid
              shrink-0
              cursor-pointer
              place-items-center
              text-(--ink-muted)
              transition-all
              hover:bg-[#fdecec]
              hover:text-[#c43d3d]
              ${FOCUS_RING}
              ${
                collapsed
                  ? "absolute top-1/2 left-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  : "h-8 w-8 rounded-lg"
              }
            `}
          >
            <LogOut
              size={18}
              strokeWidth={1.8}
            />
          </button>
        </div>
      </div>

      <ConfirmModal
        open={logoutModalOpen}
        confirmLoading={isLoggingOut}
        title="Log out of BharatPath?"
        description="You will need to sign in again to access this portal."
        confirmLabel="Log out"
        onClose={() => setLogoutModalOpen(false)}
        onConfirm={handleLogout}
      />
      {isLoggingOut && (
        <div className="fixed inset-0 z-[120]">
          <AccountDestinationLoading portal={portal} message="Signing you out…" />
        </div>
      )}
    </aside>
  );
}
