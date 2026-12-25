"use client";

import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  ChevronRight,
  Cloud,
  CodeXml,
  Headset,
  History,
  Lightbulb,
  ListFilter,
  LoaderCircle,
  PanelsTopLeft,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { usePageHeader } from "@/components/layout/header-context";
import { CursorPagination, Modal } from "@/components/ui";
import { AppSelect } from "@/components/ui/app-select";
import { EmployerErrorState } from "@/features/employer/components/employer-error-state";
import { givesWay } from "@/lib/api/error-message";
import {
  useCandidateSearchHistoryQuery,
  useCandidateSearchResultsQuery,
  useCreateCandidateSearchMutation,
  useUpdateCandidateSearchMutation,
} from "@/store/employer/candidates/candidates.api";
import { CandidateList } from "./candidate-list";
import { CandidateSearchArt } from "./candidate-search-art";
import { searchLabels, type SearchRecord, type SearchSort } from "./search-filters";
import styles from "./ai-search.module.css";

const sortOptions = [
  { value: "match", label: "Match band, then experience" },
  { value: "experience_desc", label: "Most experience first" },
  { value: "experience_asc", label: "Least experience first" },
] satisfies { value: SearchSort; label: string }[];

const examples = [
  [
    { icon: CodeXml, text: "Python developers in Gurgaon with 3+ years of experience" },
    { icon: PanelsTopLeft, text: "React developers expecting less than 12 LPA" },
    { icon: Cloud, text: "Candidates with AWS experience at product-based companies" },
  ],
  [
    { icon: ChartNoAxesCombined, text: "Data analysts with SQL and Excel skills in Pune" },
    { icon: Headset, text: "Customer support executives in Mumbai with 1–3 years of experience" },
    { icon: BriefcaseBusiness, text: "Top 10 sales managers in Delhi, most experienced first" },
  ],
];
const accents = [
  "bg-[#eaf1ff] text-[#3263d6]",
  "bg-[#f1ecff] text-[#754cc9]",
  "bg-[#def6f1] text-[#108474]",
];
const action =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[13px] whitespace-nowrap max-[360px]:px-2 max-[360px]:text-xs sm:gap-2 sm:px-3 font-semibold transition-colors hover:bg-[#edf3ff] hover:text-[#285ac1] disabled:cursor-default disabled:opacity-60";
const iconButton =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-[#eef3fb] hover:text-[#315cc6] disabled:opacity-50";

function Suggestions({ disabled, onPick }: { disabled: boolean; onPick: (text: string) => void }) {
  const [group, setGroup] = useState(0);
  return (
    <section className={styles.suggestions} aria-label="Suggested searches">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#283854]">Suggested searches</h2>
        <button
          type="button"
          className="flex min-h-9 cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#48618a] hover:text-[#245ac6]"
          onClick={() => setGroup((group + 1) % examples.length)}
        >
          <RefreshCw size={13} /> More examples
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3 sm:gap-3" aria-live="polite">
        {examples[group].map(({ icon: Icon, text }, index) => (
          <button
            key={text}
            type="button"
            disabled={disabled}
            onClick={() => onPick(text)}
            className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-[#dfe6f1] bg-white p-3.5 text-left text-[13px] font-medium leading-[1.55] text-[#2a3952] shadow-[0_2px_4px_#182f5b05] transition hover:border-[#a1b9f2] hover:shadow-[0_5px_18px_#37559a12] disabled:cursor-default sm:grid sm:grid-cols-[1fr_auto] sm:content-start sm:p-[18px] sm:text-sm"
          >
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-[11px] ${accents[index]}`}
            >
              <Icon size={19} strokeWidth={1.9} />
            </span>
            <span className="flex-1 sm:col-span-2 sm:row-start-2">{text}</span>
            <ArrowUpRight
              size={17}
              className="shrink-0 text-[#8797b1] group-hover:text-[#285ac1] sm:col-start-2 sm:row-start-1"
            />
          </button>
        ))}
      </div>
    </section>
  );
}

export function AiSearchPage() {
  usePageHeader("AI Candidate Search", "Search and refine in plain language");
  const [message, setMessage] = useState("");
  // Back restores the original prompt, even after refining or opening a saved search.
  const searchDraft = useRef("");
  const [active, setActive] = useState<SearchRecord | null>(null);
  const [sort, setSort] = useState<SearchSort>("match");
  const [pageSize, setPageSize] = useState(10);
  const [cursors, setCursors] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<SearchRecord | null>(null);
  const [tips, setTips] = useState(false);
  const [library, setLibrary] = useState<"recent" | "saved" | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const history = useCandidateSearchHistoryQuery();
  const [create, creating] = useCreateCandidateSearchMutation();
  const [update, updating] = useUpdateCandidateSearchMutation();
  const busy = creating.isLoading || updating.isLoading;
  const results = useCandidateSearchResultsQuery(
    {
      id: active?.id ?? "",
      sort,
      limit: pageSize,
      cursor: cursors.at(-1),
    },
    { skip: !active, refetchOnMountOrArgChange: true },
  );
  const page = results.currentData;
  // Not while the same list is asked for again, which every return to the tab does.
  const finding = results.isFetching && !page;
  const records = history.currentData ?? [];
  const visible = records.filter((row) => library !== "saved" || row.saved);
  const saved = records.find((row) => row.id === active?.id)?.saved ?? active?.saved;

  function select(record: SearchRecord | null, draft = "") {
    if (!active && record) searchDraft.current = message;
    setActive(record);
    setMessage(draft);
    setCursors([]);
    setSort(record?.filters.sort ?? "match");
    setLibrary(null);
    creating.reset();
    updating.reset();
    scroll.current?.scrollTo(0, 0);
    if (!record) requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    if (record && record.id === active?.id && !cursors.length && sort === record.filters.sort)
      void results.refetch();
  }

  async function submit() {
    if (busy) return;
    if (!message.trim()) {
      input.current?.focus();
      return;
    }
    updating.reset();
    const response = await create({
      message: message.trim(),
      previous_id: active?.id,
      sort: active ? sort : undefined,
    });
    if (response.data) select(response.data);
  }

  async function change(record: SearchRecord, value: boolean | null) {
    const response = await update({ id: record.id, saved: value });
    if (value === null) {
      setDeleting(null);
      if (!response.error && record.id === active?.id) select(null);
    }
  }

  function goToPage(next: string[]) {
    setCursors(next);
    scroll.current?.scrollTo(0, 0);
  }

  const updateError = updating.error && (
    <EmployerErrorState
      variant="inline"
      error={updating.error}
      fallback="Could not update your searches."
    />
  );

  return (
    <div
      ref={scroll}
      className={`bp-scrollbar h-full min-h-0 overflow-y-auto px-4 pb-8 text-[#142342] sm:px-7 ${active ? "bg-[#f6f8fc]" : styles.landing}`}
    >
      <div className="relative mx-auto flex min-h-full w-full max-w-[1480px] flex-col">
        <div className="flex items-center gap-1 pt-4 sm:gap-3 sm:pt-6">
          {active && (
            <>
              <button
                type="button"
                className={
                  action + " mr-auto border border-[#d8e2f3] bg-white text-[#234a9e] shadow-sm"
                }
                disabled={busy}
                onClick={() => select(null, searchDraft.current)}
              >
                <ArrowLeft size={17} /> Back to search
              </button>
              <button
                type="button"
                aria-label="New search"
                title="New search"
                className={action + " text-[#305ec4]"}
                disabled={busy}
                onClick={() => select(null)}
              >
                <Plus size={16} /> <span className="max-[380px]:sr-only">New search</span>
              </button>
            </>
          )}
          <div
            className={`flex items-center rounded-xl border border-[#dfe6f1] bg-white/90 px-0.5 text-[#30405c] shadow-[0_2px_4px_#1c355406] ${active ? "max-sm:[&_button]:w-10 max-sm:[&_span]:sr-only" : "ml-auto"}`}
          >
            <button
              type="button"
              className={action}
              aria-haspopup="dialog"
              disabled={busy}
              title="History"
              onClick={() => setLibrary("recent")}
            >
              <History size={16} /> <span>History</span>
            </button>
            <span className="h-4 w-px bg-[#dfe5ef]" />
            <button
              type="button"
              className={action}
              aria-haspopup="dialog"
              disabled={busy}
              title="Saved"
              onClick={() => setLibrary("saved")}
            >
              <Bookmark size={16} /> <span>Saved</span>
            </button>
          </div>
        </div>

        <div className={active ? "mt-4" : styles.intro}>
          {!active && (
            <div className={styles.heading}>
              <CandidateSearchArt />
              <h2 className="mt-3 text-[clamp(25px,3vw,36px)] font-semibold leading-[1.18] tracking-[-0.035em] text-[#102448]">
                <label htmlFor="candidate-request">Who are you looking for?</label>
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#536684] sm:text-[15px]">
                Describe the role, skills, experience or salary you have in mind.
              </p>
            </div>
          )}

          {givesWay(history) && !library && (
            <EmployerErrorState
              error={history.error}
              fallback="Search history could not be loaded."
              onRetry={history.refetch}
            />
          )}
          {!library && updateError}

          <form
            className={active ? styles.refine : styles.composer}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {active && (
              <>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <ListFilter size={17} /> Search criteria
                  </h2>
                  <button
                    type="button"
                    aria-pressed={!!saved}
                    className={action + " text-[#315dc2]"}
                    disabled={busy || history.isFetching}
                    onClick={() => void change(active, !saved)}
                  >
                    <Bookmark size={15} fill={saved ? "currentColor" : "none"} />
                    {saved ? "Saved" : "Save search"}
                  </button>
                </div>
                <div aria-label="Applied filters" className="mb-4 flex flex-wrap gap-1.5">
                  {searchLabels(active.filters).map((label, index) => (
                    <span
                      key={index}
                      className="max-w-full rounded-lg bg-[#edf3ff] px-2.5 py-1.5 text-xs font-medium text-[#2b53a4]"
                    >
                      {label}
                    </span>
                  ))}
                  {(active.filters.min_salary_inr || active.filters.max_salary_inr) && (
                    <p className="w-full text-xs leading-relaxed text-[#536684]">
                      Pay limits are widened to a set range, so nobody’s exact figure is shown.
                    </p>
                  )}
                </div>
                <label htmlFor="candidate-request" className="sr-only">
                  Refine this search
                </label>
              </>
            )}
            <div
              className={
                active
                  ? "flex flex-col gap-2 rounded-xl border border-[#d7e0ee] p-2 focus-within:border-[#6488da] sm:flex-row sm:items-end"
                  : ""
              }
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <textarea
                  ref={input}
                  id="candidate-request"
                  rows={active ? 1 : 2}
                  maxLength={600}
                  value={message}
                  required
                  disabled={creating.isLoading}
                  onChange={(event) => setMessage(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder={
                    active
                      ? "Refine your search, e.g. “Also include Delhi”"
                      : "Try “Find Python developers with 3+ years of experience in Gurgaon”"
                  }
                  className={`${styles.input} ${active ? "p-2 text-sm" : "px-1 pt-1 text-base"}`}
                />
                {message && !busy && (
                  <button
                    type="button"
                    aria-label="Clear request"
                    className={iconButton + " -mt-1 text-[#73839d]"}
                    onClick={() => {
                      setMessage("");
                      creating.reset();
                      input.current?.focus();
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <div
                className={active ? "flex justify-end" : "mt-4 flex items-center justify-between gap-2"}
              >
                {!active && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className={action + " -ml-2 text-[#526685]"}
                    onClick={() => setTips(true)}
                  >
                    <Lightbulb size={16} /> Search tips
                  </button>
                )}
                <button type="submit" disabled={busy} className={styles.submit}>
                  {creating.isLoading ? (
                    <LoaderCircle className="animate-spin" size={17} />
                  ) : (
                    <Search size={17} strokeWidth={2.2} />
                  )}
                  {creating.isLoading ? "Searching…" : active ? "Refine" : "Search candidates"}
                </button>
              </div>
            </div>
          </form>
          {creating.error && (
            <div className="mt-3">
              <EmployerErrorState
                variant="inline"
                error={creating.error}
                fallback="Could not interpret this search."
              />
            </div>
          )}
          {!active && (
            <>
              <p className="mx-auto mt-3 flex justify-center gap-1.5 text-xs leading-[18px] text-[#637492]">
                <ShieldCheck size={15} className="mt-px shrink-0" />
                <span>OpenAI processes your search. Leave out personal details.</span>
              </p>
              <Suggestions
                disabled={busy}
                onPick={(text) => {
                  setMessage(text);
                  creating.reset();
                  input.current?.focus();
                }}
              />
            </>
          )}
        </div>

        {active && (
          <section
            aria-label="Matching candidates"
            aria-busy={finding}
            className="mt-6 space-y-3"
          >
            {active.filters.product_company && (
              <p className="text-xs leading-5 text-[#697385]">
                Company type is not verified. Matches require an explicit product company mention in
                published work history.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span role="status" className="text-base font-semibold">
                {finding ? "Finding candidates…" : "Matching candidates"}
              </span>
              <div className="flex w-full items-center gap-2.5 sm:w-auto">
                <span className="hidden text-[13px] font-medium text-[#536684] sm:inline">Sort by</span>
                <AppSelect
                  variant="employer"
                  ariaLabel="Sort candidates"
                  className={styles.sort}
                  menuClassName={styles.sortMenu}
                  options={sortOptions}
                  disabled={busy}
                  value={sort}
                  onChange={(value) => {
                    if (value === sort) return;
                    setSort(value as SearchSort);
                    setCursors([]);
                  }}
                />
              </div>
            </div>
            <CandidateList
              key={active.id}
              candidates={page?.items ?? []}
              pageSize={pageSize}
              loading={finding}
              error={results.error}
              emptyMessage="No matches. Try removing a requirement or broadening the location."
              explain={(candidate) => searchLabels(active.filters, candidate).join(" · ")}
            />
            <CursorPagination
              currentPage={cursors.length + 1}
              itemCount={page?.items.length ?? 0}
              pageSize={pageSize}
              hasNextPage={Boolean(page?.nextCursor)}
              isLoading={finding}
              onPreviousPage={() => goToPage(cursors.slice(0, -1))}
              onNextPage={() => {
                if (page?.nextCursor) goToPage([...cursors, page.nextCursor]);
              }}
              onPageSizeChange={(size) => {
                setPageSize(size);
                goToPage([]);
              }}
              itemLabel={page?.items.length === 1 ? "candidate" : "candidates"}
            />
          </section>
        )}
      </div>
      <Modal
        open={!!deleting}
        title="Delete this search?"
        closeDisabled={updating.isLoading}
        description="This removes the search from your history and saved searches."
        onClose={() => setDeleting(null)}
      >
        {deleting && (
          <>
            <p className="rounded-xl bg-[#f6f8fc] p-3 text-sm text-[#30405c]">
              {searchLabels(deleting.filters).join(" · ")}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={action}
                disabled={busy}
                onClick={() => setDeleting(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={action + " bg-red-700 text-white hover:bg-red-800! hover:text-white!"}
                disabled={busy}
                onClick={() => void change(deleting, null)}
              >
                {updating.isLoading ? "Deleting…" : "Delete search"}
              </button>
            </div>
          </>
        )}
      </Modal>
      <Modal open={tips} title="Search tips" onClose={() => setTips(false)}>
        <ul className="space-y-4 text-sm leading-6 text-[#52627e]">
          <li>
            <strong className="block text-[#162b4e]">Start with a role or skill</strong>Try “Data
            analysts with SQL and Excel in Mumbai or Pune”.
          </li>
          <li>
            <strong className="block text-[#162b4e]">Set your requirements</strong>Include years of
            experience, preferred annual pay in INR or a result limit, such as “Top 10 React developers
            expecting less than 12 LPA”.
          </li>
          <li>
            <strong className="block text-[#162b4e]">Refine the results</strong>Ask “Only show
            candidates with 4+ years of experience” or “Remove the location filter”. Your other criteria
            carry over.
          </li>
        </ul>
      </Modal>

      <Modal
        open={!!library && !deleting}
        title={library === "saved" ? "Saved searches" : "Search history"}
        description="Choose a search to see current matches."
        onClose={() => setLibrary(null)}
      >
        {updateError}
        {givesWay(history) ? (
          <EmployerErrorState
            error={history.error}
            fallback="Search history could not be loaded."
            onRetry={history.refetch}
          />
        ) : (
          <div className="bp-scrollbar max-h-[60vh] divide-y divide-[#e5ebf5] overflow-y-auto">
            {!visible.length && (
              <div className="rounded-xl bg-[#f6f8fc] px-4 py-8 text-center text-sm text-[#516583]">
                {history.isLoading
                  ? "Loading searches…"
                  : library === "saved"
                    ? "Save a search from your results to find it here."
                    : "Your searches will appear here."}
              </div>
            )}
            {visible.map((record) => (
              <div key={record.id} className="flex items-center gap-1 py-2 text-[#526684]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => select(record)}
                  className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-2 text-left hover:bg-[#f5f8ff]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold leading-5 text-[#1b2f51]">
                      {searchLabels(record.filters).join(" · ")}
                    </span>
                    <time dateTime={record.created_at} className="text-xs">
                      {new Date(record.created_at).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </time>
                  </span>
                  <ChevronRight className="shrink-0" size={15} />
                </button>
                <button
                  type="button"
                  aria-label={record.saved ? "Unsave search" : "Save search"}
                  disabled={busy}
                  className={iconButton + (record.saved ? " text-[#3562cc]" : "")}
                  onClick={() => void change(record, !record.saved)}
                >
                  <Bookmark size={16} fill={record.saved ? "currentColor" : "none"} />
                </button>
                <button
                  type="button"
                  aria-label="Delete search"
                  disabled={busy}
                  className={iconButton + " hover:text-red-700"}
                  onClick={() => setDeleting(record)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
