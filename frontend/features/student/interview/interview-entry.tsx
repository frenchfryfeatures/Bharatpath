"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { clearInterviewEntry, hasInterviewEntry } from "./privacy";

export function InterviewEntry({ target, children }: { target: string; children: ReactNode }) {
  const router = useRouter();
  const [allowed] = useState(() => hasInterviewEntry(target) ? target : null);
  useEffect(() => {
    if (allowed === target) clearInterviewEntry(target);
    else router.replace("/student/interview");
  }, [allowed, router, target]);
  return allowed === target ? children : null;
}
