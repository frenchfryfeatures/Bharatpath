import {
  createSlice,
  PayloadAction,
} from "@reduxjs/toolkit";

import type { JobStatus } from "@/features/employer/jobs/types";

export type JobsStatusFilter = "all" | JobStatus;
export type JobsApplicantsFilter = "all" | "with" | "without";

/** What the list is sorted by, and which way, as one choice. */
export type JobsSort =
  | "created_desc"
  | "created_asc"
  | "title_asc"
  | "title_desc"
  | "applicants_desc"
  | "applicants_asc"
  | "pay_desc"
  | "pay_asc";

/** Kept here, not in the page, so opening a job and coming back keeps them. */
export interface EmployerJobsState {
  statusFilter: JobsStatusFilter;
  /** A whole location as the API lists them; empty means every location. */
  locationFilter: string;
  applicantsFilter: JobsApplicantsFilter;
  sort: JobsSort;
}

const initialState: EmployerJobsState = {
  statusFilter: "all",
  locationFilter: "",
  applicantsFilter: "all",
  sort: "created_desc",
};

const jobsSlice = createSlice({
  name: "employerJobs",

  initialState,

  reducers: {
    setJobsStatusFilter: (
      state,
      action: PayloadAction<JobsStatusFilter>,
    ) => {
      state.statusFilter = action.payload;
    },

    setJobsLocationFilter: (state, action: PayloadAction<string>) => {
      state.locationFilter = action.payload;
    },

    setJobsApplicantsFilter: (
      state,
      action: PayloadAction<JobsApplicantsFilter>,
    ) => {
      state.applicantsFilter = action.payload;
    },

    setJobsSort: (state, action: PayloadAction<JobsSort>) => {
      state.sort = action.payload;
    },

    resetJobsFilters: () => initialState,
  },
});

export const {
  setJobsStatusFilter,
  setJobsLocationFilter,
  setJobsApplicantsFilter,
  setJobsSort,
  resetJobsFilters,
} = jobsSlice.actions;

export default jobsSlice.reducer;
