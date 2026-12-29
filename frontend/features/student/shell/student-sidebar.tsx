"use client";
import { BrandWordmark } from "@/components/common/brand-wordmark";


import { LoadingImage } from "@/components/common/loading/loading-image";
import { BrandIcon } from "@/components/common/brand-icon";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ArrowLeftToLine, LogOut, X } from "lucide-react";

import { useGetStudentProfileQuery } from "@/store/student";
import { useGetProfileImageQuery } from "@/store/api/profile-image-api";
import { initials } from "@/features/student/formatters";
import {
  identityDisplayLabel,
  identityInitials,
  useSessionIdentity,
} from "@/lib/auth/use-session-identity";

import { studentNavItems, unfinishedNavItems, isNavItemActive } from "./nav-items";
import { useUnfinishedSignUp } from "./unfinished-sign-up";

/*
 * ==========================================================================
 * STUDENT SIDEBAR CONTENT
 *
 * One nav body shared by the desktop rail (collapsible) and the mobile drawer.
 * `collapsed` shrinks it to an icon rail; `onToggleCollapse` renders the
 * in-sidebar collapse control (desktop); `onNavigate` closes the drawer on a
 * selection; `onClose` renders the drawer's close button; `onLogout` opens the
 * shared confirmation modal owned by the shell.
 * ==========================================================================
 */

export function StudentSidebarContent({
  collapsed = false,
  onNavigate,
  onLogout,
  onToggleCollapse,
  onClose,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  onLogout: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const unfinished = useUnfinishedSignUp();
  const home = unfinished ? { href: "/signup/student", label: "BharatPath" } : { href: "/student", label: "Student home" };
  const { data: profile } = useGetStudentProfileQuery(undefined, { skip: unfinished !== null });
  const { user: identity } = useSessionIdentity();
  const { data: photo } = useGetProfileImageQuery("photo", { skip: !identity || unfinished !== null });
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const photoUrl = photo?.url && photo.url !== failedPhoto ? photo.url : null;
  const email = identity?.email || null;
  const displayName = profile?.fullName?.trim() || identityDisplayLabel(identity, "Student");
  const detail = profile?.fullName && email ? email : "Student account";
  const avatarInitials = profile?.fullName
    ? initials(profile.fullName)
    : identityInitials(email);

  const rowClass = (active: boolean) =>
    [
      "flex items-center min-h-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#5F4DB2] rounded-lg text-[13px] leading-[17px] font-semibold transition-colors",
      collapsed ? "justify-center px-2 py-2.5" : "gap-2.75 px-2.75 py-2.5",
      active
        ? "bg-[#F1EAF7] text-[#0A1931]"
        : "group text-[#5F6B80] hover:bg-[#F7F4EC] hover:text-[#0A1931]",
    ].join(" ");

  return (
    <div className="flex h-full w-full flex-col bg-white">
      {/* Brand + collapse */}
      <div
        className={[
          "flex min-h-[68px] shrink-0 items-center",
          collapsed ? "justify-center px-2" : "gap-2.25 pt-5 pr-3 pb-4 pl-4",
        ].join(" ")}
      >
        {collapsed ? (
          <span className="group relative grid h-8 w-8 place-items-center">
            <Link
              href={home.href}
              onClick={onNavigate}
              aria-label={home.label}
              className="absolute inset-0 transition-opacity group-hover:opacity-0"
            >
              <BrandIcon alt="" className="h-full w-full" sizes="32px" />
            </Link>
            {onToggleCollapse ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="absolute inset-0 grid place-items-center rounded-xl opacity-0 transition-opacity hover:bg-[#F7F4EC] group-hover:opacity-100"
              >
                <ArrowLeftToLine size={16} className="rotate-180 text-[#5F6B80]" />
              </button>
            ) : null}
          </span>
        ) : (
          <>
            <Link
              href={home.href}
              onClick={onNavigate}
              aria-label={home.label}
              className="flex min-w-0 flex-1 items-center gap-2.5"
            >
              <span className="h-8 w-8 shrink-0">
                <BrandIcon alt="" className="h-full w-full" sizes="32px" />
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[14px] leading-[17px] font-extrabold tracking-[-0.01em] text-[#0A1931]">
                  <BrandWordmark />
                </span>
                <span className="text-[10px] leading-[13px] font-bold uppercase tracking-[0.14em] text-[#5F6B80]">
                  Student
                </span>
              </span>
            </Link>

            {onToggleCollapse ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#5F6B80] transition-colors hover:bg-[#F7F4EC]"
              >
                <ArrowLeftToLine size={16} />
              </button>
            ) : null}

            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#5F6B80] transition-colors hover:bg-[#F7F4EC]"
              >
                <X size={18} />
              </button>
            ) : null}
          </>
        )}
      </div>

      {/* Nav */}
      <nav className="bp-scrollbar flex flex-1 flex-col gap-1 overflow-y-auto px-3">
        {(unfinished ? unfinishedNavItems(unfinished) : studentNavItems).map((item) => {
          const active = isNavItemActive(item.href, pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? item.label : undefined}
              className={rowClass(active)}
            >
              <Icon
                size={16}
                strokeWidth={active ? 2.8 : 2.5}
                className={active ? "shrink-0" : "shrink-0 text-[#324563] group-hover:text-[#0A1931]"}
              />
              {!collapsed ? item.label : null}
            </Link>
          );
        })}
      </nav>

      {/* Footer: profile + logout icon */}
      <div className="mt-auto shrink-0 border-t border-[#E7E0D4]">
        {unfinished ? (
          <div className="p-3">
            <button type="button" onClick={onLogout} aria-label="Log out" title={collapsed ? "Log out" : undefined} className={`w-full cursor-pointer ${rowClass(false)}`}>
              <LogOut size={16} strokeWidth={1.9} className="shrink-0" />
              {!collapsed ? "Log out" : null}
            </button>
          </div>
        ) : <div
          className={[
            "flex min-h-[76px] items-center gap-2.5",
            collapsed ? "group relative flex-col justify-center px-2 py-3" : "px-4",
          ].join(" ")}
        >
          <Link
            href="/student/profile"
            onClick={onNavigate}
            title={collapsed ? displayName : undefined}
            className={[
              "flex min-w-0 items-center gap-2.5 rounded-lg transition-colors",
              collapsed ? "group-hover:opacity-0" : "flex-1",
            ].join(" ")}
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#5F4DB2] text-[13px] font-bold text-white">
              {photoUrl ? (
                <LoadingImage
                  src={photoUrl}
                  alt=""
                  onError={() => setFailedPhoto(photoUrl)}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : avatarInitials}
            </span>
            {!collapsed ? (
              <span className="flex min-w-0 flex-col">
                <span
                  className="truncate text-[13px] font-semibold text-[#0A1931]"
                  title={displayName}
                >
                  {displayName}
                </span>
                <span
                  className="truncate text-[12px] text-[#5F6B80]"
                  title={detail}
                >
                  {detail}
                </span>
              </span>
            ) : null}
          </Link>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Log out"
            title="Log out"
            className={[
              "grid shrink-0 place-items-center text-[#5F6B80] transition-all hover:bg-[#F8E6E0] hover:text-[#993A22]",
              collapsed
                ? "absolute top-1/2 left-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 group-hover:opacity-100 focus-visible:bg-[#F8E6E0] focus-visible:opacity-100"
                : "h-8 w-8 rounded-lg",
            ].join(" ")}
          >
            <LogOut size={16} strokeWidth={1.9} />
          </button>
        </div>}
      </div>
    </div>
  );
}
