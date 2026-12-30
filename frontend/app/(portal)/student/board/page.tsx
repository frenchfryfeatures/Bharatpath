import { ApplicationBoard } from "@/features/student/board";

export default async function StudentBoardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { tab } = await searchParams;
  return <ApplicationBoard key={String(tab)} initialTab={tab} />;
}
