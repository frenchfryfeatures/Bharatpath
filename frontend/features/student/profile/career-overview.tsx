"use client";
import { ResumeNameNotice } from "@/features/student/components/resume-name-notice";
import Link from "next/link";
import { describeFact } from "./career-api";
import { useRef, useState, type ReactNode } from "react";

import {
  BriefcaseBusiness,
  ChevronDown,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Wallet,
  CalendarDays,
} from "lucide-react";
import {
  useGetCareerIdentityQuery,
  useGetCareerFieldsQuery,
  useGetCareerProfileQuery,

  careerFieldRequired,
  visibleCareerField,
} from "./career-api";
import { profileValueText } from "./profile-display";
import { CareerForm, type CareerEditSection } from "./career-form";

import { Modal } from "@/components/ui/modal";
import { PillButton } from "@/features/student/components";
import { Avatar } from "@/components/ui";
import { useGetProfileImageQuery } from "@/store/api/profile-image-api";
import { ProfilePhotoCard } from "@/components/profile-image/profile-photo-card";
import { formatSalaryLpaFromRupees, isProfileSalary, profileFieldLabel } from "../salary";

const groups = [
  { id: "headline", title: "Profile headline" },
  { id: "employment", title: "Employment" },
  { id: "education", title: "Education" },
  { id: "preferences", title: "Career preferences" },
  { id: "basic", title: "Basic details" },
];
const editableSections = ["basic", "employment", "education", "preferences"] as const;
const quickLinks = [
  ...groups,
  { id: "reports", title: "Reports and learning" },
  { id: "privacy", title: "Privacy and account" },
];
export function CareerOverview({
  fullName,
  email,
  summaryStats,
  children,
}: {
  fullName: string;
  email: string;
  summaryStats?: ReactNode;
  children?: ReactNode;
}) {
  const profile = useGetCareerProfileQuery();
  const photo = useGetProfileImageQuery("photo");
  const [photoEditorOpen, setPhotoEditorOpen] = useState(false);
  const account = useGetCareerIdentityQuery();
  const fields = useGetCareerFieldsQuery();
  const [editingSection, setEditingSection] = useState<CareerEditSection | null>(null);
  const editScrollTop = useRef<number | null>(null);

  const openEditor = (section: CareerEditSection) => {
    editScrollTop.current = document.querySelector<HTMLElement>("main.bp-scrollbar")?.scrollTop ?? null;
    setEditingSection(section);
  };
  const closeEditor = () => {
    setEditingSection(null);
    requestAnimationFrame(() => {
      const scrollContainer = document.querySelector<HTMLElement>("main.bp-scrollbar");
      if (scrollContainer && editScrollTop.current !== null) {
        scrollContainer.scrollTop = editScrollTop.current;
      }
      editScrollTop.current = null;
    });
  };
  const details = profile.data?.details ?? {};
  // Mandatory, applicable fields only (2026-11-23): optional fields and ones
  // that do not apply (a fresher's employer) can never hold this below 100%.
  const mandatory =
    fields.data?.filter(
      (field) => visibleCareerField(field, details) && careerFieldRequired(field, details),
    ) ?? [];
  const added = mandatory.filter((field) => {
    const value = details[field.key];
    return Array.isArray(value)
      ? value.length
      : value !== null && value !== undefined && value !== "";
  }).length;
  const completion = mandatory.length
    ? Math.round((added / mandatory.length) * 100)
    : 0;

  return (
    <div className="flex flex-col gap-5 font-sans text-[13px] leading-5 text-[#0A1931]">
      <Modal
        open={photoEditorOpen}
        title="Profile photo"
        onClose={() => setPhotoEditorOpen(false)}
        variant="student"
        panelClassName="max-w-[400px] !rounded-3xl !p-6"
      >
        <ProfilePhotoCard name={fullName} embedded />
      </Modal>
      <section className="grid gap-4 rounded-[20px] border border-[#E7E0D4] bg-white p-4 lg:grid-cols-[64px_minmax(0,1fr)_240px]">
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setPhotoEditorOpen(true)}
            aria-label={photo.data?.url ? "Change profile photo" : "Upload profile photo"}
            className="relative cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2] focus-visible:ring-offset-2"
          >
            <Avatar
              name={fullName}
              src={photo.data?.url}
              className="!h-16 !w-16 !rounded-full border-2 border-[#5F4DB2] !bg-[#F1EAF7] !text-[22px] !text-[#5F4DB2]"
            />
            <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full border border-[#E7E0D4] bg-white text-[#5F4DB2] shadow-sm">
              <Pencil size={12} aria-hidden="true" />
            </span>
          </button>
          <span className="text-center text-[10px] font-semibold leading-4 text-[#5F6B80]">
            {profile.data ? `${completion}% details added` : "Profile details"}
          </span>
        </div>
        <div>
          <h1 className="text-[18px] font-semibold leading-7 tracking-[-0.02em] text-[#0A1931] sm:text-[22px]">
            {fullName || "Your profile"}
          </h1>
          <p className="mt-1 text-[14px] font-medium leading-5 text-[#3A4761]">
            {String(
              details.job_title ||
                details.headline ||
                "N/A",
            )}
          </p>
          {details.company_name && (
            <p className="text-[13px] leading-5 text-[#5F6B80]">
              at {String(details.company_name)}
            </p>
          )}
          <div className="mt-3 grid gap-2.5 border-t border-[#F0EBDF] pt-3 text-[13px] leading-5 text-[#3A4761] sm:grid-cols-2">
            <p className="flex gap-2">
              <MapPin size={17} />
              {String(details.current_city || "N/A")}
            </p>
            <p className="flex gap-2">
              <Phone size={17} />
              {String(details.phone || "N/A")}
            </p>
            <p className="flex gap-2">
              <BriefcaseBusiness size={17} />
              {details.work_status === "FRESHER"
                ? "Fresher"
                : details.work_status === "EXPERIENCED"
                  ? `${details.experience_years ?? "N/A"} years ${details.experience_months ?? "N/A"} months`
                  : "N/A"}
            </p>
            <p className="flex min-w-0 items-center gap-2">
              <Mail size={17} className="shrink-0" />
              <span className="truncate">{email || account.data?.email || "N/A"}</span>
            </p>
            <p className="flex gap-2">
              <Wallet size={17} />
              {profileValueText(details.annual_salary) === "N/A" ? "N/A" : formatSalaryLpaFromRupees(details.annual_salary, details.annual_salary_currency)}
            </p>
            <p className="flex gap-2">
              <CalendarDays size={17} />
              {profileValueText(details.notice_period, fields.data?.find(field => field.key === "notice_period")?.options)}
            </p>
          </div>
          {profile.data?.updated_at && (
            <p className="mt-3 text-[11px] font-medium leading-4 text-[#7B8495]">
              Updated{" "}
              {new Date(profile.data.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-4 self-start rounded-[16px] bg-[#F1EAF7] p-4">
          <p className="text-[15px] font-semibold leading-5 text-[#0A1931]">
            Keep your profile up to date
          </p>
          <p className="text-[13px] leading-5 text-[#5F6B80]">
            Review the details extracted from your resume and add anything
            missing.
          </p>
          <PillButton onClick={() => openEditor("all")} className="w-full">
            Edit profile details
          </PillButton>
        </div>
        {summaryStats && <div className="col-span-full min-w-0 border-t border-[#F0EBDF] pt-4">{summaryStats}</div>}
      </section>
      <ResumeNameNotice message={profile.data?.resume_name_notice} />
      {profile.data?.external_resume_unchanged && <p className="rounded-xl bg-amber-50 p-4 text-sm">
        Your profile is updated. Your uploaded file stays as it was. Keep it, <Link className="underline" href="/student/profile/resume">upload a replacement</Link> or <Link className="underline" href="/student/profile/resume/edit?from=resume-details">build a new PDF from your profile</Link>.
      </p>}
      {profile.data && <section className="rounded-[20px] border border-[#E7E0D4] bg-white p-4 text-[13px] leading-5 text-[#3A4761]">
        <h2 className="mb-2 text-[15px] font-semibold leading-5 text-[#0A1931]">Professional details</h2>
        {Object.entries(profile.data.professional ?? {}).filter(([key,value])=>!["full_name","location","headline","skills","contacts"].includes(key) && (Array.isArray(value)?value.length:value)).map(([key,value])=>
          <details key={key} className="group break-words border-b border-[#F0EBDF] py-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium text-[#0A1931] [&::-webkit-details-marker]:hidden">
              <span className="first-letter:uppercase">{key.replaceAll("_"," ")}</span>
              <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[#5F6B80] transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-2">{describeFact(value)}</p>
          </details>)}
        {!profile.data.professional?.languages?.length && <p className="py-1">
          Your languages are kept on your resume.{" "}
          <Link href="/student/profile/resume/edit?from=resume-details&section=languages" className="font-semibold text-[#5F4DB2] underline underline-offset-2">See or add languages</Link>
        </p>}
        {profile.data.professional && <Link href="/student/profile/resume/edit?from=resume-details" className="mt-3 inline-block font-semibold text-[#5F4DB2] underline underline-offset-2">Edit shared details in the resume builder</Link>}
      </section>}
      {profile.isError && (
        <p
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#E7E0D4] bg-[#F7F4EC] px-4 py-3 text-[13px] leading-5 text-[#5F6B80]"
        >
          Your saved career details are temporarily unavailable.
          <button
            type="button"
            onClick={() => {
              void profile.refetch();
              void fields.refetch();
            }}
            className="font-semibold text-[#5F4DB2] hover:text-[#4A3E8F]"
          >
            Try again
          </button>
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav
          aria-label="Profile quick links"
          className="hidden h-fit rounded-[20px] border border-[#E7E0D4] bg-white p-4 lg:sticky lg:top-24 lg:block"
        >
          <h2 className="mb-3 text-[15px] font-semibold leading-5">
            Quick links
          </h2>
          {quickLinks.map((group) => (
            <a
              key={group.id}
              href={`#profile-${group.id}`}
              className="block rounded-lg px-2 py-2.5 text-[13px] font-medium leading-5 text-[#3A4761] transition hover:bg-[#F7F4EC] hover:text-[#0A1931]"
            >
              {group.title}
            </a>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-4">
          {groups.map((group) => (
            <section
              key={group.id}
              id={`profile-${group.id}`}
              className="scroll-mt-24 rounded-[20px] border border-[#E7E0D4] bg-white p-4"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[15px] font-semibold leading-5 text-[#0A1931]">
                  {group.title}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    openEditor(group.id as CareerEditSection);
                  }}
                  aria-label={`Edit ${group.title}`}
                  className="grid h-9 w-9 place-items-center rounded-xl border border-[#E7E0D4] text-[#5F4DB2] transition hover:bg-[#F1EAF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5F4DB2]/30"
                >
                  <Pencil size={17} />
                </button>
              </div>
              {group.id === "headline" ? (
                <p className="text-[13px] leading-5 text-[#3A4761]">
                  {profileValueText(details.headline)}
                </p>
              ) : (
                <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                  {fields.data
                    ?.filter(
                      (field) =>
                        field.section === group.id &&
                        field.key !== "headline" && field.key !== "specialization_name",
                    )
                    .map((field) => {
                      const value = details[field.key];
                      const text = profileValueText(value, field.options);
                      return (
                        <div key={field.key}>
                          <dt className="text-[11px] font-medium leading-4 text-[#7B8495]">
                            {profileFieldLabel(field.key, field.label, details)}

                          </dt>
                          <dd className="mt-1 text-[14px] font-medium leading-5 text-[#0A1931]">
                            {isProfileSalary(field.key) && text !== "N/A" ? formatSalaryLpaFromRupees(value, details[field.key === "annual_salary" ? "annual_salary_currency" : "preferred_salary_currency"]) : text}
                          </dd>
                        </div>
                      );
                    })}
                </dl>
              )}
            </section>
          ))}
          {children}
        </div>
      </div>
      {editingSection !== null && (
        <Modal
          open
          variant="student"
          onClose={closeEditor}
          title={editingSection === "all" ? "Edit profile details" : `Edit ${groups.find((group) => group.id === editingSection)?.title.toLowerCase()}`}
          panelClassName="max-w-3xl"
        >
          <div className="max-h-[75vh] overflow-y-auto p-1">
            <CareerForm
              key={editingSection}
              editing
              editSection={editingSection}
              initialSection={editingSection === "headline" ? 3 : Math.max(0, editableSections.indexOf(editingSection as (typeof editableSections)[number]))}
              onDone={closeEditor}
              onBack={closeEditor}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
