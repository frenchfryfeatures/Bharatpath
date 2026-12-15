import "server-only";

import { GOV_BULLETIN, type GovBulletinData } from "@/content/gov";

interface PublicSource {
  source_key: string;
  name: string;
  homepage: string;
  state: string;
  category: string | null;
}

export async function loadGovBulletin(): Promise<GovBulletinData | null> {
  // Read the same environment that the admin console writes to.
  const base = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
  const fallback = process.env.NODE_ENV === "development" ? GOV_BULLETIN : null;
  if (!base) return fallback;

  try {
    const response = await fetch(`${base}/public/government-job-sources`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) return fallback;
    const registry: PublicSource[] = await response.json();
    const byKey = new Map(registry.map((source) => [source.source_key, source]));
    const counts = new Map<string, number>();
    const notices = GOV_BULLETIN.notices.flatMap((notice) => {
      const source = byKey.get(notice.sourceId);
      if (!source) return [];
      counts.set(notice.sourceId, (counts.get(notice.sourceId) ?? 0) + 1);
      return [{
        ...notice,
        sourceName: source.name,
        state: source.state,
        category: source.category ?? notice.category,
      }];
    });
    return {
      fetchedAt: notices.length ? GOV_BULLETIN.fetchedAt : null,
      notices,
      sources: registry.map((source) => ({
        id: source.source_key,
        name: source.name,
        homepage: source.homepage,
        state: source.state,
        count: counts.get(source.source_key) ?? 0,
      })),
    };
  } catch {
    return fallback;
  }
}
