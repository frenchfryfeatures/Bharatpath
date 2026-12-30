"use client";

/** The first page of a template, drawn by the server from a made-up person. Never the saved draft. */
import { useEffect, useEffectEvent, useState } from "react";
import { Loader2 } from "lucide-react";

import { usePreviewBuilderMutation, type BuilderDraft, type BuilderPreview, type BuilderTemplateKey } from "@/store/student";

const EXAMPLE = {
  full_name: "Priya Sharma", headline: "Product Designer", location: "Bengaluru, India",
  summary: "Thoughtful designer turning complex challenges into clear, useful experiences.",
  contacts: { email: "priya@example.com", phone: "+91 90000 00000", website: "example.com" },
  experience: [
    {
      job_title: "Product Designer", company: "Studio North", start_date: "2022-06", is_current: true,
      description: "Designed accessible mobile experiences and worked closely with product and engineering teams.",
      highlights: ["Improved the onboarding experience", "Built a consistent design system"],
    },
    { job_title: "Design Intern", company: "Design Collective", start_date: "2021-06", end_date: "2022-04", description: "Research, prototyping and usability testing." },
  ],
  education: [{ qualification: "Bachelor of Design", institution: "National Design Institute", start_date: "2017", end_date: "2021", field_of_study: "Communication Design" }],
  skills: ["Product design", "User research", "Figma", "Prototyping"],
  projects: [{ name: "Community Connect", description: "A mobile experience helping local communities share useful resources.", technologies: ["Research", "Interaction design"] }],
  languages: [{ name: "English", proficiency: "Fluent" }, { name: "Hindi", proficiency: "Native" }],
} as unknown as BuilderDraft["content"];

/** The server draws a few at a time, so the resume on the page is not kept waiting. */
const AT_ONCE = 3;
let drawing = 0;
const waiting: (() => void)[] = [];
const kept = new Map<string, Promise<string>>();

async function inTurn<T>(first: boolean, work: () => Promise<T>): Promise<T> {
  if (drawing >= AT_ONCE) await new Promise<void>((go) => { if (first) waiting.unshift(go); else waiting.push(go); });
  else drawing += 1;
  try {
    return await work();
  } finally {
    // Its place goes to the next one, or is free again.
    const next = waiting.shift();
    if (next) next();
    else drawing -= 1;
  }
}

export function pageOf(key: string, version: string, first: boolean, draw: () => Promise<BuilderPreview>): Promise<string> {
  const id = `${version}:${key}`;
  const known = kept.get(id);
  if (known) return known;
  const page = inTurn(first, draw).then(({ pages, mime }) => {
    if (!pages[0]) throw new Error("No preview");
    return `data:${mime};base64,${pages[0]}`;
  });
  kept.set(id, page);
  page.catch(() => kept.delete(id));
  return page;
}

export function TemplatePreview({ templateKey, name, version, first }: { templateKey: BuilderTemplateKey; name: string; version: string; /** The chosen one is drawn before the others. */ first: boolean }) {
  const [preview] = usePreviewBuilderMutation();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const ask = useEffectEvent(() => pageOf(templateKey, version, first || tries > 0,
    () => preview({ template_key: templateKey, content: EXAMPLE, __suppressSuccessFeedback: true }).unwrap()));

  useEffect(() => {
    let here = true;
    ask().then((page) => { if (here) setSrc(page); }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [templateKey, version, tries]);

  return (
    <span className="relative grid aspect-[210/297] w-full place-items-center overflow-hidden rounded-md bg-white">
      {src
        // eslint-disable-next-line @next/next/no-img-element -- the bytes are already here.
        ? <img src={src} alt="" className="size-full object-contain object-top" />
        : failed
          ? <button type="button" aria-label={`Retry the preview of ${name}`} onClick={() => { setFailed(false); setTries((times) => times + 1); }}
              className="min-h-11 cursor-pointer px-2 text-[12px] leading-[17px] text-[#5F6B80] underline underline-offset-2">Retry preview</button>
          : <Loader2 size={20} aria-hidden="true" className="animate-spin text-[#5F4DB2] motion-reduce:animate-none" />}
    </span>
  );
}
