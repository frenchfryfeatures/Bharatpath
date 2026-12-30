"use client";

import { createContext, useContext } from "react";

import type { OnboardingNextStep } from "@/store/student/onboarding.api";

/**
 * The step a student still has before Home, given by the gate to the menu
 * around the few pages that are open to them. Null for everybody else.
 */
export const UnfinishedSignUp = createContext<Exclude<OnboardingNextStep, "HOME"> | null>(null);

export const useUnfinishedSignUp = () => useContext(UnfinishedSignUp);
