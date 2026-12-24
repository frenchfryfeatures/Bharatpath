"use client";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import {
  useGetWorkProfileQuery,
  useSaveWorkProfileMutation,
  type WorkProfile,
} from "./career-api";
import { profileValueText } from "./profile-display";

/** Like the other profile cards: the values as text, and a pencil that opens the editor. */
export function WorkDetails() {
  const work = useGetWorkProfileQuery();
  const { data, refetch } = work;
  const [editing, setEditing] = useState(false);
  if (givesWay(work))
    return (
      <button type="button" className="text-[13px] font-semibold text-[#5F4DB2] underline" onClick={() => refetch()}>
        Retry loading languages and leadership
      </button>
    );
  if (!data) return null;
  const rows: [string, unknown][] = [
    ["Languages spoken", data.languages_spoken],
    ["Languages written", data.languages_written],
    ["Largest team managed", data.team_size_managed],
  ];
  return (
    <section
      id="profile-work"
      className="scroll-mt-24 rounded-[20px] border border-[#E7E0D4] bg-white p-4"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold leading-5 text-[#0A1931]">
          Languages and leadership
        </h2>
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label="Edit Languages and leadership"
          className="grid h-9 w-9 place-items-center rounded-xl border border-[#E7E0D4] text-[#5F4DB2] transition hover:bg-[#F1EAF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30"
        >
          <Pencil size={17} />
        </button>
      </div>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11px] font-medium leading-4 text-[#7B8495]">
              {label}
            </dt>
            <dd className="mt-1 text-[14px] font-medium leading-5 text-[#0A1931]">
              {profileValueText(value)}
            </dd>
          </div>
        ))}
      </dl>
      {editing && (
        <Modal
          open
          variant="student"
          onClose={() => setEditing(false)}
          title="Edit languages and leadership"
          panelClassName="max-w-3xl"
        >
          <div className="max-h-[75vh] overflow-y-auto p-1">
            <WorkForm data={data} onDone={() => setEditing(false)} />
          </div>
        </Modal>
      )}
    </section>
  );
}

function WorkForm({
  data,
  onDone,
}: {
  data: WorkProfile;
  onDone: () => void;
}) {
  const [save, state] = useSaveWorkProfileMutation();
  const [message, setMessage] = useState("");
  return (
    <form
      className="grid gap-x-6 gap-y-4 text-[13px] leading-5 sm:grid-cols-2"
      onChange={() => setMessage("")}
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const list = (key: string) =>
          String(fields.get(key) ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        const count = fields.get("team");
        const spoken = list("spoken");
        const written = list("written");
        const languages = [spoken, written];
        if (languages.some((names) => names.length > 20)) {
          setMessage("Use up to 20 languages in each box.");
          return;
        }
        if (languages.flat().some((name) => name.length > 160)) {
          setMessage("Use up to 160 characters for each language, with commas between them.");
          return;
        }
        try {
          await save({
            languages_spoken: spoken,
            languages_written: written,
            team_size_managed: count ? Number(count) : null,
          }).unwrap();
          onDone();
        } catch (failure) {
          setMessage(getApiErrorMessage(failure, "We could not save your details. Please try again."));
        }
      }}
    >
      <p className="text-[#5F6B80] sm:col-span-2">
        Optional details for practice interviews. Separate languages with
        commas.
      </p>
      {(["spoken", "written"] as const).map((key) => (
        <label
          key={key}
          className="grid gap-1.5 text-[11px] font-medium leading-4 text-[#7B8495]"
        >
          Languages {key}
          <input
            name={key}
            className="min-w-0 rounded-xl border border-[#E7E0D4] px-3.5 py-3 text-[14px] font-medium leading-5 text-[#0A1931]"
            defaultValue={data[
              ("languages_" + key) as "languages_spoken" | "languages_written"
            ].join(", ")}
            placeholder="English, Hindi"
          />
        </label>
      ))}
      <label className="grid gap-1.5 text-[11px] font-medium leading-4 text-[#7B8495]">
        Largest team managed
        <input
          type="number"
          min={0}
          max={100000}
          name="team"
          className="min-w-0 rounded-xl border border-[#E7E0D4] px-3.5 py-3 text-[14px] font-medium leading-5 text-[#0A1931]"
          defaultValue={data.team_size_managed ?? ""}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button
          disabled={state.isLoading}
          className="rounded-full bg-[#5944AC] px-5 py-3 font-semibold text-white disabled:opacity-60"
        >
          Save details
        </button>
        <button
          type="button"
          onClick={onDone}
          className="rounded-full border border-[#E7E0D4] px-5 py-3 font-semibold text-[#3A4761] hover:bg-[#F7F4EC]"
        >
          Cancel
        </button>
        <span role="status" className="text-[#B42318]">
          {message}
        </span>
      </div>
    </form>
  );
}
