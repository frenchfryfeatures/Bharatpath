"use client";

/**
 * The three things a sensitive action may ask for: why, "confirm it's you",
 * and an authenticator. Mounted once, in the admin layout; `lib/auth/step-up`
 * decides when each is needed, so no screen here has to.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ADMIN_STYLE } from "@/features/admin/shared/layout";
import { confirmTotpCodeCognito, formatCognitoError, signInWithCognito } from "@/lib/auth/cognito";
import { holdRefresh } from "@/lib/auth/refresh-session";
import type { StepUpRequest } from "@/lib/auth/step-up";
import { registerStepUpHost, stepUp } from "@/lib/auth/step-up-host";
import { setStoredToken } from "@/lib/auth/token";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";

type Question =
  | { kind: "reason"; request: StepUpRequest; answer: (reason: string | null) => void }
  | { kind: "reauth"; answer: (confirmed: boolean) => void }
  | { kind: "mfa"; answer: () => void };

export function StepUpDialogs() {
  const [queue, setQueue] = useState<Question[]>([]);
  // What to tell anybody still waiting if the console closes.
  const waiting = useRef(new Set<() => void>());

  useEffect(() => {
    const open = waiting.current;
    function put<T>(build: (answer: (value: T) => void) => Question, declined: T): Promise<T> {
      return new Promise<T>((resolve) => {
        const decline = () => resolve(declined);
        open.add(decline);
        setQueue((current) => [
          ...current,
          build((value) => {
            open.delete(decline);
            resolve(value);
            setQueue((rest) => rest.slice(1));
          }),
        ]);
      });
    }

    const unregister = registerStepUpHost({
      askReason: (request) => put<string | null>((answer) => ({ kind: "reason", request, answer }), null),
      confirmIdentity: () => put<boolean>((answer) => ({ kind: "reauth", answer }), false),
      needAuthenticator: () => {
        setQueue((current) =>
          current.some((question) => question.kind === "mfa")
            ? current
            : [...current, { kind: "mfa", answer: () => setQueue((rest) => rest.slice(1)) }],
        );
      },
    });

    return () => {
      unregister();
      open.forEach((decline) => decline());
      open.clear();
      stepUp.forget();
    };
  }, []);

  const question = queue[0];
  if (!question) return null;
  if (question.kind === "reason") {
    return <ReasonDialog key={queue.length} request={question.request} onAnswer={question.answer} />;
  }
  if (question.kind === "reauth") return <ConfirmIdentityDialog onAnswer={question.answer} />;
  return <AuthenticatorDialog onClose={question.answer} />;
}

function ReasonDialog({ request, onAnswer }: { request: StepUpRequest; onAnswer: (reason: string | null) => void }) {
  const [reason, setReason] = useState("");
  const usable = reason.trim().length >= 5;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (usable) onAnswer(reason.trim());
  };

  return (
    <Modal
      open
      title={request.method === "GET" ? "Why do you need to see this?" : "Why are you doing this?"}
      description="This is recorded in the audit log with your name, the time and your IP address."
      onClose={() => onAnswer(null)}
      panelClassName="max-w-[480px]"
    >
      <form onSubmit={submit} className="space-y-3">
        <label className={`block ${ADMIN_STYLE.label}`}>
          Reason
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="For example: the candidate asked us to check their account"
            className={`${ADMIN_STYLE.input} mt-1 h-auto resize-y py-2`}
          />
        </label>
        <p className="text-[11px] text-[#7b8494]">At least 5 characters.</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onAnswer(null)}>Cancel</Button>
          <Button type="submit" disabled={!usable}>Continue</Button>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmIdentityDialog({ onAnswer }: { onAnswer: (confirmed: boolean) => void }) {
  const { user } = useSessionIdentity();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const release = useRef<(() => void) | null>(null);

  const finish = useCallback(
    (confirmed: boolean) => {
      release.current?.();
      release.current = null;
      onAnswer(confirmed);
    },
    [onAnswer],
  );
  useEffect(() => () => release.current?.(), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    release.current ??= holdRefresh();
    try {
      const result = needsCode
        ? await confirmTotpCodeCognito(code)
        : await signInWithCognito({ email: user?.email ?? "", password, pool: "BUSINESS" });
      if (result.status === "COMPLETE") {
        setStoredToken(result.accessToken);
        finish(true);
        return;
      }
      if (result.status === "TOTP_REQUIRED") setNeedsCode(true);
      else setError("Your account needs attention. Sign out, then sign in again.");
    } catch (failure) {
      setError(formatCognitoError(failure));
    }
    setBusy(false);
  };

  return (
    <Modal
      open
      title="Confirm it's you"
      description="This action needs a sign-in from the last few minutes. You stay signed in."
      onClose={() => finish(false)}
      closeDisabled={busy}
      panelClassName="max-w-[440px]"
    >
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[13px] font-semibold text-[#172033]">{user?.email}</p>
        {needsCode ? (
          <label className={`block ${ADMIN_STYLE.label}`}>
            Code from your authenticator
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              className={`${ADMIN_STYLE.input} mt-1 tracking-[0.3em]`}
            />
          </label>
        ) : (
          <label className={`block ${ADMIN_STYLE.label}`}>
            Password
            <input
              autoFocus
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={`${ADMIN_STYLE.input} mt-1`}
            />
          </label>
        )}
        {error ? <p role="alert" className="text-[12px] font-semibold text-[#b42318]">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => finish(false)}>Cancel</Button>
          <Button type="submit" isLoading={busy} disabled={needsCode ? code.length !== 6 : !password}>Confirm</Button>
        </div>
      </form>
    </Modal>
  );
}

function AuthenticatorDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  return (
    <Modal
      open
      title="Set up an authenticator first"
      description="Sensitive actions need an authenticator app on your account. After you set it up, it can take a minute to take effect."
      onClose={onClose}
      panelClassName="max-w-[440px]"
    >
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Not now</Button>
        <Button
          type="button"
          onClick={() => {
            onClose();
            router.push("/admin/settings?tab=account");
          }}
        >
          Set it up
        </Button>
      </div>
    </Modal>
  );
}
