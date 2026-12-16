import { ResumeBuilderEditor } from "@/features/student/profile/resume-builder-editor";
import { BUILDER_TEMPLATE_KEYS } from "@/store/student/resume-builder-keys";

export default async function StudentResumeBuilderEditPage({
  searchParams,
}: {
  searchParams: Promise<{ template?: string; section?: string; from?: string; version?: string }>;
}) {
  const { template, section, from, version } = await searchParams;
  const templateKey = BUILDER_TEMPLATE_KEYS.find((key) => key === template);
  return <ResumeBuilderEditor resumeVersionId={version} templateKey={templateKey} section={section} returnTo={from === "resume-details" ? "resume-details" : "profile"} />;
}
