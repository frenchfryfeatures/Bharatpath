/**
 * A job's places, each city once (2026-12-01).
 *
 * The primary `location` and `additional_locations` often repeat a city in a
 * different spelling ("Bengaluru, India" and "Bengaluru"). Two places are the
 * same when the part before the first comma matches, ignoring case; the first
 * spelling wins. The mobile app's twin is `mobile-app/utils/jobLocations.ts`;
 * change both together.
 */
export function uniqueLocations(
  location: string | null | undefined,
  additional: readonly (string | null | undefined)[] = [],
): string[] {
  const seen = new Set<string>();
  const places: string[] = [];
  for (const raw of [location, ...additional]) {
    const place = raw?.trim();
    if (!place) continue;
    const key = place.split(",")[0].trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    places.push(place);
  }
  return places;
}
