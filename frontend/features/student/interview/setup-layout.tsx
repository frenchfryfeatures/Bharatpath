import type { ReactNode } from "react";
import { ArrowLeft, Check, Mic, Video } from "lucide-react";

type Props = {
  video: boolean;
  /** What is left before this interview, in order, and where the student is. */
  steps?: string[];
  current?: number;
  onBack: () => void;
  children: ReactNode;
};

export function SetupLayout({ video, steps, current = 0, onBack, children }: Props) {
  const ModeIcon = video ? Video : Mic;
  return (
    <section id="interview-setup" aria-labelledby="setup-title"
      className="mx-auto max-lg:mb-24 [@media(max-height:650px)]:mb-24 w-full max-w-[1000px] scroll-mt-24 overflow-clip rounded-2xl border border-[#E7E0D4] bg-white text-[#0A1931] shadow-[0_8px_30px_rgba(10,25,49,0.05)]">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#E7E0D4] bg-gradient-to-r from-[#FFFCF7] to-[#F8F6FF] px-4 py-2 sm:px-7 sm:py-3">
        <div className="flex items-center gap-3">
          <button type="button" aria-label="Go back" onClick={onBack}
            className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md text-sm font-medium text-[#3A4761] hover:text-[#5F4DB2] focus-visible:outline-[#5F4DB2]">
            <ArrowLeft size={17} aria-hidden /> Back
          </button>
          <span className="flex items-center gap-2 border-l border-[#DDD6C7] pl-3 text-sm font-semibold text-[#4A3E8F]">
            <ModeIcon size={17} aria-hidden /> {video ? "Video" : "Audio"} interview
          </span>
        </div>
        {steps && (
          <ol aria-label="Video setup" className="flex w-full items-center justify-between text-xs font-medium sm:w-auto sm:gap-3">
            {steps.map((title, index) => (
              <li key={title} aria-current={index === current ? "step" : undefined}
                className={`flex items-center gap-1.5 ${index <= current ? "font-semibold text-[#4A3E8F]" : "text-[#5F6B80]"}`}>
                {index > 0 && <span className="mr-1 hidden h-px w-5 bg-[#DCD5EB] sm:block" />}
                <span className={`grid size-6 place-items-center rounded-full ${index <= current ? "bg-[#5F4DB2] text-white" : "border border-[#DCD5EB] bg-white"}`}>
                  {index < current ? <Check size={14} aria-label="Completed" /> : index + 1}
                </span>
                {title}
              </li>
            ))}
          </ol>
        )}
      </header>
      <div className="grid items-start gap-3 p-4 sm:gap-6 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,34%)] lg:gap-8 lg:p-7">
        {children}
      </div>
    </section>
  );
}

export function SetupActions({ children, sticky = false }: { children: ReactNode; sticky?: boolean }) {
  return (
    <div className={`rounded-2xl border border-[#E3DCF3] bg-[#F8F6FF] p-4 sm:p-5 [&_button]:scroll-mb-28 [&_input]:scroll-mb-28 ${sticky ? "lg:sticky lg:top-5" : ""}`}>
      {children}
    </div>
  );
}
