"use client";

/**
 * Profile details: who they are, what is still needed, and every part of the
 * profile as it is saved. The form takes the page's place while it is open.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BriefcaseBusiness, CalendarDays, Mail, MapPin, Pencil, Phone, Wallet, type LucideIcon } from "lucide-react";

import { ProfilePhotoCard } from "@/components/profile-image/profile-photo-card";
import { Avatar } from "@/components/ui";
import { Modal } from "@/components/ui/modal";
import { PillButton } from "@/features/student/components";
import { ResumeNameNotice } from "@/features/student/components/resume-name-notice";
import { givesWay } from "@/lib/api/error-message";
import { profileProgress } from "@/lib/career/profile-progress";
import { useGetProfileImageQuery } from "@/store/api/profile-image-api";
import { useGetCareerFieldsQuery, useGetCareerIdentityQuery, useGetCareerProfileQuery } from "./career-api";
import { CareerForm } from "./career-form";
import { DetailSection, ProfileSummary, ResumeFacts } from "./detail-cards";
import { PROFILE_TABS, aboutAll, moreRows, rowsOf, shownValue, tabOf, type ProfileTab } from "./detail-rows";
import { EntryCards } from "./entry-cards";
import { ProfileEditor } from "./profile-editor";
import { useCareerLists } from "./use-career-lists";

const scroller = () => document.querySelector<HTMLElement>("main.bp-scrollbar");
/** The form starts at its top. As it is put on the page, so that going to one box comes after. */
const fromTheTop = (form: HTMLDivElement | null) => { if (form) scroller()?.scrollTo({ top: 0 }); };
const NOTICE = "rounded-[18px] border border-[#E7E0D4] bg-white p-5 text-[14px] leading-5 text-[#5F6B80]";

export function CareerOverview({ fullName, email, summaryStats, children, openAt, onOpened, onReady }: {
  fullName: string;
  email: string;
  summaryStats?: ReactNode;
  children?: ReactNode;
  /** Opens the form at this answer: "Finish profile" on Home, and the like. */
  openAt?: string | null;
  /** It was opened, or there is no such answer. */
  onOpened?: () => void;
  /** Everything is drawn, so a place on the page can be scrolled to. */
  onReady?: () => void;
}) {
  const profile = useGetCareerProfileQuery();
  const fields = useGetCareerFieldsQuery();
  const career = useCareerLists();
  const photo = useGetProfileImageQuery("photo");
  const account = useGetCareerIdentityQuery();
  const [photoOpen, setPhotoOpen] = useState(false);
  const [editing, setEditing] = useState<{ tab: ProfileTab; at?: string } | null>(null);
  const [came, setCame] = useState<string | null>(null);
  const before = useRef<number | null>(null);

  const reads = [profile, fields, career.query];
  const failed = reads.some(givesWay);
  /** Null: a server from before the lists. The page is then the one it was. */
  const listed = career.query.data !== null;
  const ready = !failed && Boolean(profile.data && fields.data && (career.saved || !listed));
  const all = fields.data ?? [];
  const details = profile.data?.details ?? {};
  const address = email || account.data?.email || "";

  const open = (tab: ProfileTab, at?: string) => {
    before.current = scroller()?.scrollTop ?? null;
    setEditing({ tab, at });
  };
  /** At the box of one answer, whichever part of the page it is on. */
  const add = (key: string) => {
    const tab = tabOf(all, key, listed);
    if (tab) open(tab, key);
  };
  const close = () => {
    setEditing(null);
    requestAnimationFrame(() => {
      if (before.current !== null) scroller()?.scrollTo({ top: before.current });
      before.current = null;
    });
  };
  const askAgain = () => reads.forEach((read) => { void read.refetch(); });

  // Once for each address, so that a refresh of the page does not open it again.
  if (came !== null && !openAt) setCame(null);
  if (openAt && ready && came !== openAt) {
    setCame(openAt);
    const tab = tabOf(all, openAt, listed);
    if (openAt === "photo") setPhotoOpen(true);
    else if (tab) setEditing({ tab, at: openAt });
  }
  useEffect(() => { if (openAt && ready) onOpened?.(); }, [openAt, ready, onOpened]);
  useEffect(() => { if (ready || failed) onReady?.(); }, [ready, failed, onReady]);

  if (editing && listed && profile.data && career.saved) {
    return (
      <div ref={fromTheTop}>
        <ProfileEditor tab={editing.tab} at={editing.at} fields={all} profile={profile.data} career={career} name={fullName} email={address} onDone={close} onClose={close}
          onReload={() => { close(); askAgain(); }} />
      </div>
    );
  }

  const said = (key: string) => {
    const field = all.find((each) => each.key === key);
    return field ? shownValue(field, details) : null;
  };
  const facts: [LucideIcon, string, string | null][] = [
    [MapPin, "City", said("current_city")], [Phone, "Mobile number", said("phone")],
    [BriefcaseBusiness, "Work experience", details.work_status === "FRESHER" ? "Fresher" : said("experience_years")],
    [Mail, "Email", address || null], [Wallet, "Salary", said("annual_salary")], [CalendarDays, "Notice period", said("notice_period")],
  ];
  const progress = profileProgress(all, details, fullName);
  const rows = (tab: ProfileTab) => rowsOf(tab, { fields: all, details, name: fullName, email: address, listed });
  const skills = listed ? rows("preferences").filter((row) => row.key === "key_skills") : [];
  const more = Boolean(career.saved?.certifications);
  const links = [
    ["basic", "Basic details"],
    ...(listed ? [["employment", "Jobs"], ["internships", "Internships"], ["projects", "Projects"], ["education", "Education"], ["skills", "Skills"]] : [["employment", "Employment details"], ["education", "Education details"]]),
    ["preferences", "About you"], ...(more ? [["more", "More"]] : []), ["reports", "Reports and learning"], ["privacy", "Privacy and account"],
  ];

  return (
    <div className="flex flex-col gap-5 font-sans text-[13px] leading-5 text-[#0A1931]">
      <Modal open={photoOpen} title="Profile photo" onClose={() => setPhotoOpen(false)} variant="student" panelClassName="max-w-[400px] !rounded-3xl !p-6">
        <ProfilePhotoCard name={fullName} embedded />
      </Modal>
      <section className="grid gap-4 rounded-[20px] border border-[#E7E0D4] bg-white p-4 lg:grid-cols-[64px_minmax(0,1fr)_240px]">
        <div className="flex justify-center">
          <button type="button" onClick={() => setPhotoOpen(true)} aria-label={photo.data?.url ? "Change profile photo" : "Upload profile photo"}
            className="relative size-16 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2] focus-visible:ring-offset-2">
            <Avatar name={fullName} src={photo.data?.url} className="!h-16 !w-16 !rounded-full border-2 border-[#5F4DB2] !bg-[#F1EAF7] !text-[22px] !text-[#5F4DB2]" />
            <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full border border-[#E7E0D4] bg-white text-[#5F4DB2] shadow-sm">
              <Pencil size={12} aria-hidden="true" />
            </span>
          </button>
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <h1 className="text-[18px] font-semibold leading-7 tracking-[-0.02em] text-[#0A1931] sm:text-[22px]">{fullName || "Your profile"}</h1>
          {(said("job_title") || said("headline")) && <p className="mt-1 text-[14px] font-medium leading-5 text-[#3A4761]">{said("job_title") || said("headline")}</p>}
          {said("company_name") && <p className="text-[13px] leading-5 text-[#5F6B80]">at {said("company_name")}</p>}
          <dl className="mt-3 grid gap-2.5 border-t border-[#F0EBDF] pt-3 text-[13px] leading-5 text-[#3A4761] empty:hidden sm:grid-cols-2">
            {facts.filter(([, , value]) => value).map(([Icon, name, value]) => (
              <div key={name} className="flex min-w-0 gap-2">
                <dt className="shrink-0"><Icon size={17} aria-hidden="true" /><span className="sr-only">{name}</span></dt>
                <dd className="min-w-0">{value}</dd>
              </div>
            ))}
          </dl>
          {profile.data?.updated_at && (
            <p className="mt-3 text-[12px] font-medium leading-4 text-[#5F6B80]">
              Updated {new Date(profile.data.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-4 self-start rounded-[16px] bg-[#F1EAF7] p-4">
          <p className="text-[15px] font-semibold leading-5 text-[#0A1931]">Keep your profile up to date</p>
          <p className="text-[13px] leading-5 text-[#5F6B80]">
            {profile.data?.resume_version_id ? "Review the details extracted from your resume and add anything missing." : "Check your details and add anything missing."}
          </p>
          <PillButton onClick={() => open("basic")} disabled={!ready} className="w-full">Edit profile details</PillButton>
        </div>
        {summaryStats && <div className="col-span-full min-w-0 border-t border-[#F0EBDF] pt-4">{summaryStats}</div>}
      </section>
      <ResumeNameNotice message={profile.data?.resume_name_notice} />
      <div className="grid gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Profile quick links" className="hidden h-fit rounded-[20px] border border-[#E7E0D4] bg-white p-4 lg:sticky lg:top-6 lg:block">
          <h2 className="mb-3 text-[15px] font-semibold leading-5">Quick links</h2>
          {links.map(([id, title]) => (
            <a key={id} href={`#profile-${id}`} className="block rounded-lg px-2 py-2 text-[13px] font-medium leading-5 text-[#3A4761] transition hover:bg-[#F7F4EC] hover:text-[#0A1931]">{title}</a>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-4">
          {failed ? (
            <div role="alert" className={`${NOTICE} flex flex-wrap items-center justify-between gap-3`}>
              Your profile details could not be loaded. Check your connection and try again.
              <button type="button" onClick={askAgain} className="min-h-11 cursor-pointer font-semibold text-[#5F4DB2] hover:text-[#4A3E8F]">Try again</button>
            </div>
          ) : !ready ? <p role="status" className={NOTICE}>Loading profile details…</p> : <>
            <ProfileSummary percent={progress.percent} missing={progress.missing} onAdd={add} />
            {career.saved ? <>
              <DetailSection id="profile-basic" title="Basic details" rows={rows("basic")} onEdit={() => open("basic")} onAdd={add} />
              <EntryCards lists={career.saved} jobRows={aboutAll(rows("employment"))} studyRows={aboutAll(rows("education"))} onEdit={(tab) => open(tab)} onAdd={add} />
              {skills.length > 0 && <DetailSection id="profile-skills" title="Skills" rows={skills} onEdit={() => add("key_skills")} onAdd={add} />}
              <DetailSection id="profile-preferences" title="About you" rows={rows("preferences").filter((row) => row.key !== "key_skills")} onEdit={() => open("preferences")} onAdd={add} />
              {more && <DetailSection id="profile-more" title="More" rows={moreRows(career.saved)} onEdit={() => open("more")} onAdd={(part) => open("more", part)} />}
            </> : PROFILE_TABS.filter(({ key }) => key !== "more").map(({ key, title }) => (
              <DetailSection key={key} id={`profile-${key}`} title={title} rows={rows(key)} onEdit={() => open(key)} onAdd={add} />
            ))}
            <ResumeFacts facts={profile.data?.professional ?? null} unchanged={profile.data?.external_resume_unchanged} listed={listed} more={more} />
          </>}
          {children}
        </div>
      </div>
      <Modal open={editing !== null && editing.tab !== "more"} variant="student" onClose={close} title={`Edit ${PROFILE_TABS.find(({ key }) => key === editing?.tab)?.title.toLowerCase()}`} panelClassName="max-w-3xl">
        {editing && editing.tab !== "more" && <div className="max-h-[75vh] overflow-y-auto p-1"><CareerForm section={editing.tab} at={editing.at} onDone={close} /></div>}
      </Modal>
    </div>
  );
}
