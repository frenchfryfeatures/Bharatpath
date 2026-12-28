import type { CareerDetails, CareerField, CareerProfile } from '../api/career';

/**
 * Everything step 1 asks for. Never add work status: step 2 asks for that, and
 * waiting for it here kept everyone without one on step 1 for good.
 */
export function basicDetailsDone(fullName: string, details: CareerDetails): boolean {
  return Boolean(fullName.trim() && details.phone && details.current_city);
}

/** Keep required contact corrections in conversational Step 2. */
export function conversationStartStep(target: number, missing: string[]): number {
  return target > 1 && missing.some((key) => key === 'phone' || key === 'current_city')
    ? 1
    : target;
}

export function conversationFieldsForSection(
  fields: CareerField[],
  sectionKey: string | undefined,
  stepIndex: number,
  visible: (field: CareerField) => boolean,
): CareerField[] {
  return fields.filter((field) =>
    (field.section === sectionKey ||
      (stepIndex === 1 && (field.key === 'phone' || field.key === 'current_city'))) &&
    visible(field),
  );
}

export const passwordRequirements = (password: string) => [
  { label: 'At least 8 characters', met: password.length >= 8 },
  { label: 'An uppercase letter', met: /[A-Z]/.test(password) },
  { label: 'A lowercase letter', met: /[a-z]/.test(password) },
  { label: 'A number', met: /[0-9]/.test(password) },
];

/**
 * Profile pages follow the resume already linked to the saved career profile.
 * A newer version is imported only for legacy profiles that have no link yet,
 * matching the web CareerOverview behavior.
 */
export function profileResumeVersion(
  profile: Pick<CareerProfile, 'resume_version_id'>,
  latest?: { resume_version_id: string },
): string | undefined {
  return profile.resume_version_id ?? latest?.resume_version_id;
}
