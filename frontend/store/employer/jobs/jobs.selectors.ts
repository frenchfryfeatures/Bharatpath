import type { RootState } from "@/store";

export const selectJobsStatusFilter = (
  state: RootState,
) => state.employerJobs.statusFilter;

export const selectJobsLocationFilter = (state: RootState) =>
  state.employerJobs.locationFilter;

export const selectJobsApplicantsFilter = (state: RootState) =>
  state.employerJobs.applicantsFilter;

export const selectJobsSort = (state: RootState) => state.employerJobs.sort;
