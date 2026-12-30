/** A resume on its way to be read: a file they chose, words they pasted, or an older typed one. */
import type { ResumeBuilderContent } from '@/services/api/resumeBuilder';

export interface UploadedFileMeta {
  fileName: string;
  fileSize: string;
  fileSizeBytes?: number;
  fileUri?: string;
  mimeType?: string;
}

export interface ManualResumeData {
  structured_resume?: ResumeBuilderContent;
  full_name: string;
  headline?: string;
  experience: {
    employer: string;
    title: string;
    start_year: number;
    end_year?: number | null;
    summary?: string | null;
  }[];
  education: {
    institution: string;
    qualification: string;
    completed_year?: number | null;
  }[];
  skills: string[];
}

export interface ResumeIntakePayload {
  source: 'upload' | 'paste' | 'form';
  fileMeta?: UploadedFileMeta;
  pastedText?: string;
  manualData?: ManualResumeData;
}
