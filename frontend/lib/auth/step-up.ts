/*
 * The console's answer to a request the server wants more for: a reason, a
 * recent sign-in, or an authenticator (backend `require_permission`). One
 * wrapper around every request, so no screen has to know which routes ask.
 * No imports: `npm test` loads this file straight into Node.
 */

export const REASON_HEADER = "X-Access-Reason";

export type StepUpKind = "reason" | "reauth" | "mfa";

export type StepUpRequest = { subject: string; method: string; path: string };

export type StepUpUi = {
  askReason(request: StepUpRequest): Promise<string | null>;
  confirmIdentity(): Promise<boolean>;
  needAuthenticator(): void;
};

export function stepUpKind(error: unknown): StepUpKind | null {
  if (!error || typeof error !== "object") return null;
  const { status, data } = error as { status?: unknown; data?: { code?: unknown } };
  if (status === 403 && data?.code === "access_reason_required") return "reason";
  if (status === 401 && data?.code === "reauthentication_required") return "reauth";
  if (status === 403 && data?.code === "mfa_required") return "mfa";
  return null;
}

/** What a reason is about: reading on within one needs no second answer. */
export function reasonSubject(path: string): string {
  const route = path.split("?")[0];
  const candidate = route.match(/^\/admin\/candidates\/([^/]+)/);
  if (candidate) return `candidate:${candidate[1]}`;
  if (/^\/admin\/(analytics\/strips\/)?leads(\/|$)/.test(route)) return "leads";
  return route;
}

export function createStepUp(
  ui: StepUpUi,
  { now = Date.now, ttlMs = 15 * 60_000 }: { now?: () => number; ttlMs?: number } = {},
) {
  // In memory only, and per person: a reload or a sign-out forgets them.
  const reasons = new Map<string, { text: string; at: number }>();
  const asking = new Map<string, Promise<string | null>>();
  let confirming: Promise<boolean> | null = null;

  const remembered = (key: string): string | null => {
    const entry = reasons.get(key);
    return entry && now() - entry.at <= ttlMs ? entry.text : null;
  };

  /* A page's reads arrive together and get one question; each change gets its own. */
  function ask(key: string, request: StepUpRequest, reading: boolean): Promise<string | null> {
    if (!reading) return ui.askReason(request);
    let pending = asking.get(key);
    if (!pending) {
      pending = ui.askReason(request).finally(() => asking.delete(key));
      asking.set(key, pending);
    }
    return pending;
  }

  function confirm(): Promise<boolean> {
    confirming ??= ui.confirmIdentity().finally(() => {
      confirming = null;
    });
    return confirming;
  }

  async function run<T extends { error?: unknown }>(
    send: (headers: Record<string, string>) => Promise<T>,
    { method, path, who }: { method: string; path: string; who: string },
  ): Promise<T> {
    const reading = method.toUpperCase() === "GET";
    const subject = reasonSubject(path);
    const key = `${who}:${subject}`;
    const headers: Record<string, string> = {};
    let reason = reading ? remembered(key) : null;
    if (reason) headers[REASON_HEADER] = encodeURIComponent(reason);
    let asked = false;
    let confirmed = false;

    let result = await send({ ...headers });
    for (;;) {
      const kind = stepUpKind(result.error);
      if (kind === "reason" && !asked) {
        asked = true;
        // Another request may have been answered while this one was in flight.
        const known = reading && !headers[REASON_HEADER] ? remembered(key) : null;
        reason = known ?? (await ask(key, { subject, method, path }, reading))?.trim() ?? null;
        if (!reason) break;
        headers[REASON_HEADER] = encodeURIComponent(reason);
      } else if (kind === "reauth" && !confirmed) {
        confirmed = true;
        if (!(await confirm())) break;
      } else {
        if (kind === "mfa") ui.needAuthenticator();
        break;
      }
      result = await send({ ...headers });
    }
    if (reading && reason && !result.error) reasons.set(key, { text: reason, at: now() });
    return result;
  }

  return { run, forget: () => reasons.clear() };
}
