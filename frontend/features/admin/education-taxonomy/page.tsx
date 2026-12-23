"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Download, Eye, EyeOff, GripVertical, Link2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { AppSelect } from "@/components/ui/app-select";
import { Button, ConfirmModal, ErrorState, Modal } from "@/components/ui";
import { SearchInput } from "@/components/ui/search-input";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataTable, type ColumnDef } from "@/components/ui/table";
import { ADMIN_STYLE, AdminTabs, AdminToolbar, formatAdminDate } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { useDebouncedSearch } from "@/lib/hooks/use-debounced-value";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import { educationAdminApi as api, type Level, type Option, type Submission } from "./api";

const tabs = [{key: "qualification", label: "Qualifications"}, {key: "course", label: "Courses"}, {key: "specialization", label: "Specialisations"}] as const;
const levelLabel: Record<string, string> = {qualification: "Qualification", course: "Course", specialization: "Specialisation"};
// What the second column holds at each level.
const parentHeading: Record<string, string> = {qualification: "Rank", course: "Qualification", specialization: "Course"};
const structure = "Courses sit under a qualification. A specialisation can be linked to several courses (Manage links). A qualification's rank orders them from lowest to highest.";
const STATUS_LABEL: Record<string, string> = {pending: "Waiting", approved: "Added", merged: "Merged", rejected: "Rejected"};
const iconButton = "rounded p-1 text-[#687182] hover:bg-[#f5f6f8] hover:text-[#172033] disabled:opacity-30";
type Editor = {option?: Option; submission?: Submission; action: "approve" | "merge" | "edit"; level: Level};
const payload = (row: Option) => ({name: row.name, parent_id: row.parent_id, level_rank: row.level_rank || 1, is_not_applicable: row.is_not_applicable, sort_order: row.sort_order, is_visible: row.is_visible, version: row.version});

/** The education lists, or (`view="suggestions"`) what candidates typed
 * under "Other" for them. Shown inside Lists & options (2026-11-30). */
export function EducationTaxonomyPanel({view = "options"}: {readonly view?: "options" | "suggestions"}) {
  const [tab, setTab] = useState<Level | "others">(view === "suggestions" ? "others" : "qualification");
  const canEdit = useMayAct("catalogues.edit");
  const canImport = useMayAct("catalogues.import");
  const canResolve = useMayAct("catalogues.resolve");
  const [search, setSearch] = useState("");
  const q = useDebouncedSearch(search);
  const [parent, setParent] = useState("");
  const [status, setStatus] = useState("pending");
  const [levelFilter, setLevelFilter] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [editParent, setEditParent] = useState("");
  const [rank, setRank] = useState("1");
  const [mergeId, setMergeId] = useState("");
  const [deleting, setDeleting] = useState<Option | null>(null);
  const [rejecting, setRejecting] = useState<Submission | null>(null);
  const [linksOpen, setLinksOpen] = useState(false);
  const [linkCourses, setLinkCourses] = useState<string[]>([]);
  const [linkSpecializations, setLinkSpecializations] = useState<string[]>([]);
  const [linkSearch, setLinkSearch] = useState("");
  const linkRevision = api.useEducationRevisionQuery(undefined, {skip: !linksOpen, refetchOnMountOrArgChange: true});
  const [dragId, setDragId] = useState<string | null>(null);
  const [change, saving] = api.useChangeEducationMutation();
  const [exportFile, exporting] = api.useExportEducationMutation();
  const qualifications = api.useEducationAdminOptionsQuery("qualification?limit=1000");
  const courses = api.useEducationAdminOptionsQuery("course?limit=1000");
  const specializations = api.useEducationAdminOptionsQuery("specialization?limit=1000");
  const options = api.useEducationAdminOptionsQuery(`${tab}?limit=${pageSize}&offset=${page * pageSize}&q=${encodeURIComponent(q)}${parent ? `&parent_id=${parent}` : ""}`, {skip: tab === "others"});
  const reorderList = api.useEducationAdminOptionsQuery(`${tab}?limit=1000${parent ? `&parent_id=${parent}` : ""}`, {skip: tab === "others" || !!q});
  const submissions = api.useEducationSubmissionsQuery(`status=${status}&limit=${pageSize}&offset=${page * pageSize}&q=${encodeURIComponent(q)}${levelFilter ? `&level=${levelFilter}` : ""}`, {skip: tab !== "others"});
  const targets = api.useEducationAdminOptionsQuery(`${editor?.level || "qualification"}?limit=1000${editParent && editor?.level !== "specialization" ? `&parent_id=${editParent}` : ""}`, {skip: editor?.action !== "merge"});
  const parentOptions = (level: Level) => level === "course" ? qualifications.currentData?.items ?? [] : level === "specialization" ? courses.currentData?.items ?? [] : [];
  const rows = options.currentData?.items ?? [];
  const busy = saving.isLoading;
  const canReorder = canEdit && !q && tab !== "others" && (!(tab === "course" || tab === "specialization") || !!parent) && !reorderList.currentData?.has_more && !reorderList.isFetching;
  const begin = (value: Editor) => {
    setEditor(value); setName(value.option?.name || value.submission?.raw_text || "");
    setEditParent(value.option?.parent_id || value.submission?.parent_id || parent); setRank(String(value.option?.level_rank || 1)); setMergeId(""); setError("");
  };
  async function perform(path: string, body?: unknown, method: "POST" | "PUT" | "DELETE" = "POST") {
    setError(""); setNotice("");
    try { await change({path, body, method}).unwrap(); setNotice("Changes saved."); return true; }
    catch (failure) { setError(getApiErrorMessage(failure, "The changes could not be saved. Refresh the list and try again.")); return false; }
  }
  async function saveEditor() {
    if (!editor) return;
    if (editor.action !== "merge" && !name.trim()) { setError("Enter a name."); return; }
    if ((editor.level === "course" || (editor.level === "specialization" && !!editor.submission)) && !editParent) { setError("Choose a parent."); return; }
    if (editor.action === "merge" && !mergeId) { setError("Choose an existing option."); return; }
    const success = editor.submission ? await perform(`others/${editor.submission.id}/resolve`, {action: editor.action, version: editor.submission.version, name: name.trim(), parent_id: editParent || null, option_id: mergeId || null, level_rank: Number(rank)}) :
      await perform(`${editor.level}${editor.option ? `/${editor.option.id}` : ""}`, {...(editor.option ? payload(editor.option) : {}), name: name.trim(), parent_id: editParent || null, level_rank: Number(rank)}, editor.option ? "PUT" : "POST");
    if (success) setEditor(null);
  }
  async function move(source: string, target: string) {
    if (!canReorder || busy || source === target) return;
    const all = reorderList.currentData?.items ?? [];
    const ids = all.map((row) => row.id); const from = ids.indexOf(source); const to = ids.indexOf(target);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    await perform(`${tab}/reorder`, {ids, parent_id: parent || null, versions: Object.fromEntries(all.map((row) => [row.id, tab === "specialization" && parent ? row.link_version : row.version]))});
  }
  async function download(format: "csv" | "xlsx") {
    if (tab === "others") return;
    setError("");
    try {
      const blob = await exportFile({level: tab, format}).unwrap();
      const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `education-${tab}-list.${format}`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) { setError(getApiErrorMessage(failure, "The export could not be downloaded.")); }
  }
  const lookup = (id: string) => [...(qualifications.currentData?.items ?? []), ...(courses.currentData?.items ?? []), ...(specializations.currentData?.items ?? [])].find((row) => row.id === id)?.name || id;
  const chooseTab = (next: Level) => {setTab(next); setParent(""); setSearch(""); setPage(0); setError(""); setNotice("");};

  const optionColumns: ColumnDef<Option>[] = [
    {id: "name", header: "Name", cellClassName: "min-w-48", cell: (row) => <span className="flex items-center gap-2">{canReorder && <GripVertical aria-hidden size={15} className="cursor-grab text-[#8992a1]" />}<span className="font-semibold text-[#172033]">{row.name}</span>{row.is_user_added && <span className="text-xs text-[#8992a1]">· suggested by a candidate</span>}</span>},
    {id: "parent", header: parentHeading[tab] ?? "Under", cell: (row) => row.parent_name || (row.level_rank ? `Rank ${row.level_rank}` : "—")},
    {id: "usage", header: "Used by", cell: (row) => row.usage_count.toLocaleString("en-IN")},
    {id: "shown", header: "Shown", cell: (row) => <StatusBadge label={row.is_visible ? "Shown" : "Hidden"} tone={row.is_visible ? "success" : "muted"} />},
    {id: "waiting", header: "Suggestions waiting", cell: (row) => row.others_pending || "—"},
    {id: "updated", header: "Last updated", cell: (row) => formatAdminDate(row.updated_at)},
    {id: "actions", header: <span className="sr-only">Actions</span>, headerClassName: "text-right", cellClassName: "text-right", cell: (row, index) => canEdit && <div className="flex items-center justify-end gap-1">
      {tab === "specialization" && <button type="button" className={iconButton} title="Linked courses" aria-label={`Manage courses for ${row.name}`} disabled={busy} onClick={() => {setLinkSpecializations([row.id]); setLinkCourses(row.courses?.map((c) => c.id) || []); setLinksOpen(true);}}><Link2 size={15} /></button>}
      <button type="button" className={iconButton} title="Edit" aria-label={`Edit ${row.name}`} disabled={busy} onClick={() => begin({level: tab as Level, action: "edit", option: row})}><Pencil size={15} /></button>
      <button type="button" className={iconButton} title={row.is_visible ? "Hide from dropdowns" : "Show in dropdowns"} aria-label={`${row.is_visible ? "Hide" : "Show"} ${row.name}`} disabled={busy} onClick={() => perform(`${tab}/${row.id}`, {...payload(row), is_visible: !row.is_visible}, "PUT")}>{row.is_visible ? <Eye size={15} /> : <EyeOff size={15} />}</button>
      <button type="button" className={iconButton} title="Archive" aria-label={`Archive ${row.name}`} disabled={busy} onClick={() => setDeleting(row)}><Trash2 size={15} /></button>
      {canReorder && <><button type="button" className={iconButton} title="Move up" aria-label={`Move ${row.name} up`} disabled={busy || index === 0} onClick={() => move(row.id, rows[index - 1].id)}><ArrowUp size={15} /></button>
        <button type="button" className={iconButton} title="Move down" aria-label={`Move ${row.name} down`} disabled={busy || index === rows.length - 1} onClick={() => move(row.id, rows[index + 1].id)}><ArrowDown size={15} /></button></>}
    </div>},
  ];
  const suggestionColumns: ColumnDef<Submission>[] = [
    {id: "text", header: "What they typed", cell: (row) => <><span className="font-semibold text-[#172033]">{row.raw_text}</span><span className="block text-xs text-[#8992a1]">{levelLabel[row.level] ?? row.level}</span></>},
    {id: "under", header: "Under", cell: (row) => row.parent_labels?.join(" › ") || Object.values(row.parent_chain).map(lookup).join(" › ") || "—"},
    {id: "by", header: "Typed by", cell: (row) => row.user_email || row.user_id},
    {id: "date", header: "Date", cell: (row) => formatAdminDate(row.created_at)},
    {id: "count", header: "People who typed it", cell: (row) => row.count},
    {id: "status", header: "Status", cell: (row) => <StatusBadge label={STATUS_LABEL[row.status] ?? row.status} tone={row.status === "pending" ? "warning" : row.status === "rejected" ? "muted" : "success"} />},
    {id: "actions", header: <span className="sr-only">Actions</span>, cell: (row) => canResolve && row.status === "pending" && <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={busy} onClick={() => begin({level: row.level, action: "approve", submission: row})}>Add to list</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => begin({level: row.level, action: "merge", submission: row})}>Merge</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRejecting(row)}>Reject</Button>
    </div>},
  ];
  const paging = {
    totalCount: tab === "others" ? submissions.currentData?.total ?? 0 : options.currentData?.total ?? 0,
    pageSize, currentPage: page + 1,
    onPageChange: (next: number) => setPage(next - 1),
    onPageSizeChange: (size: number) => {setPageSize(size); setPage(0);},
  };

  return <div className="space-y-4">
    {view === "options" && <>
      <AdminTabs size="sub" label="Education lists" tabs={tabs} active={tab as Level} onChange={chooseTab} />
      <p className="text-xs text-[#687182]">{structure}</p>
    </>}
    {error && !editor && !linksOpen && <ErrorState message={error} />}
    {notice && <p role="status" className="text-sm text-[#267044]">{notice}</p>}
    <AdminToolbar
      actions={tab !== "others" && <>
        <Button variant="secondary" size="sm" disabled={exporting.isLoading} icon={<Download size={14} />} onClick={() => download("csv")}>CSV</Button>
        <Button variant="secondary" size="sm" disabled={exporting.isLoading} icon={<Download size={14} />} onClick={() => download("xlsx")}>Excel</Button>
        {canImport && <label className={`inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-[#dfe2e8] bg-white px-3 text-[13px] font-semibold text-[#303747] hover:bg-[#f8f9fb] ${busy ? "pointer-events-none opacity-50" : ""}`}><Upload size={14} />Import
          <input aria-label="Import a file" type="file" className="sr-only" accept=".csv,.xlsx" disabled={busy} onChange={async (event) => {
            const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
            const body = new FormData(); body.append("file", file); await perform(`${tab}/import`, body);
          }} /></label>}
        {canEdit && tab === "specialization" && <Button variant="secondary" size="sm" disabled={busy} icon={<Link2 size={14} />} onClick={() => {setLinksOpen(true); setLinkCourses([]); setLinkSpecializations([]);}}>Manage links</Button>}
        {canEdit && <Button size="sm" disabled={busy} icon={<Plus size={14} />} onClick={() => begin({level: tab, action: "edit"})}>Add {(levelLabel[tab] ?? "option").toLowerCase()}</Button>}
      </>}
    >
      <SearchInput aria-label="Search the list" placeholder={tab === "others" ? "Search what they typed" : "Search by name"} containerClassName="w-full max-w-xs" value={search} onChange={(event) => {setSearch(event.target.value); setPage(0);}} onClear={() => {setSearch(""); setPage(0);}} />
      {(tab === "course" || tab === "specialization") && <div className="min-w-64"><AppSelect searchable ariaLabel="Filter by parent" value={parent} onChange={(id) => {setParent(id); setPage(0);}}
        options={[{value: "", label: tab === "course" ? "Every qualification" : "Every course"}, ...parentOptions(tab).map((row) => ({value: row.id, label: `${row.name}${row.parent_name ? ` · ${row.parent_name}` : ""}`}))]} /></div>}
      {tab === "others" && <>
        <AppSelect ariaLabel="Status" value={status} onChange={(v) => {setStatus(v); setPage(0);}} options={Object.entries(STATUS_LABEL).map(([value, label]) => ({value, label}))} />
        <AppSelect ariaLabel="Which list" value={levelFilter} onChange={(v) => {setLevelFilter(v); setPage(0);}} options={[{value: "", label: "Every list"}, ...tabs.map((t) => ({value: t.key, label: t.label}))]} />
      </>}
    </AdminToolbar>
    {tab !== "others" && <p className="text-xs text-[#687182]">{canReorder ? "Drag rows or use the arrows to change the order candidates see." : tab === "course" || tab === "specialization" ? "To change the order, clear the search and choose one parent." : "Clear the search to change the order."} Hidden or archived choices stay on profiles that already use them.</p>}
    {tab === "others" ? (
      givesWay(submissions) ? <ErrorState error={submissions.error} fallback="The suggestions could not be loaded." onRetry={() => void submissions.refetch()} /> :
      <DataTable<Submission> columns={suggestionColumns} data={submissions.currentData?.items ?? []} keyExtractor={(row) => row.id} isLoading={submissions.isFetching && !submissions.currentData}
        searching={!!q} emptyTitle="No suggestions here" emptySubtitle="Nothing candidates typed matches this view." itemLabel="suggestions" {...paging} />
    ) : (
      givesWay(options) ? <ErrorState error={options.error} fallback="The list could not be loaded." onRetry={() => void options.refetch()} /> :
      <DataTable<Option> columns={optionColumns} data={rows} keyExtractor={(row) => row.id} isLoading={options.isFetching && !options.currentData}
        searching={!!q} emptyTitle="Nothing in this list yet" emptySubtitle="Add the first choice, or import a file." itemLabel="choices" {...paging}
        rowProps={(row) => canReorder && !busy ? {draggable: true, onDragStart: () => setDragId(row.id), onDragOver: (event) => event.preventDefault(), onDrop: (event) => {event.preventDefault(); if (dragId) void move(dragId, row.id); setDragId(null);}} : {}} />
    )}
    <Modal open={!!editor} title={editor?.action === "merge" ? "Merge into an existing choice" : editor?.submission ? "Add to the list" : editor?.option ? `Edit ${(levelLabel[editor.level] ?? "choice").toLowerCase()}` : `Add ${(levelLabel[editor?.level ?? ""] ?? "choice").toLowerCase()}`} onClose={() => !busy && setEditor(null)} closeDisabled={busy}>
      {editor && <form className="mt-4 space-y-4" onSubmit={(event) => {event.preventDefault(); void saveEditor();}}>
        {error && <ErrorState message={error} />}
        {editor.action !== "merge" && <label className={`block ${ADMIN_STYLE.label}`}>Name<input autoFocus required maxLength={160} className={`${ADMIN_STYLE.input} mt-1`} value={name} onChange={(event) => setName(event.target.value)} /></label>}
        {(editor.level === "course" || editor.level === "specialization") && <label className={`block ${ADMIN_STYLE.label}`}>{editor.level === "course" ? "Qualification" : "Course"}<AppSelect searchable value={editParent} onChange={(id) => {setEditParent(id); setMergeId("");}} options={[{value: "", label: "Choose one"}, ...parentOptions(editor.level).map((row) => ({value: row.id, label: `${row.name}${row.parent_name ? ` · ${row.parent_name}` : ""}`}))]} /></label>}
        {editor.level === "qualification" && editor.action !== "merge" && <label className={`block ${ADMIN_STYLE.label}`}>Rank<AppSelect value={rank} onChange={setRank} options={Array.from({length: 9}, (_, i) => ({value: String(i + 1), label: `${i + 1}${i === 8 ? " (highest)" : i === 0 ? " (lowest)" : ""}`}))} /></label>}
        {editor.action === "merge" && <label className={`block ${ADMIN_STYLE.label}`}>Existing choice<AppSelect searchable value={mergeId} onChange={setMergeId} options={[{value: "", label: targets.isFetching ? "Loading…" : "Choose one"}, ...(targets.currentData?.items ?? []).filter((row) => row.is_visible).map((row) => ({value: row.id, label: row.name}))]} /></label>}
        {editor.submission && <p className={ADMIN_STYLE.muted}>Everyone who typed the same text is handled together, and their profiles are updated if that is still their answer.</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={() => setEditor(null)}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></div>
      </form>}
    </Modal>
    <Modal open={linksOpen} title="Link specialisations to courses" onClose={() => !busy && setLinksOpen(false)} closeDisabled={busy}>
      <p className={`mt-3 ${ADMIN_STYLE.muted}`}>Tick courses and specialisations, then link or unlink them. A specialisation linked to several courses has one name and one Shown setting everywhere.</p>
      {error && <ErrorState message={error} className="mt-3" />}
      <SearchInput aria-label="Search courses and specialisations" placeholder="Search" containerClassName="my-3" value={linkSearch} onChange={(e) => setLinkSearch(e.target.value)} onClear={() => setLinkSearch("")} />
      <div className="grid grid-cols-2 gap-3">{([
        {label: "Courses", rows: courses.currentData?.items ?? [], selected: linkCourses, set: setLinkCourses},
        {label: "Specialisations", rows: specializations.currentData?.items ?? [], selected: linkSpecializations, set: setLinkSpecializations},
      ]).map((group) => <fieldset key={group.label} className={`max-h-64 space-y-2 overflow-auto rounded-lg border ${ADMIN_STYLE.border} p-3`}><legend className="px-1 text-sm font-semibold">{group.label}</legend>
        {group.rows.filter((row) => row.name.toLowerCase().includes(linkSearch.toLowerCase())).map((row) => <label key={row.id} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={group.selected.includes(row.id)} onChange={(event) => group.set((old) => event.target.checked ? [...old, row.id] : old.filter((id) => id !== row.id))} />{row.name}{row.parent_name ? ` · ${row.parent_name}` : ""}</label>)}
      </fieldset>)}</div>
      {linkRevision.isError && <ErrorState error={linkRevision.error} fallback="Could not check for other people's changes." onRetry={() => void linkRevision.refetch()} className="mt-3" />}
      <div className="mt-4 flex justify-end gap-2">{(["detach", "attach"] as const).map((action) => <Button key={action} variant={action === "detach" ? "secondary" : "primary"} disabled={busy || !linkCourses.length || !linkSpecializations.length || linkRevision.isFetching || !linkRevision.currentData} onClick={async () => {
        if (await perform("links", {course_ids: linkCourses, specialization_ids: linkSpecializations, action, revision: linkRevision.currentData!.revision}, "PUT")) setLinksOpen(false);
      }}>{action === "attach" ? "Link selected" : "Unlink selected"}</Button>)}</div>
    </Modal>
    <ConfirmModal open={!!deleting} title="Archive this choice?" description="It leaves the dropdowns. Profiles that already use it keep it." confirmLabel="Archive" confirmLoading={busy} onClose={() => setDeleting(null)} onConfirm={async () => {if (deleting && await perform(`${tab}/${deleting.id}?version=${deleting.version}`, undefined, "DELETE")) setDeleting(null);}} />
    <ConfirmModal open={!!rejecting} title="Reject this suggestion?" description="Everyone who typed the same text is rejected together. They keep what they typed on their profile." confirmLabel="Reject" confirmLoading={busy} onClose={() => setRejecting(null)} onConfirm={async () => {if (rejecting && await perform(`others/${rejecting.id}/resolve`, {action: "reject", version: rejecting.version})) setRejecting(null);}} />
  </div>;
}
