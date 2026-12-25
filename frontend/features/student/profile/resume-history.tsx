"use client";

import { useRef, useState } from "react";
import {
  Bookmark,
  Download,
  Pencil,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { ResumePreviewViewer } from "@/features/student/components/resume-preview-viewer";
import { StudentPage } from "@/features/student/shell";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import {
  showErrorFeedback,
  showSuccessFeedback,
} from "@/lib/feedback/success-feedback";
import {
  type Checkpoint,
  origin,
  recommendation,
  restoreMessage,
  scoreChange,
  versionTitle,
} from "@/lib/resume/history";
import { useRenderResumeDocumentMutation } from "@/store/student";
import {
  useSavedResumesQuery,
  useLabelResumeMutation,
  useCompareSavedQuery,
  useExplainSavedMutation,
  useSavedPreviewQuery,
  useRestoreSavedMutation,
} from "./resume-history-api";
import { BackLink } from "@/components/common/back-link";

const button =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border border-[#DAD1F6] px-4 py-2 text-sm font-semibold text-[#5944AC] hover:bg-[#F5F1FF] disabled:opacity-50";
const primary =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#5944AC] px-4 py-2 text-sm font-semibold text-white hover:bg-[#493597] disabled:opacity-50";
const card = "rounded-2xl border border-[#E8DFD1] bg-white p-4";
const date = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const fail = (e: unknown) =>
  showErrorFeedback(
    getApiErrorMessage(e, "Something went wrong. Please try again."),
  );

function Entry({
  item,
  selected,
  choose,
  access,
}: {
  item: Checkpoint;
  selected: boolean;
  choose: () => void;
  access: boolean;
}) {
  const [edit, setEdit] = useState<string | null>(null);
  const [update, state] = useLabelResumeMutation();
  const [download, file] = useRenderResumeDocumentMutation();
  async function save(fields: { name?: string; bookmarked?: boolean }) {
    try {
      await update({ id: item.id, ...fields }).unwrap();
      if (fields.name !== undefined) setEdit(null);
    } catch (e) {
      fail(e);
    }
  }
  async function getFile() {
    try {
      const { url, filename } = await download(item.id).unwrap();
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      if (url.startsWith("blob:"))
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      fail(e);
    }
  }
  return (
    <article className={card + (selected ? " ring-2 ring-[#7964D4]" : "")}>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          {item.current && (
            <span className="text-xs font-semibold text-emerald-700">
              Current resume
            </span>
          )}
          <h3 className="break-words font-semibold">{versionTitle(item)}</h3>
        </div>
        <button
          className="cursor-pointer p-2"
          aria-label={"Rename V" + item.number}
          onClick={() => setEdit(item.name)}
        >
          <Pencil size={16} />
        </button>
        <button
          className="cursor-pointer p-2 text-[#5944AC]"
          disabled={state.isLoading}
          aria-label={"Bookmark V" + item.number}
          aria-pressed={item.bookmarked}
          onClick={() => save({ bookmarked: !item.bookmarked })}
        >
          <Bookmark
            size={18}
            fill={item.bookmarked ? "currentColor" : "none"}
          />
        </button>
      </div>
      {edit !== null && (
        <form
          className="my-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ name: edit });
          }}
        >
          <input
            className="w-full rounded-lg border border-[#E7E0D4] p-2"
            aria-label="Version name"
            maxLength={80}
            placeholder="Version name"
            value={edit}
            onChange={(e) => setEdit(e.target.value)}
          />
          <button className={primary} disabled={state.isLoading}>
            Save
          </button>
          <button
            type="button"
            className={button}
            onClick={() => setEdit(null)}
          >
            Cancel
          </button>
        </form>
      )}
      <div className="space-y-1 break-words text-xs leading-5 text-slate-600">
        <p>
          {date(item.saved_at)} · {origin(item)}
        </p>
        <p>{item.filename || item.layout}</p>
        {!!item.changed.length && (
          <details>
            <summary className="cursor-pointer font-medium text-[#5944AC]">
              {item.changed.length}{" "}
              {item.changed.length === 1 ? "section" : "sections"} changed
            </summary>
            <div className="mt-1 flex flex-wrap gap-1">
              {item.changed.map((field) => (
                <span
                  key={field}
                  className="rounded-lg bg-[#F3EFFB] px-2 first-letter:uppercase"
                >
                  {field}
                </span>
              ))}
            </div>
          </details>
        )}
        {access && <p className="font-medium">{scoreLabel(item)}</p>}
        {item.partial && !item.current && (
          <p className="text-amber-800">Partial profile snapshot</p>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <button onClick={choose} className={selected ? primary : button}>
          {item.current ? "Preview" : "Compare"}
        </button>
        <button
          className="cursor-pointer p-2 text-[#5944AC]"
          aria-label={"Download V" + item.number}
          disabled={file.isLoading}
          onClick={getFile}
        >
          <Download size={18} />
        </button>
      </div>
    </article>
  );
}

function scoreLabel(item: Checkpoint) {
  return item.score == null
    ? "No recorded score"
    : "Score " +
        item.score +
        (item.scored_at ? " · " + date(item.scored_at) : "");
}

function Document({ item }: { item: Checkpoint }) {
  const preview = useSavedPreviewQuery(item.id);
  const { currentData: data, refetch } = preview;
  if (givesWay(preview))
    return (
      <button className={button} onClick={() => refetch()}>
        Retry preview
      </button>
    );
  if (!data) return <p>Loading preview…</p>;
  return (
    <div className="flex h-[65vh] min-w-0 flex-col">
      {data.rendered && (
        <p className="p-2 text-xs">PDF generated from saved details</p>
      )}
      {data.pages?.length ? (
        <ResumePreviewViewer pages={data.pages} truncated={data.truncated} />
      ) : (
        <div
          tabIndex={0}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto rounded-xl bg-[#FAF8F5] p-2 pb-24 text-sm leading-6 text-slate-700 [overflow-wrap:anywhere] sm:p-4 sm:pb-24"
        >
          {data.sections?.length ? (
            data.sections.map(({ heading, entries }, i) => (
              <section
                key={i}
                className="rounded-xl border border-[#E8DFD1] bg-white px-4 py-4 sm:px-5"
              >
                <h3 className="mb-3 border-l-4 border-[#624BB4] pl-3 text-base font-semibold text-[#0A1931]">
                  {heading}
                </h3>
                <div className="divide-y divide-[#EEE7DE]">
                  {entries.map(
                    ({ title, meta, paragraphs, bullets, tags }, j) => (
                      <div
                        key={j}
                        className="space-y-2 py-4 first:pt-0 last:pb-0"
                      >
                        {title && (
                          <h4 className="font-semibold text-[#0A1931]">
                            {title}
                          </h4>
                        )}
                        {!!meta.length && (
                          <p className="text-[13px] leading-5 text-slate-600">
                            {meta.join(" · ")}
                          </p>
                        )}
                        {paragraphs.map((line, k) => (
                          <p key={k}>{line}</p>
                        ))}
                        {!!bullets.length && (
                          <ul className="list-disc space-y-1.5 pl-5 marker:text-[#624BB4]">
                            {bullets.map((line, k) => (
                              <li key={k}>{line}</li>
                            ))}
                          </ul>
                        )}
                        {!!tags.length && (
                          <ul className="flex flex-wrap gap-2">
                            {tags.map((tag, k) => (
                              <li
                                key={k}
                                className="max-w-full rounded-lg bg-[#F3EFFB] px-2.5 py-1 text-xs font-medium text-[#503B98]"
                              >
                                {tag}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ),
                  )}
                </div>
              </section>
            ))
          ) : (
            <p className="whitespace-pre-wrap">
              {data.text || "Download this version to view the original."}
            </p>
          )}
          {data.truncated && <p>Preview shortened.</p>}
        </div>
      )}
    </div>
  );
}

function Documents({ old, current }: { old: Checkpoint; current: Checkpoint }) {
  const [right, setRight] = useState(false);
  const pair = useRef<HTMLDivElement>(null);
  return (
    <>
      <div className="flex gap-2 md:hidden">
        {[old, current].map((i) => (
          <button
            className={i === (right ? current : old) ? primary : button}
            key={i.id}
            onClick={() => setRight(i === current)}
          >
            V{i.number}
          </button>
        ))}
      </div>
      <div
        ref={pair}
        className="grid gap-2 md:grid-cols-2"
        onScrollCapture={(event) => {
          const source = event.target as HTMLElement;
          const range = source.scrollHeight - source.clientHeight;
          if (!range || source.tabIndex !== 0) return;
          pair.current
            ?.querySelectorAll<HTMLElement>('[tabindex="0"]')
            .forEach((other) => {
              if (other === source || !other.clientHeight) return;
              const y =
                (source.scrollTop / range) *
                (other.scrollHeight - other.clientHeight);
              if (Math.abs(other.scrollTop - y) > 1) other.scrollTop = y;
            });
        }}
      >
        {[old, current].map((i) => (
          <div
            key={i.id}
            className={
              i === (right ? current : old)
                ? "min-w-0"
                : "hidden min-w-0 md:block"
            }
          >
            <Document item={i} />
          </div>
        ))}
      </div>
    </>
  );
}

function Comparison({
  old,
  current,
  access,
  restore,
}: {
  old: Checkpoint;
  current: Checkpoint;
  access: boolean;
  restore: () => void;
}) {
  const selection = { id: old.id, current_id: current.id };
  const comparison = useCompareSavedQuery(selection);
  const { data } = comparison;
  const [explain, ai] = useExplainSavedMutation();
  const [all, setAll] = useState(false);
  const [docs, setDocs] = useState(false);
  const rows = data?.rows.filter((row) => all || row.status !== "same");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={docs ? button : primary}
          onClick={() => setDocs(false)}
        >
          Changes
        </button>
        <button
          className={docs ? primary : button}
          onClick={() => setDocs(true)}
        >
          Documents
        </button>
        <button className={button + " ml-auto"} onClick={restore}>
          <RotateCcw size={16} />
          Restore V{old.number}
        </button>
      </div>
      <div className="rounded-xl bg-[#F7F4FE] p-4 text-sm">
        <div className="grid gap-3 md:grid-cols-2">
          {[old, current].map((i) => (
            <div key={i.id} className="min-w-0 break-words">
              <span className="text-xs">
                {i.current ? "Current" : "Previous"}
              </span>
              <h3 className="font-semibold">{versionTitle(i)}</h3>
              {access && <p>{scoreLabel(i)}</p>}
            </div>
          ))}
        </div>
        {access && (
          <p className="mt-2 font-semibold">{scoreChange(old, current)}</p>
        )}
      </div>
      <div className="space-y-2 text-sm" aria-live="polite">
        {ai.data ? (
          <div className={card}>
            <strong>
              {recommendation(ai.data, old, current)} · AI writing review
            </strong>
            <p className="my-2">{ai.data.explanation}</p>
            <p>{ai.data.suggestion}</p>
          </div>
        ) : (
          <>
            <button
              className={button}
              disabled={ai.isLoading}
              onClick={() => explain(selection)}
            >
              <Sparkles size={16} />
              {ai.isLoading
                ? "Reading both versions…"
                : "Compare writing with AI"}
            </button>
            <p className="text-xs text-slate-600">
              Sends professional text from both versions for feedback on clarity
              and impact. No scoring credits used.
            </p>
            {ai.isError && (
              <p role="alert">
                {getApiErrorMessage(
                  ai.error,
                  "AI feedback is unavailable. Try again later.",
                )}
              </p>
            )}
          </>
        )}
      </div>
      {docs ? (
        <Documents old={old} current={current} />
      ) : givesWay(comparison) ? (
        <button className={button} onClick={() => comparison.refetch()}>
          Retry comparison
        </button>
      ) : !rows ? (
        <p>Comparing versions…</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!all}
              onChange={() => setAll(!all)}
            />
            Show changes only
          </label>
          {!data?.structured && (
            <p>
              Some details could not be read. Check the original documents for a
              full comparison.
            </p>
          )}
          {!rows.length && (
            <p>No differences found in the available details.</p>
          )}
          {rows.map((row) => (
            <section
              key={row.section}
              className="overflow-hidden rounded-xl border border-slate-200"
            >
              <h4 className="bg-slate-50 px-4 py-2 text-sm font-semibold">
                {row.section}{" "}
                <span
                  className={
                    row.status === "changed"
                      ? "text-amber-800"
                      : "text-slate-500"
                  }
                >
                  · {row.status}
                </span>
              </h4>
              <div className="grid divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
                {[old, current].map((item, index) => (
                  <div
                    key={item.id}
                    className="min-w-0 whitespace-pre-wrap break-words p-4 text-sm leading-6"
                  >
                    <strong className="mb-1 block text-xs text-slate-500">
                      V{item.number} {index ? "current" : "previous"}
                    </strong>
                    {row[index ? "right" : "left"].map(([word, changed], n) => (
                      <span
                        key={n}
                        className={
                          changed
                            ? index
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-red-100 text-red-900 line-through"
                            : ""
                        }
                      >
                        {word || "—"}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

export function ResumeHistory() {
  const saved = useSavedResumesQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const { data, refetch } = saved;
  const [selected, select] = useState("");
  const [pending, confirm] = useState<{
    item: Checkpoint;
    current_id: string;
  } | null>(null);
  const [restore, state] = useRestoreSavedMutation();
  const panel = useRef<HTMLDivElement>(null);
  const current = data?.items[0];
  const item =
    data?.items.find((i) => i.id === selected) ?? data?.items[1] ?? current;
  async function apply() {
    if (!pending) return;
    try {
      const result = await restore({
        id: pending.item.id,
        current_id: pending.current_id,
      }).unwrap();
      select(result.id);
      showSuccessFeedback(
        "Restored as V" +
          result.number +
          "." +
          (result.conflicts.length
            ? " Review conflicting edits in your draft."
            : ""),
      );
    } catch (e) {
      fail(e);
      void refetch();
    } finally {
      confirm(null);
    }
  }
  return (
    <StudentPage>
      <BackLink href="/student/profile/resume" tone="student">
        Back to resume
      </BackLink>
      <h1 className="mt-4 text-2xl font-semibold">Version history</h1>
      <p className="mb-5 mt-1 text-sm text-slate-600">
        Your last 10 saved versions, including your current resume. Bookmarks
        stay within this list.
      </p>
      {givesWay(saved) ? (
        <button className={button} onClick={() => refetch()}>
          Retry history
        </button>
      ) : !data ? (
        <p>Loading versions…</p>
      ) : !item || !current ? (
        <p>Your history will appear after you save your first resume.</p>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
          <aside className="space-y-3 overflow-y-auto p-1 max-h-[40vh] lg:max-h-[80vh]">
            {data.items.map((i) => (
              <Entry
                key={i.id}
                item={i}
                access={data.score_access}
                selected={i.id === item.id}
                choose={() => {
                  select(i.id);
                  panel.current?.scrollIntoView({ block: "start" });
                }}
              />
            ))}
          </aside>
          <div ref={panel} className={card + " min-w-0 scroll-mt-20"}>
            {item.current ? (
              <>
                <h2 className="mb-3 break-words font-semibold">
                  {versionTitle(item)}
                </h2>
                <Document item={item} />
              </>
            ) : (
              <Comparison
                key={item.id + current.id}
                old={item}
                current={current}
                access={data.score_access}
                restore={() => confirm({ item, current_id: current.id })}
              />
            )}
          </div>
        </div>
      )}
      {pending && (
        <ConfirmModal
          variant="student"
          open
          title={"Restore V" + pending.item.number + " as a new version?"}
          description={restoreMessage(pending.item)}
          confirmLabel="Restore resume"
          confirmLoading={state.isLoading}
          onClose={() => confirm(null)}
          onConfirm={apply}
          icon={<RotateCcw />}
        />
      )}
    </StudentPage>
  );
}
