import { baseApi } from "@/store/api/base-api";

const prefix = "/admin/external-jobs";

export type ListingStatus =
  | "live"
  | "closed"
  | "held"
  | "hidden"
  | "expired"
  | "aged"
  | "duplicate"
  | "deleted"
  | "paused"
  | "blocked";

export type Listing = {
  id: string;
  external_id: string;
  title: string;
  locations: string[];
  origin: "import" | "manual";
  status: ListingStatus;
  status_note: string | null;
  apply_url: string;
  source_url: string;
  posted_at: string | null;
  first_seen_at: string;
  last_verified_at: string;
  admin_edited: boolean;
  duplicate_of: string | null;
  review_reason: string | null;
};

export type ListingDetail = Listing & {
  description: string;
  work_mode: "ONSITE" | "HYBRID" | "REMOTE" | null;
  employment_type: string | null;
  department: string | null;
  experience_min_years: number | null;
  experience_max_years: number | null;
  valid_through: string | null;
  skills: string[];
};

export type ListingPage = {
  items: Listing[];
  total: number;
  counts: Partial<Record<ListingStatus, number>>;
  next_cursor: string | null;
};

/** What staff type. Optional fields are `null` to clear them on an edit. */
export type ListingWrite = {
  title: string;
  locations: string[];
  apply_url: string;
  source_url?: string | null;
  description: string;
  work_mode: ListingDetail["work_mode"];
  employment_type: string | null;
  department: string | null;
  experience_min_years: number | null;
  experience_max_years: number | null;
  valid_through: string | null;
  skills: string[];
};

export type ListingQuery = { sourceId: string; status: string; q: string; cursor?: string };

export type Place = { name_key: string; name: string; origin: "learned" | "staff"; jobs_seen: number };
export type PlacePage = { items: Place[]; total: number; next_cursor: string | null };

function search(params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? "?" + text : "";
}

export const listingsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    sourceListings: build.query<ListingPage, ListingQuery>({
      query: ({ sourceId, status, q, cursor }) =>
        `${prefix}/sources/${sourceId}/jobs` + search({ status: status === "all" ? undefined : status, q, cursor, limit: "20" }),
    }),
    sourceListing: build.query<ListingDetail, { sourceId: string; id: string }>({
      query: ({ sourceId, id }) => `${prefix}/sources/${sourceId}/jobs/${id}`,
    }),
    createListing: build.mutation<ListingDetail, { sourceId: string; body: ListingWrite }>({
      query: ({ sourceId, body }) => ({ url: `${prefix}/sources/${sourceId}/jobs`, method: "POST", body }),
    }),
    updateListing: build.mutation<ListingDetail, { sourceId: string; id: string; body: Partial<ListingWrite> }>({
      query: ({ sourceId, id, body }) => ({ url: `${prefix}/sources/${sourceId}/jobs/${id}`, method: "PATCH", body }),
    }),
    deleteListing: build.mutation<void, { sourceId: string; id: string }>({
      query: ({ sourceId, id }) => ({ url: `${prefix}/sources/${sourceId}/jobs/${id}`, method: "DELETE" }),
    }),
    restoreListing: build.mutation<ListingDetail, { sourceId: string; id: string }>({
      query: ({ sourceId, id }) => ({ url: `${prefix}/sources/${sourceId}/jobs/${id}/restore`, method: "POST" }),
    }),
    externalPlaces: build.query<PlacePage, { q: string; cursor?: string }>({
      query: ({ q, cursor }) => `${prefix}/places` + search({ q, cursor, limit: "50" }),
    }),
    addExternalPlace: build.mutation<Place, string>({
      query: (name) => ({ url: `${prefix}/places`, method: "POST", body: { name } }),
    }),
    removeExternalPlace: build.mutation<void, string>({
      query: (nameKey) => ({ url: `${prefix}/places/${encodeURIComponent(nameKey)}`, method: "DELETE" }),
    }),
    syncAllExternalSources: build.mutation<{ queued: number }, void>({
      query: () => ({ url: `${prefix}/sources/sync`, method: "POST" }),
    }),
  }),
});

export const statusLabels: Record<ListingStatus, string> = {
  live: "Live",
  closed: "Closed at source",
  held: "Held for review",
  hidden: "Hidden",
  expired: "Expired",
  aged: "Over 3 months old",
  duplicate: "Duplicate",
  deleted: "Deleted",
  paused: "Source paused",
  blocked: "Company on BharatPath",
};

export const statusTones: Record<ListingStatus, "success" | "muted" | "warning" | "danger" | "info"> = {
  live: "success",
  closed: "muted",
  held: "warning",
  hidden: "muted",
  expired: "muted",
  aged: "muted",
  duplicate: "info",
  deleted: "danger",
  paused: "muted",
  blocked: "danger",
};
