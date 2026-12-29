"use client";

import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  ArrowRightLeft,
  Building2,
  Check,
  ChevronDown,
  Funnel,
  House,
  IndianRupee,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";

import { CityCombobox } from "@/components/ui/city-combobox";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { POPULAR_CITIES } from "@/lib/popular-cities";
import { useGetStudentJobFeedCountQuery, useGetStudentJobSkillsQuery } from "@/store/student";

/** What the feed is filtered by. Cities and skills are comma-separated, as the API takes them. */
export interface JobFilterValues {
  verifiedOnly:boolean; qualifiedOnly: boolean;
  workMode: string | null;
  location: string;
  skill: string;
  minSalaryMinor: number | null;
}

interface Draft {
  verifiedOnly:boolean; qualifiedOnly: boolean;
  workMode: string | null;
  cities: string[];
  skills: string[];
  minSalaryMinor: number | null;
}

const MAX_CITIES = 5;
const MAX_SKILLS = 8;
const number = new Intl.NumberFormat("en-IN");

const WORK_MODES: { value: string; label: string; icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }> }[] = [
  { value: "ONSITE", label: "Onsite", icon: Building2 },
  {value:"FIELD",label:"Field job",icon:Building2},
  { value: "HYBRID", label: "Hybrid", icon: ArrowRightLeft },
  { value: "REMOTE", label: "Remote", icon: House },
];

// Monthly pay in paise, as the API compares it: ₹10,000 a month is ₹1.2 lakh a year.
const SALARIES = [
  { label: "₹1.2 LPA+", value: 1_000_000 },
  { label: "₹1.8 LPA+", value: 1_500_000 },
  { label: "₹2.4 LPA+", value: 2_000_000 },
  { label: "₹3 LPA+", value: 2_500_000 },
];

const toList = (value: string) => value.split(",").map((part) => part.trim()).filter(Boolean);
const has = (list: string[], item: string) => list.some((entry) => entry.toLowerCase() === item.toLowerCase());
const without = (list: string[], item: string) => list.filter((entry) => entry.toLowerCase() !== item.toLowerCase());

const toDraft = (values: JobFilterValues): Draft => ({
  verifiedOnly:values.verifiedOnly, qualifiedOnly: values.qualifiedOnly,
  workMode: values.workMode,
  cities: toList(values.location),
  skills: toList(values.skill),
  minSalaryMinor: values.minSalaryMinor,
});

const toValues = (draft: Draft): JobFilterValues => ({
  verifiedOnly:draft.verifiedOnly, qualifiedOnly: draft.qualifiedOnly,
  workMode: draft.workMode,
  location: draft.cities.join(", "),
  skill: draft.skills.join(", "),
  minSalaryMinor: draft.minSalaryMinor,
});

const EMPTY: Draft = { verifiedOnly:false, qualifiedOnly: false, workMode: null, cities: [], skills: [], minSalaryMinor: null };

function activeFilters(draft: Draft): number {
  return [
    draft.verifiedOnly, draft.qualifiedOnly,
    draft.workMode !== null,
    draft.cities.length > 0,
    draft.skills.length > 0,
    draft.minSalaryMinor !== null,
  ].filter(Boolean).length;
}

/**
 * The job filters, as a drawer. The header and the button both say how many jobs the
 * feed would list with the choices made so far (2026-12-15), asked of the server with
 * the page's own search text, so the number is what "Show jobs" delivers.
 */
export function JobFiltersDrawer({
  search,
  onClose,
  onApply,
  ...initial
}: JobFilterValues & {
  /** The search box's text, which the feed is also filtered by. */
  search: string;
  onClose: () => void;
  onApply: (filters: JobFilterValues) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [cityInput, setCityInput] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  // -- the number of jobs these choices would list ------------------------------
  const filters = useMemo(
    () => ({
      q: search.trim() || undefined,
      location: draft.cities.join(", ") || undefined,
      workMode: draft.workMode ?? undefined,
      skill: draft.skills.join(", ") || undefined,
      minSalaryMinor: draft.minSalaryMinor ?? undefined,
      verifiedOnly:draft.verifiedOnly, eligibleOnly: draft.qualifiedOnly || undefined,
    }),
    [search, draft],
  );
  const wanted = JSON.stringify(filters);
  const settled = useDebouncedValue(wanted, 300);
  const counting = useGetStudentJobFeedCountQuery(JSON.parse(settled) as typeof filters, {
    refetchOnMountOrArgChange: true,
  });
  const count = counting.data;
  const updating = counting.isFetching || settled !== wanted;
  const none = count === 0 && !updating;

  // -- cities ---------------------------------------------------------------------
  const toggleCity = (label: string) => {
    const city = label.trim();
    setCityInput("");
    if (city.length < 2) return;
    setDraft((current) => {
      if (has(current.cities, city)) return { ...current, cities: without(current.cities, city) };
      if (current.cities.length >= MAX_CITIES) return current;
      return { ...current, cities: [...current.cities, city] };
    });
  };

  // -- skills ---------------------------------------------------------------------
  const skillQuery = useDebouncedValue(skillInput.trim(), 250);
  const skillOptions = useGetStudentJobSkillsQuery({ q: skillQuery || undefined, limit: 24 });
  const toggleSkill = (label: string) => {
    const skill = label.trim();
    setSkillInput("");
    if (!skill) return;
    setDraft((current) => {
      if (has(current.skills, skill)) return { ...current, skills: without(current.skills, skill) };
      if (current.skills.length >= MAX_SKILLS) return current;
      return { ...current, skills: [...current.skills, skill] };
    });
  };

  const apply = () => {
    const typed = skillInput.trim();
    const skills = typed && !has(draft.skills, typed) && draft.skills.length < MAX_SKILLS ? [...draft.skills, typed] : draft.skills;
    onApply(toValues({ ...draft, skills }));
  };

  const active = activeFilters(draft);
  const summary = count === undefined
    ? counting.isError ? "Pick your filters, then show jobs" : "Counting jobs…"
    : none ? "No jobs match these filters" : `${number.format(count)} ${count === 1 ? "job matches" : "jobs match"}`;
  const buttonLabel = count === undefined || counting.isError
    ? "Show jobs"
    : none ? "No jobs match these filters" : `Show ${number.format(count)} ${count === 1 ? "job" : "jobs"}`;

  return (
    <div className="fixed inset-0 z-50 flex justify-end cursor-pointer bg-[#0A1931]/40 backdrop-blur-[1px]" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Job filters"
        className="flex h-full w-full max-w-[460px] cursor-auto flex-col bg-[#FFFCF7] font-sans text-[13px] leading-5 shadow-[-16px_0_48px_rgba(10,25,49,0.18)] outline-none lg:text-[14px]"
      >
        <header className="shrink-0 border-b border-[#E7E0D4] px-5 py-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F1EAF7] text-[#5F4DB2]"><Funnel size={18} aria-hidden="true" /></span>
              <div className="min-w-0">
                <h2 className="text-[18px] font-semibold leading-6 text-[#0A1931]">Filters</h2>
                <p role="status" aria-live="polite" className={`flex items-center gap-1.5 text-[12px] font-medium lg:text-[13px] ${none ? "text-[#9A4B12]" : "text-[#5F6B80]"}`}>
                  {updating && count !== undefined ? <Loader2 size={12} className="animate-spin text-[#5F4DB2]" aria-hidden="true" /> : null}
                  <span className={updating && count !== undefined ? "opacity-60" : ""}>{summary}</span>
                  {active > 0 ? <span className="text-[#8891A0]">· {active} {active === 1 ? "filter" : "filters"} on</span> : null}
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="Close filters" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full border border-[#E7E0D4] bg-white text-[#0A1931] transition hover:bg-[#F7F4EC]"><X size={16} /></button>
          </div>
        </header>

        <div className="bp-scrollbar flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <Group icon={<ShieldCheck size={15} />} label="Show me">
            <button
              type="button"
              role="switch"
              aria-checked={draft.verifiedOnly}
              onClick={() => update("verifiedOnly", !draft.verifiedOnly)}
              className={`flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border p-3.5 text-left transition ${draft.verifiedOnly ? "border-[#C9BEEB] bg-[#F5F1FC]" : "border-[#E7E0D4] bg-white hover:border-[#C9BEEB]"}`}
            >
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${draft.verifiedOnly ? "bg-[#5F4DB2] text-white" : "bg-[#F1EAF7] text-[#5F4DB2]"}`}><ShieldCheck size={19} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-[#0A1931]">BharatPath verified jobs</span>
                <span className="block text-[12px] leading-5 text-[#5F6B80] lg:text-[13px]">Jobs from employers on BharatPath that you can apply to right here.</span>
              </span>
              <span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${draft.verifiedOnly ? "bg-[#5F4DB2]" : "bg-[#D5D0C4]"}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${draft.verifiedOnly ? "left-[22px]" : "left-0.5"}`} />
              </span>
            </button>
            <label className="mt-2 flex items-center gap-3 p-3 text-sm font-medium"><input type="checkbox" checked={draft.qualifiedOnly} onChange={()=>update("qualifiedOnly",!draft.qualifiedOnly)}/>Only jobs I qualify for on BharatPath</label>
          </Group>

          <Group icon={<MapPin size={15} />} label="Location" hint={draft.cities.length ? `${draft.cities.length} of ${MAX_CITIES}` : "Any city in India"}>
            <CityCombobox
              value={cityInput}
              onChange={setCityInput}
              onSelectCity={(city) => toggleCity(city.label)}
              onEnter={() => toggleCity(cityInput)}
              popular={POPULAR_CITIES}
              chosen={draft.cities}
              ariaLabel="Add a city"
              placeholder={draft.cities.length ? "Add another city" : "Search any city in India"}
              leading={<MapPin size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5F6B80]" />}
              trailing={<ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#5F6B80]" />}
              inputClassName="h-12 w-full rounded-xl border border-[#E7E0D4] bg-white pl-10 pr-10 text-[14px] text-[#0A1931] outline-none transition placeholder:text-[#8891A0] focus:border-[#5F4DB2] focus:ring-2 focus:ring-[#5F4DB2]/15"
            />
            <Chips label="Selected cities" items={draft.cities} onRemove={toggleCity} />
            {draft.cities.length >= MAX_CITIES ? <p className="text-[12px] text-[#5F6B80]">You can pick up to {MAX_CITIES} cities. Remove one to add another.</p> : null}
          </Group>

          <Group icon={<Building2 size={15} />} label="Work mode">
            <div role="group" aria-label="Work mode" className="grid grid-cols-3 gap-2">
              {WORK_MODES.map(({ value, label, icon: Icon }) => {
                const on = draft.workMode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => update("workMode", on ? null : value)}
                    className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[13px] font-semibold transition ${on ? "border-[#5F4DB2] bg-[#F5F1FC] text-[#4A3E8F] ring-1 ring-[#5F4DB2]/20" : "border-[#E7E0D4] bg-white text-[#3A4761] hover:border-[#C9BEEB]"}`}
                  >
                    <Icon size={18} aria-hidden={true} />
                    {label}
                  </button>
                );
              })}
            </div>
          </Group>

          <Group icon={<IndianRupee size={15} />} label="Minimum salary" hint="Per year">
            <div role="group" aria-label="Minimum salary" className="flex flex-wrap gap-2">
              <Pill active={draft.minSalaryMinor === null} onClick={() => update("minSalaryMinor", null)}>Any</Pill>
              {SALARIES.map((salary) => (
                <Pill key={salary.value} active={draft.minSalaryMinor === salary.value} onClick={() => update("minSalaryMinor", draft.minSalaryMinor === salary.value ? null : salary.value)}>
                  {salary.label}
                </Pill>
              ))}
            </div>
          </Group>

          <Group icon={<Wrench size={15} />} label="Skills" hint={draft.skills.length ? `${draft.skills.length} of ${MAX_SKILLS}` : "Any skill"}>
            <label className="relative block">
              <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5F6B80]" />
              <input
                value={skillInput}
                maxLength={60}
                onChange={(event) => setSkillInput(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); toggleSkill(skillInput); } }}
                aria-label="Search or add a skill"
                placeholder="Search or add a skill, e.g. React, Nursing"
                className="h-12 w-full rounded-xl border border-[#E7E0D4] bg-white pl-10 pr-3.5 text-[14px] text-[#0A1931] outline-none transition placeholder:text-[#8891A0] focus:border-[#5F4DB2] focus:ring-2 focus:ring-[#5F4DB2]/15"
              />
            </label>
            <Chips label="Selected skills" items={draft.skills} onRemove={toggleSkill} />
            {skillOptions.isError ? (
              <p className="text-[12px] text-[#5F6B80]">Could not load skills. You can still type one and press Enter.</p>
            ) : (
              <div className="flex flex-wrap gap-2" aria-label="Skills that jobs ask for">
                {skillOptions.isLoading ? <span className="inline-flex items-center gap-2 text-[12px] text-[#5F6B80]"><Loader2 size={13} className="animate-spin" aria-hidden="true" /> Finding skills…</span> : null}
                {(skillOptions.data ?? []).filter((option) => !has(draft.skills, option)).slice(0, 12).map((option) => (
                  <Pill key={option} active={false} onClick={() => toggleSkill(option)}>{option}</Pill>
                ))}
                {!skillOptions.isLoading && skillQuery && !(skillOptions.data ?? []).length ? <span className="text-[12px] text-[#5F6B80]">No live job asks for that yet. Press Enter to add it anyway.</span> : null}
              </div>
            )}
          </Group>
        </div>

        <footer className="shrink-0 border-t border-[#E7E0D4] bg-white px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => { setDraft(EMPTY); setCityInput(""); setSkillInput(""); }}
              disabled={active === 0 && !cityInput && !skillInput}
              className="cursor-pointer rounded-full px-3 py-3 text-[13px] font-semibold text-[#5F6B80] transition hover:text-[#0A1931] disabled:cursor-not-allowed disabled:opacity-40 lg:text-[14px]"
            >
              Clear all
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={none}
              aria-busy={updating}
              className="flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#5F4DB2] px-5 py-3.5 text-[13px] font-bold text-white shadow-[0_8px_20px_rgba(95,77,178,0.22)] transition hover:bg-[#4A3E8F] disabled:cursor-not-allowed disabled:bg-[#B9B2D6] disabled:shadow-none lg:text-[14px]"
            >
              {updating && count !== undefined ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              <span className="truncate">{buttonLabel}</span>
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}

function Group({ icon, label, hint, children }: { icon: ReactNode; label: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[#A77B0D]">
          {icon}
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5F6B80] lg:text-[12px]">{label}</h3>
        </div>
        {hint ? <span className="text-[11px] font-medium text-[#8891A0] lg:text-[12px]">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold transition lg:text-[13px] ${active ? "border-[#5F4DB2] bg-[#F5F1FC] text-[#4A3E8F]" : "border-[#E7E0D4] bg-white text-[#3A4761] hover:border-[#C9BEEB] hover:bg-[#FBF9FE]"}`}
    >
      {active ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : null}
      <span className="truncate">{children}</span>
    </button>
  );
}

function Chips({ label, items, onRemove }: { label: string; items: string[]; onRemove: (item: string) => void }) {
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {items.map((item) => (
        <li key={item} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#F1EAF7] py-1.5 pl-3 pr-1.5 text-[13px] font-semibold text-[#4A3E8F]">
          <span className="truncate">{item}</span>
          <button type="button" onClick={() => onRemove(item)} aria-label={`Remove ${item}`} className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-full transition hover:bg-[#E2D6F2]"><X size={12} strokeWidth={3} /></button>
        </li>
      ))}
    </ul>
  );
}
