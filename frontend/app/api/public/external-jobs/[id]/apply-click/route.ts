export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[a-f0-9-]{36}$/i.test(id)) return new Response(null, { status: 404 });

  const base = (process.env.PUBLIC_JOBS_API_URL ?? process.env.NEXT_PUBLIC_API_URL ??
    "https://bharatpath-uat.duckdns.org/api/v1").replace(/\/$/, "");
  const upstream = new URL(`${base}/public/external-jobs/${id}/apply-click`);
  const surface = new URL(request.url).searchParams.get("surface");
  if (surface === "student_web" || surface === "public_web") upstream.searchParams.set("surface", surface);
  try {
    const response = await fetch(upstream, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return new Response(null, { status: response.ok ? 204 : response.status === 404 ? 404 : 502 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
