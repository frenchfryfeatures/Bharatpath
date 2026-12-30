"use client";

import { useCallback, useRef } from "react";

import { authService } from "@/features/auth/services/auth.service";
import { clearAccountDraft } from "@/features/student/onboarding/components/account-draft";
import { clearBrowserAuthStorage } from "@/lib/auth/token";
import { baseApi } from "@/store/api/base-api";
import { notificationApi } from "@/store/api/notification-api";
import { clearUser } from "@/store/common/slices/auth.slice";
import { clearTenant } from "@/store/common/slices/tenant.slice";
import { useAppDispatch } from "@/store/hooks";
import { resetStudentState } from "@/store/student/student.slice";

/** How long the other devices' sign-out may keep somebody waiting. */
const MAX_WAIT_MS = 4_000;

/** The one way out for a student, from the portal and from sign-up. It leaves nothing of theirs in the browser. */
export function useStudentLogout(): () => Promise<void> {
  const dispatch = useAppDispatch();
  const leaving = useRef(false);

  return useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        authService.logout(),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, MAX_WAIT_MS); }),
      ]);
    } catch {
      // Everything kept here is cleared below, whatever the answer was.
    }
    clearTimeout(timer);
    // What was typed at sign-up and a resume not saved yet are among these.
    clearBrowserAuthStorage();
    clearAccountDraft();
    dispatch(resetStudentState());
    dispatch(clearUser());
    dispatch(clearTenant());
    dispatch(baseApi.util.resetApiState());
    dispatch(notificationApi.util.resetApiState());
    window.location.replace("/login");
  }, [dispatch]);
}
