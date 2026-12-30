/**
 * What stops a resume from being saved, in the app's words (`model.ts`): only
 * what is missing from its name, or was started and left without saying what it
 * is. What cannot be true of a job or a study is marked in its own boxes
 * (`use-entries.ts`).
 */
import type { StructuredResume } from "@/components/resume/structured-resume";
import { moreIssues, moreRowErrors } from "@/features/student/career/more-sections";
import { withoutEmpty } from "@/lib/career/quickResume";
import { indianMobileError } from "@/lib/phone/indian-mobile";

export type ReviewPath = Array<string | number>;
export interface ReviewIssue { path: ReviewPath; message: string }

/** The server's limits. */
const SKILLS = 150;
const SKILL_LENGTH = 300;

/** Each with the box it belongs to. One about the whole resume has no box. */
export function validateReviewedResume(resume: StructuredResume): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  const { email, phone, others } = resume.contacts;
  if (!resume.full_name.trim()) issues.push({ path: ["full_name"], message: "Enter your full name." });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) issues.push({ path: ["contacts", "email"], message: "Enter a valid email address." });
  const wrongPhone = indianMobileError(phone);
  if (wrongPhone) issues.push({ path: ["contacts", "phone"], message: wrongPhone });
  others.forEach((link, index) => Object.entries(moreRowErrors("contact_links", { ...link }))
    .forEach(([key, message]) => issues.push({ path: ["contacts", "others", index, key], message })));

  if (resume.skills.some((skill) => skill.length > SKILL_LENGTH)) issues.push({ path: ["skills"], message: `Keep each skill under ${SKILL_LENGTH} characters.` });
  else if (resume.skills.length > SKILLS) issues.push({ path: ["skills"], message: `You can add up to ${SKILLS} skills.` });
  issues.push(...moreIssues(resume));

  const kept = withoutEmpty(resume);
  if (!kept.experience.length && !kept.education.length && !kept.projects.length && !kept.skills.length)
    issues.push({ path: [], message: "Add a job, an internship, a project, a course or a skill first." });
  return issues;
}

/** At most three of them. */
export function issuesInWords(issues: ReviewIssue[]): string {
  const visible = issues.slice(0, 3).map((issue) => issue.message);
  if (issues.length > visible.length) visible.push(`And ${issues.length - visible.length} more to fix.`);
  return visible.join(" ");
}
