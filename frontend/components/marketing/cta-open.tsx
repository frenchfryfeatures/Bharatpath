"use client";

import { useState } from "react";
import Link from "@/components/marketing/marketing-link";
import { ArrowRight, BriefcaseBusiness, GraduationCap, Info, Sparkles, UserRound } from "lucide-react";
import { Swoosh } from "@/components/marketing/accent-title";
import type { Audience } from "@/lib/site";

const OPTIONS: { value: Audience; label: string; icon: typeof UserRound; next: string }[] = [
  { value: "student", label: "Candidate", icon: UserRound, next: "Create your account, confirm your email, then add or build your CV." },
  { value: "employer", label: "Employer", icon: BriefcaseBusiness, next: "Create your business account, then add your organisation." },
  { value: "college", label: "College", icon: GraduationCap, next: "Create your institution account, then set up your college." },
];

/** A rising path drawn as layered gradient ribbons: the brand idea of a
 *  path, rendered as an illustration rather than floating cards. */
function CareerBackdrop() {
  return (
    <div className="bp-signup-art" aria-hidden="true">
      <svg className="bp-signup-ribbons" viewBox="0 0 1200 600" fill="none" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="bp-rib-a" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#5f4db2" stopOpacity="0" />
            <stop offset=".45" stopColor="#5f4db2" stopOpacity=".55" />
            <stop offset="1" stopColor="#8f7ce0" stopOpacity=".15" />
          </linearGradient>
          <linearGradient id="bp-rib-b" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#cdc4ea" stopOpacity="0" />
            <stop offset=".5" stopColor="#b7a8ec" stopOpacity=".7" />
            <stop offset="1" stopColor="#e0dbf4" stopOpacity=".2" />
          </linearGradient>
          <linearGradient id="bp-rib-c" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#f4d685" stopOpacity="0" />
            <stop offset=".5" stopColor="#e8b94a" stopOpacity=".9" />
            <stop offset="1" stopColor="#f4d685" stopOpacity="0" />
          </linearGradient>
          <filter id="bp-rib-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="18" /></filter>
        </defs>
        <g transform="translate(0 80)">
        <g stroke="#5f4db2" strokeOpacity=".06">
          {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M-60 ${560 - i * 26}C${200 + i * 8} ${530 - i * 26} 350 ${500 - i * 30} ${470 + i * 6} ${390 - i * 28}S${700 + i * 10} ${100 - i * 20} 1260 ${10 - i * 18}`} />)}
        </g>
        <path d="M-60 640C180 600 330 560 470 440S700 150 1260 70V150C760 210 640 400 520 500S220 640 -60 700Z" fill="url(#bp-rib-a)" filter="url(#bp-rib-blur)" opacity=".55" />
        <path d="M-60 650C200 610 350 575 490 455S720 170 1260 95V125C750 190 640 380 515 485S230 640 -60 680Z" fill="url(#bp-rib-b)" />
        <path d="M-60 600C220 575 360 540 480 420S700 120 1260 40V62C730 130 620 330 500 440S240 590 -60 625Z" fill="url(#bp-rib-a)" />
        <path d="M-60 676C230 640 380 600 520 480S760 210 1260 128" stroke="url(#bp-rib-c)" strokeWidth="1.6" />
        </g>
      </svg>
    </div>
  );
}

/** Shared closing signup panel across the public marketing pages. */
export function CtaOpen({ title = "Start on your path today", defaultAudience = "student" }: { title?: string; defaultAudience?: Audience }) {
  const [choice, setChoice] = useState(Math.max(0, OPTIONS.findIndex(option => option.value === defaultAudience)));
  const opt = OPTIONS[choice];
  const words = title.split(" ");
  const emphasis = words.pop();
  const badge = defaultAudience === "employer" ? "Your Team, Our Priority" : defaultAudience === "college" ? "Your Students, Our Priority" : "Your Career, Our Priority";
  return (
    <section aria-labelledby="cta-heading" className="shell py-10 sm:py-14">
      <div className="bp-signup-panel">
        <CareerBackdrop />
        <div className="bp-signup-copy">
          <p className="bp-signup-badge"><Sparkles size={19} aria-hidden="true" />{badge}</p>
          <h2 id="cta-heading">{title === "Start on your path today" ? <><span>Start on your</span><span>path <span className="bp-accent">today<Swoosh /></span></span></> : <>{words.join(" ")} <span className="bp-accent">{emphasis}<Swoosh /></span></>}</h2>
          <p className="bp-signup-lead">One account per person. Candidates, employers and colleges each get their own sign-in and their own space.</p>
        </div>
        <div className="bp-signup-card">
          <h3>Create your account</h3>
          <p className="bp-signup-question">Who are you signing up as?</p>
          <div className="bp-signup-options" role="radiogroup" aria-label="Account type" onKeyDown={event => {
            const offset = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
            if (!offset) return;
            event.preventDefault();
            const next = (choice + offset + OPTIONS.length) % OPTIONS.length;
            setChoice(next);
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
          }}>
            {OPTIONS.map(({ icon: Icon, ...option }, index) => (
              <button key={option.value} type="button" role="radio" aria-checked={choice === index} tabIndex={choice === index ? 0 : -1} onClick={() => setChoice(index)} className={`bp-signup-option ${choice === index ? "is-selected" : ""}`}>
                <Icon aria-hidden="true" strokeWidth={1.6} />{option.label}
              </button>
            ))}
          </div>
          <p className="bp-signup-hint" aria-live="polite"><Info size={17} aria-hidden="true" /><span>{opt.next}</span></p>
          <Link href={`/signup/${opt.value}`} className="bp-signup-continue">Continue as {opt.label}<ArrowRight size={21} aria-hidden="true" /></Link>
          <p className="bp-signup-login">Already have an account? <Link href={`/login?as=${opt.value}`}>Sign in</Link></p>
        </div>
      </div>
    </section>
  );
}
