/** Which language the interviewer speaks, for an audio or a video interview (2026-12-25). */
import { Dropdown } from "@/components/ui/dropdown";
import { LANGUAGE_HEADING, LANGUAGE_NOTE, LANGUAGES, type InterviewLanguage } from "./languages";

const OPTIONS = LANGUAGES.map(({ code, name }) => ({ value: code, label: name }));

export function LanguagePicker({ value, busy, className = "", onChange }: {
  value: InterviewLanguage;
  busy: boolean;
  className?: string;
  onChange: (language: InterviewLanguage) => void;
}) {
  const chosen = LANGUAGES.find(({ code }) => code === value)?.name;
  return (
    <div className={className}>
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold text-[#0A1931]">{LANGUAGE_HEADING}</span>
        <Dropdown value={value} options={OPTIONS} onChange={onChange} disabled={busy}
          ariaLabel={`${LANGUAGE_HEADING}, ${chosen}`} width="w-[124px]" size="filter" />
      </div>
      <p className="mt-1.5 text-[13px] leading-5 text-[#5F6B80]">{LANGUAGE_NOTE}</p>
    </div>
  );
}
