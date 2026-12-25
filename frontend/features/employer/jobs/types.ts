import type { JobDetails } from "@/features/jobs/job-details";

export type JobStatus = "live" | "draft" | "paused" | "closed";

export interface EmployerJob {
  id: string;
  title: string;
  status: JobStatus;
  location: string;
  compensation?: JobDetails["compensation"];
  payMissing?: boolean;
  salaryMin: number;
  salaryMax: number;
  minScore: number | null;
  applicantsCount: number;
  /** Still in the pipeline: not hired, rejected, withdrawn or expired. */
  applicantsInPipelineCount: number;
  skills: string[];
  /** This job has AI Interviews. */
  aiInterview: boolean;
}

export type ApiJobStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "PAUSED"
  | "CLOSED";

export type JobWorkMode =
  | "FIELD"
  | "ONSITE"
  | "HYBRID"
  | "REMOTE";

export type ApiApplicationStage =
  | "SUBMITTED"
  | "VIEWED"
  | "SHORTLISTED"
  | "INTERVIEW"
  | "DECISION"
  | "HIRED"
  | "REJECTED"
  | "WITHDRAWN"
  | "EXPIRED";

export interface EmployerJobApiResponse {
  /** AUDIO or VIDEO once a package is bought and interviews are on sale. */
  ai_interview?: "AUDIO" | "VIDEO" | null;
  incomplete?:boolean;
  missing_pay?:string[];
  history?:{at:string;fields:string[]}[];
  insights?:Record<string,number|null>;
  /** On one opened job only: where its applications stand now. */
  application_counts?: ApplicationStageCounts;
  id: string;
  title: string;
  description: string;
  skills: string[];
  location: string | null;
  work_mode: JobWorkMode | null;
  experience_min_months: number | null;
  salary_min_minor: number;
  salary_max_minor: number;
  min_score: number | null;
  /** Absent from an API that predates `jobs.details`. */
  details?: Partial<JobDetails>;
  status: ApiJobStatus;
  published_at: string | null;
  closed_at: string | null;
  created_at: string;
}

export interface ApplicationStageCounts {
  total: number;
  by_stage: Record<ApiApplicationStage, number>;
}

export interface EmployerJobListItemApiResponse
  extends EmployerJobApiResponse {
  application_counts: ApplicationStageCounts;
}

export interface EmployerJobPageApiResponse {
  items: EmployerJobListItemApiResponse[];
  next_cursor: string | null;
  total: number | null;
}
