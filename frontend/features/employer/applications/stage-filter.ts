import type { EmployerApplicationStage } from "@/store/employer/applications/applications.api";

import { APPLICATION_COLUMNS } from "./data";

/*
 * The stage picked in the Grid and List views: "all", a board column's id, or
 * one of the two invitation lists (people asked, who have not applied).
 */
export function parseStageFilter(value: string | null): string {
  const known =
    value === "invited" ||
    value === "declined" ||
    APPLICATION_COLUMNS.some((column) => column.id === value);
  return value && known ? value : "all";
}

/** The API's name for a column, so one stage is asked for across every page. */
export function apiStageFor(
  filter: string,
): EmployerApplicationStage | undefined {
  return APPLICATION_COLUMNS.some((column) => column.id === filter)
    ? (filter.toUpperCase() as EmployerApplicationStage)
    : undefined;
}
