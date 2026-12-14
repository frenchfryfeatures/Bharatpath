/** Same-origin, credential-free read of the configured public listings API. */
export async function GET(request: Request) {
  const base = (process.env.PUBLIC_JOBS_API_URL ?? "https://bharatpath-uat.duckdns.org/api/v1").replace(/\/$/, "");
  const incoming = new URL(request.url);
  const url = new URL(`${base}/public/jobs`);
  url.searchParams.set("limit", "100");
  const cursor = incoming.searchParams.get("cursor");
  if (cursor) url.searchParams.set("cursor", cursor);
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } });
    if (!response.ok) return Response.json({ message: "Jobs are temporarily unavailable. Please try again." }, { status: 502 });
    return Response.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ message: "Jobs are temporarily unavailable. Please try again." }, { status: 502 });
  }
}
