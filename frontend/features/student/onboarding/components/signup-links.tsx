"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { useStudentLogout } from "@/features/student/shell/use-student-logout";

const LINKS = [
  { label: "My college is paying", detail: "Enter their code, or answer their invitation", href: "/student/college" },
  { label: "Help and support", href: "/student/support" },
  { label: "Privacy policy", href: "/student/profile/privacy-policy" },
  { label: "Delete my account", href: "/student/profile/privacy-policy#your-data" },
];

const row = "flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition hover:bg-[#F7F4EC] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#5F4DB2] disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none";

/**
 * Under the plans during sign-up: somebody who has not paid cannot reach Home,
 * so what they may still need is here.
 */
export function SignUpLinks() {
  const logout = useStudentLogout();
  const [leaving, setLeaving] = useState(false);
  return (
    <ul className="m-0 list-none divide-y divide-[#F0EBDF] overflow-hidden rounded-[20px] border border-[#E7E0D4] bg-white p-0 text-[14px] leading-5 text-[#0A1931]">
      {LINKS.map(({ label, detail, href }) => (
        <li key={label}>
          <Link href={href} className={row}>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{label}</span>
              {detail && <span className="mt-0.5 block text-[12px] leading-[17px] text-[#5F6B80]">{detail}</span>}
            </span>
            <ChevronRight size={16} className="shrink-0 text-[#5F6B80]" aria-hidden="true" />
          </Link>
        </li>
      ))}
      <li>
        <button type="button" disabled={leaving} onClick={() => { setLeaving(true); void logout(); }} className={row}>
          <span className="flex-1 font-medium">Log out</span>
          <ChevronRight size={16} className="shrink-0 text-[#5F6B80]" aria-hidden="true" />
        </button>
      </li>
    </ul>
  );
}
