/**
 * BharatPath - Resume Builder API Service
 * Integrates with Backend /api/v1/candidate/resume-builder/*
 * (Documented in docs/backend-guide/18-resume-builder-apis.md).
 *
 * Endpoints:
 * - GET /candidate/resume-builder/templates
 * - GET /candidate/resume-builder/draft
 * - PUT /candidate/resume-builder/draft
 * - POST /candidate/resume-builder/draft/from-resume
 * - POST /candidate/resume-builder/draft/reset
 * - POST /candidate/resume-builder/points
 * - POST /candidate/resume-builder/polish
 * - POST /candidate/resume-builder/preview
 * - POST /candidate/resume-builder/download
 * - POST /candidate/resume-builder/push
 */
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { attachmentName, resumeDownloadName, saveFileToDevice, type SaveOutcome } from '@/services/files/saveToDevice';
import { apiRequest } from './client';
export type {
  StructuredResumeContacts,
  StructuredResumeExperience,
  StructuredResumeEducation,
} from './resume';
import type {
  StructuredResumeContacts,
  StructuredResumeExperience,
  StructuredResumeEducation,
} from './resume';

export type ResumeTemplateKey =
  | 'classic' | 'modern' | 'minimal' | 'sidebar' | 'executive' | 'corporate' | 'professional'
  | 'elegant' | 'structured' | 'timeline' | 'prestige' | 'spotlight' | 'contemporary';

/** A family from `templates.fonts`; the server refuses any other. */
export type ResumeFontFamily = string;
export type ResumeAccentKey =
  | 'navy' | 'royal_blue' | 'teal' | 'forest' | 'maroon' | 'indigo' | 'charcoal' | 'black';

export interface ResumeTemplateInfo {
  key: ResumeTemplateKey;
  name: string;
  description: string;
  columns: number;
  /** The layout has a place for the profile photo. */
  supports_photo?: boolean;
  /** The template's own font and colour, used when the candidate picks none. */
  font?: ResumeFontFamily;
  accent?: ResumeAccentKey;
}

export interface ResumeFontInfo {
  family: ResumeFontFamily;
  category: 'sans-serif' | 'serif';
}

export interface ResumeAccentInfo {
  key: ResumeAccentKey;
  name: string;
  hex: string;
}

export interface ResumeTemplatesResponse {
  templates: ResumeTemplateInfo[];
  default: ResumeTemplateKey;
  version: string;
  fonts?: ResumeFontInfo[];
  accents?: ResumeAccentInfo[];
}

/** The resume's look. `null` = the template's own; the photo is off unless switched on. */
export interface ResumeStyle {
  font: ResumeFontFamily | null;
  accent: ResumeAccentKey | null;
  show_photo: boolean;
  hidden_sections?: string[];
  section_order?: string[];
  two_columns?: boolean;
  sidebar_sections?: string[];
  hidden_projects?: string[];
}

export const DEFAULT_RESUME_STYLE: ResumeStyle = { font: null, accent: null, show_photo: false };

export interface StructuredResumeProject {
  start_date?: string | null;
  end_date?: string | null;
  name: string;
  role?: string | null;
  description?: string | null;
  technologies?: string[] | null;
  url?: string | null;
}

export interface StructuredResumeCertification {
  expiry_date?: string | null;
  credential_id?: string | null;
  url?: string | null;
  name: string;
  issuer?: string | null;
  issue_date?: string | null;
}

export interface StructuredResumeLanguage {
  name: string;
  proficiency?: string | null;
}

export interface StructuredResumeOtherSection {
  heading: string;
  items: string[];
}

export interface ResumeBuilderContent {
  full_name?: string | null;
  headline?: string | null;
  location?: string | null;
  summary?: string | null;
  contacts?: StructuredResumeContacts | null;
  experience?: StructuredResumeExperience[] | null;
  education?: StructuredResumeEducation[] | null;
  skills?: string[] | null;
  projects?: StructuredResumeProject[] | null;
  certifications?: StructuredResumeCertification[] | null;
  languages?: StructuredResumeLanguage[] | null;
  achievements?: string[] | null;
  interests?: string[] | null;
  other_sections?: StructuredResumeOtherSection[] | null;
}

/** One way to improve how it is written. Theirs only, and never about the score. */
export interface ResumePoint {
  section: 'summary' | 'experience' | 'projects' | 'education' | 'skills' | 'certifications' | 'achievements';
  /** The position in that list, or null for all of it. */
  entry: number | null;
  advice: string;
}

/** What they typed about one job or project, and the lines the AI made from it. */
export interface ResumeOwnWords {
  section: 'experience' | 'projects';
  own: string;
  polished: string[];
}

export interface ResumeDraftResponse {
  /** The quick screen they are on, 1 to 5. Null when they are not in them. */
  quick_step?: number | null;
  own_words?: ResumeOwnWords[];
  points?: ResumePoint[];
  /** False once they edited what the points are about. */
  points_current?: boolean;
  template_key: ResumeTemplateKey;
  content: ResumeBuilderContent;
  saved: boolean;
  out_of_date?: boolean;
  updated_at?: string | null;
  profile_revision?: string | null;
  first_downloaded_at?: string | null;
  last_downloaded_at?: string | null;
  download_count: number;
  pushed_version_id?: string | null;
  pushed_at?: string | null;
  pushed_is_current: boolean;
  draft_conflicts?: string[];
  style?: ResumeStyle;
  /** The candidate has a profile photo the resume could print. */
  photo_available?: boolean;
}

export interface ResumePreviewResponse {
  pages: string[];
  mime: 'image/png';
  page_count: number;
}

export interface ResumePushResponse {
  resume_version_id: string;
  resume_file_id: string | null;
  created: boolean;
  confirmed: boolean;
}

/**
 * List available templates for the resume builder.
 */
export async function getResumeTemplates(): Promise<ResumeTemplatesResponse> {
  return apiRequest<ResumeTemplatesResponse>('/candidate/resume-builder/templates');
}

/**
 * Fetch the current resume builder draft.
 * If saved === false, the returned content still needs to be saved.
 */
export async function getResumeDraft(): Promise<ResumeDraftResponse> {
  return apiRequest<ResumeDraftResponse>('/candidate/resume-builder/draft');
}

/**
 * Save draft (autosave / manual save).
 */
export async function saveResumeDraft(
  templateKey: ResumeTemplateKey,
  content: ResumeBuilderContent,
  style?: ResumeStyle,
  expected_updated_at?: string | null,
  expected_profile_revision?: string | null,
  quick_step?: number | null,
): Promise<ResumeDraftResponse> {
  return apiRequest<ResumeDraftResponse>('/candidate/resume-builder/draft', {
    method: 'PUT',
    body: {
      template_key: templateKey,
      content,
      expected_updated_at,
      expected_profile_revision,
      // Omitted keeps the saved look.
      ...(style ? { style } : {}),
      // Omitted keeps the saved one.
      ...(quick_step === undefined ? {} : { quick_step }),
    },
  });
}

/**
 * Resume lines from what they typed, for the client to put in where their
 * words are unchanged. `UNAVAILABLE`: their own words stay.
 */
export async function polishResumeDraft(): Promise<{ status: 'READY' | 'UNAVAILABLE'; entries: ResumeOwnWords[]; skills: string[] }> {
  return apiRequest('/candidate/resume-builder/polish', { method: 'POST' });
}

/** Three points on the saved draft. `UNAVAILABLE`: show none. */
export async function requestResumePoints(): Promise<{ status: 'READY' | 'UNAVAILABLE'; points: ResumePoint[] }> {
  return apiRequest('/candidate/resume-builder/points', { method: 'POST' });
}

/**
 * Fill the draft from one named resume, for "Check your details". 409
 * `draft_has_answers` when it holds something they typed: ask which to use,
 * then send `replace`. `readable: false`: the file has no sections we can show.
 */
export async function fillDraftFromResume(resumeVersionId: string, replace = false): Promise<{ readable: boolean; draft: ResumeDraftResponse | null }> {
  return apiRequest('/candidate/resume-builder/draft/from-resume', {
    method: 'POST',
    body: { resume_version_id: resumeVersionId, ...(replace ? { replace } : {}) },
  });
}

/**
 * Reset draft back to onboarding & CV answers, retaining current template.
 */
export async function resetResumeDraft(): Promise<ResumeDraftResponse> {
  return apiRequest<ResumeDraftResponse>('/candidate/resume-builder/draft/reset', {
    method: 'POST',
  });
}

/**
 * Render draft preview without saving.
 * Rate-limited to 60/min; debounce client calls (~500ms).
 */
export async function previewResumeDraft(
  templateKey: ResumeTemplateKey,
  content: ResumeBuilderContent,
  style?: ResumeStyle,
): Promise<ResumePreviewResponse> {
  return apiRequest<ResumePreviewResponse>('/candidate/resume-builder/preview', {
    method: 'POST',
    body: {
      template_key: templateKey,
      content,
      format: 'png',
      ...(style ? { style } : {}),
    },
  });
}

/**
 * Use the saved draft as candidate resume (creates an unconfirmed BUILDER version).
 */
export async function pushResumeDraft(resolution?: 'draft'|'profile', revision?: string|null): Promise<ResumePushResponse> {
  const params = new URLSearchParams();
  if (resolution) params.set('resolution',resolution);
  if (revision) params.set('expected_updated_at',revision);
  return apiRequest<ResumePushResponse>('/candidate/resume-builder/push?'+params.toString(), {
    method: 'POST',
  });
}

/**
 * Download the saved resume draft as a PDF file and open the system share sheet.
 * Saves the draft first if content is provided.
 */
export async function downloadAndShareResumePdf(
  candidateName?: string | null,
): Promise<{ uri: string; outcome: SaveOutcome }> {
  let contentDisposition: string | null = null;
  const arrayBuffer = await apiRequest<ArrayBuffer>('/candidate/resume-builder/download', {
    method: 'POST',
    responseType: 'arrayBuffer',
    headers: {
      Accept: 'application/pdf',
    },
    onResponseHeaders: (headers) => {
      contentDisposition = headers.get('Content-Disposition');
    },
  });

  // First_Last_BharatPath.pdf: the server's name, else the same rule here.
  const filename =
    attachmentName(contentDisposition) ||
    `${resumeDownloadName(candidateName)}.pdf`;

  if (Platform.OS === 'web') {
    const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(blobUrl);
    return { uri: blobUrl, outcome: { kind: 'saved', where: 'Downloads' } };
  }
  const uint8 = new Uint8Array(arrayBuffer);
  let binary = '';
  const len = uint8.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(uint8[i]);
  }
  const base64 =
    typeof btoa !== 'undefined'
      ? btoa(binary)
      : Buffer.from(binary, 'binary').toString('base64');

  const fileUri = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  // Download saves; it no longer opens the share sheet on Android.
  const outcome = await saveFileToDevice(fileUri, filename, 'application/pdf');

  return { uri: fileUri, outcome };
}

/** Keep the edited draft when a newer CV is available. */
export async function keepResumeDraft(): Promise<ResumeDraftResponse> {
  return apiRequest<ResumeDraftResponse>('/candidate/resume-builder/draft/keep', {method:'POST'});
}

/** Names for the skills boxes: the employer catalogue, then known spellings. */
export async function suggestResumeSkills(query: string): Promise<string[]> {
  const response = await apiRequest<{ items: string[] }>(`/candidate/resume-builder/skills?q=${encodeURIComponent(query)}`);
  return response.items;
}
