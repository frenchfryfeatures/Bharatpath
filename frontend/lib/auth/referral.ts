import { backendBaseUrl } from "./backend-auth";

type Invite = {
  code: string;
  tags: Record<string, string>;
  journey_id?: string;
  email?: string;
  expires: number;
};

const key = "bharatpath:signup:invite";
let memory: Invite | undefined;
let visiting: Promise<void> | undefined;

function read(): Invite | undefined {
  try {
    const saved: Invite = memory ?? JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (typeof saved?.code === "string" && saved.expires > Date.now()) return saved;
  } catch { /* No browser storage. */ }
}

function save(value?: Invite) {
  memory = value;
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch { /* Keep the in-memory copy through confirmation. */ }
}

async function track(event: "click" | "start", invite: Invite): Promise<string> {
  const response = await fetch(`${backendBaseUrl()}/auth/referrals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...invite.tags, code: invite.code, event, journey_id: invite.journey_id }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    throw new Error(response.status === 422
      ? "Check your friend's referral code or remove it to continue."
      : "We couldn't verify the referral code. Please try again.");
  }
  return (await response.json()).journey_id;
}

export function initialInvite() {
  if (typeof window === "undefined") return "";
  return (new URLSearchParams(window.location.search).get("ref") || read()?.code || "")
    .trim().toUpperCase().slice(0, 40);
}

// This runs on the signup landing page before the form is displayed. Remove the
// invite parameters once captured so refresh and React development replays do
// not manufacture another click. Preserve any unrelated onboarding parameters.
export function captureInvite() {
  const url = new URL(window.location.href);
  if (!url.searchParams.get("ref")) return;
  const code = initialInvite();
  const tags: Record<string, string> = {};
  for (const field of ["utm_source","utm_medium","utm_campaign","utm_content","utm_term"]) {
    const value = url.searchParams.get(field);
    if (value) tags[field] = value.slice(0, 128);
    url.searchParams.delete(field);
  }
  url.searchParams.delete("ref");
  const invite = { code, tags, expires: Date.now() + 30 * 86400000 };
  save(invite);
  window.history.replaceState(window.history.state, "", url);
  visiting = track("click", invite).then((journey_id) => {
    if (memory === invite) save({ ...invite, journey_id });
  }).catch(() => { /* Revalidate on submit, retaining the original campaign. */ });
}

export async function openInviteInApp(code: string) {
  await visiting;
  const saved = read();
  const params = new URLSearchParams({ step: "signup", ref: code });
  if (saved?.code === code) {
    if (saved.journey_id) params.set("journey", saved.journey_id);
    else for (const [key, tag] of Object.entries(saved.tags)) params.set(key, tag);
  }
  window.location.href = `bharatpath:///?${params}`;
}

export async function beginInvite(raw: string, email: string) {
  const code = raw.trim().toUpperCase();
  if (!code) return save();
  await visiting;
  const saved = read();
  const invite = saved?.code === code ? saved : { code, tags: {}, expires: Date.now() + 30 * 86400000 };
  const journey_id = await track("start", invite);
  save({ ...invite, journey_id, email: email.trim().toLowerCase() });
}

export function pendingInvite(email: string) {
  const invite = read();
  return invite?.email && invite.email === email.trim().toLowerCase() ? invite.journey_id : undefined;
}

export function clearInvite() {
  save();
}
