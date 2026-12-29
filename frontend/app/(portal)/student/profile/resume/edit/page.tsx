import { ResumeBuilderEditor } from "@/features/student/profile/resume-builder-editor";

export default async function StudentResumeBuilderEditPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; from?: string }>;
}) {
  const { section, from } = await searchParams;
  return <ResumeBuilderEditor section={section} returnTo={from === "resume-details" ? "resume-details" : "profile"} />;
}
