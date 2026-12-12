export async function GET(request: Request, context: { params: Promise<{ parts?: string[] }> }) {
  const { parts = [] } = await context.params;
  if (parts.length > 1 || (parts[0] && !/^[a-f0-9-]{36}$/i.test(parts[0]))) {
    return Response.json({ message: "Listing unavailable." }, { status: 404 });
  }

  const base = (process.env.PUBLIC_JOBS_API_URL ?? process.env.NEXT_PUBLIC_API_URL ??
    "https://bharatpath-uat.duckdns.org/api/v1").replace(/\/$/, "");
  const incoming = new URL(request.url);
  const upstream = new URL(`${base}/public/external-jobs${parts[0] ? `/${parts[0]}` : ""}`);
  for (const name of ["cursor", "q", "location"]) {
    const value = incoming.searchParams.get(name);
    if (value) upstream.searchParams.set(name, value);
  }
  try {
    const response = await fetch(upstream, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json" },
    });
    if (response.status === 404 && parts.length) {
      return Response.json({ message: "Listing unavailable." }, { status: 404 });
    }
    if (response.ok) {
      return Response.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
    }
  } catch {
    // Surface upstream errors as a retryable state on the board.
  }
  return Response.json({ message: "Company listings are temporarily unavailable." }, { status: 502 });
}
