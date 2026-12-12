import data from "@/content/gov-jobs.json";

export interface GovNotice {
  id: string;
  title: string;
  link: string;
  sourceId: string;
  sourceName: string;
  state: string;
  category: string;
  publishedAt: string | null;
  lastDate: string | null;
  vacancies?: number;
  sourcePage?: boolean;
}

export interface GovSource {
  id: string;
  name: string;
  homepage: string | null;
  state: string;
  count: number;
}

export interface GovBulletinData {
  fetchedAt: string | null;
  sources: GovSource[];
  notices: GovNotice[];
}

/** Snapshot written by npm run fetch:gov. */
export const GOV_BULLETIN = data as GovBulletinData;
