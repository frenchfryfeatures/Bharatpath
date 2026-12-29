"use client";

import { useState } from "react";

import { ApiError } from "@/lib/api/errors";
import { beginInvite } from "@/lib/auth/referral";
import { rememberAgreement } from "@/lib/auth/sign-up-agreement";
import { authService } from "../services/auth.service";
import type { SignupResponse } from "../types";

type Pool = "CANDIDATE" | "BUSINESS";

export type SignupPhase = "DETAILS" | "CONFIRM" | "TOTP_SETUP" | "TOTP_CODE" | "SIGN_IN_REQUIRED";

export const MIN_PASSWORD_LENGTH = 12;
export const MIN_CANDIDATE_PASSWORD_LENGTH = 8;

export function minPasswordLength(pool: Pool = "BUSINESS"): number {
  return pool === "CANDIDATE" ? MIN_CANDIDATE_PASSWORD_LENGTH : MIN_PASSWORD_LENGTH;
}

export function passwordError(password: string, pool: Pool = "BUSINESS"): string | undefined {
  const minimumLength = minPasswordLength(pool);
  if (password.length < minimumLength) {
    return `Use at least ${minimumLength} characters.`;
  }
  if (
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password) ||
    (pool === "BUSINESS" && !/[^A-Za-z0-9]/.test(password))
  ) {
    return pool === "CANDIDATE" ? "Include an uppercase letter, a lowercase letter and a number." : "Include an uppercase letter, a lowercase letter, a number and a symbol.";
  }
  return undefined;
}

/**
 * The Cognito sign-up sequence both account steps share: email and password,
 * the emailed confirmation code. `onSignedUp` fires once a session exists.
 */
export function useSignupFlow(
  pool: Pool,
  onSignedUp: (session: SignupResponse, email: string) => void | Promise<void>,
) {
  const [phase, setPhase] = useState<SignupPhase>("DETAILS");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [existingAccount, setExistingAccount] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [totpSetup, setTotpSetup] = useState<{ sharedSecret: string; setupUri: string } | null>(null);

  /** True when it went through. */
  const run = async (action: () => Promise<void>): Promise<boolean> => {
    setError(null);
    setNotice(null);
    setExistingAccount(false);
    setBusy(true);
    try {
      await action();
      return true;
    } catch (caught) {
      setExistingAccount(caught instanceof ApiError && caught.status === 409);
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not create your account. Please try again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const register = (nextEmail: string, nextPassword: string, invite = "") =>
    run(async () => {
      if (pool === "CANDIDATE") await beginInvite(invite, nextEmail);
      await authService.signup({ email: nextEmail, password: nextPassword, pool });
      // Both forms that call this refuse to until the box is ticked.
      rememberAgreement(nextEmail);
      setEmail(nextEmail);
      setPassword(nextPassword);
      setPhase("CONFIRM");
    });

  const confirm = (code: string) =>
    run(async () => {
      const result = await authService.completeSignup({ email, password, code, pool });

      if (result.status === "COMPLETE") {
        await onSignedUp(result.session, email);
        return;
      }

      if (result.status === "TOTP_SETUP_REQUIRED") {
        setTotpSetup({ sharedSecret: result.sharedSecret, setupUri: result.setupUri });
        setPhase("TOTP_SETUP");
      } else if (result.status === "TOTP_REQUIRED") {
        setPhase("TOTP_CODE");
      } else {
        setPhase("SIGN_IN_REQUIRED");
      }
    });

  const completeTotp = (code: string) =>
    run(async () => {
      const session = await authService.completeSignupTotp({
        email,
        code,
        pool,
        setup: phase === "TOTP_SETUP",
      });
      await onSignedUp(session, email);
    });

  const resend = () =>
    run(async () => {
      await authService.resendSignupCode(email, pool);
      setNotice("A new code was sent to your email.");
    });

  const back = () => {
    setError(null);
    setNotice(null);
    setPhase("DETAILS");
  };

  return {
    phase,
    email,
    existingAccount,
    error,
    notice,
    busy,
    totpSetup,
    register,
    confirm,
    completeTotp,
    resend,
    back,
  };
}
