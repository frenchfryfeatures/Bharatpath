export function ResumeNameNotice({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="my-3 border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-950">
      {message}
    </p>
  );
}
