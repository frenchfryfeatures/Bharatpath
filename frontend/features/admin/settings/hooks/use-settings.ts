"use client";

import {
  useAppDispatch,
  useAppSelector,
} from "@/store/hooks";

import {
  selectAdminSettings,
  setSettingsTab,
} from "@/store/admin";
import {
  useGetAdminKybApprovalModeQuery,
  useSetAdminKybApprovalModeMutation,
} from "@/store/api/admin-api";

import { useMayAct, useStaff } from "@/features/admin/shared/use-staff";
import { canSeeSettingsTab } from "@/lib/auth/staff-access";

import type {
  KybMode,
  SettingsTab,
} from "../types";

export function useSettings() {
  const dispatch = useAppDispatch();

  const state = useAppSelector(
    selectAdminSettings,
  );
  const canSeeApproval = canSeeSettingsTab(useStaff(), "approval");
  const configQuery = useGetAdminKybApprovalModeQuery(undefined, { skip: !canSeeApproval });
  const [setApprovalMode, modeMutation] = useSetAdminKybApprovalModeMutation();

  const setTab = (
    tab: SettingsTab,
  ) => {
    dispatch(setSettingsTab(tab));
  };

  // Anyone who reviews employers can read the switch; flipping it is
  // `kyb.configure`, which only a super admin holds.
  const canChangeKybMode = useMayAct("kyb.configure");

  const setKybMode = async (mode: KybMode) => {
    await setApprovalMode(mode === "manual").unwrap();
  };

  return {
    state: {
      ...state,
      kybMode: configQuery.data?.review_required ? "manual" as const : "auto" as const,
    },

    isLoading: configQuery.isLoading,

    error: configQuery.error,

    canChangeKybMode,

    isSaving: modeMutation.isLoading,
    saveError: modeMutation.error,
    setKybMode,

    setTab,
  };
}
