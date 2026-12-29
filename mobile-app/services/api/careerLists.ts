/**
 * Every job, internship, project and qualification of the student: one read,
 * one save (2026-12-29, `docs/backend-guide/05` §10b).
 */
import { ApiError, apiRequest } from './client';
import type { CareerProfile } from './career';
import type { ResumeBuilderContent } from './resumeBuilder';
import type { CareerRecords } from '@/utils/careerRecords';

export interface CareerListsBody {
  experience: NonNullable<ResumeBuilderContent['experience']>;
  projects: NonNullable<ResumeBuilderContent['projects']>;
  education: NonNullable<ResumeBuilderContent['education']>;
  records: CareerRecords;
  team_size_managed: number | null;
  /** Each absent from a server that does not take it here yet. */
  certifications?: NonNullable<ResumeBuilderContent['certifications']>;
  languages?: NonNullable<ResumeBuilderContent['languages']>;
  achievements?: string[];
  interests?: string[];
  other_sections?: NonNullable<ResumeBuilderContent['other_sections']>;
}
export interface CareerLists extends CareerListsBody {
  /** The level of each qualification, in words. */
  study_levels: string[];
  revision: string;
  /** What a changed list does: nothing is published yet, ours is made again, or they are asked about their own file or text. */
  resume: 'NONE' | 'BUILT' | 'FILE' | 'TEXT';
}
export type ResumeChoice = 'NEW' | 'KEEP';

/** Null on a server from before this route. */
export const getCareerLists = async (): Promise<CareerLists | null> => {
  try {
    const lists = await apiRequest<CareerLists>('/candidate/profile/career');
    return Array.isArray(lists?.experience) ? lists : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
};
export const saveCareerLists = (body: CareerListsBody & { expected_revision: string; no_job_yet?: boolean; resume_choice?: ResumeChoice }) =>
  apiRequest<CareerLists & { profile: CareerProfile }>('/candidate/profile/career', { method: 'PUT', body });
