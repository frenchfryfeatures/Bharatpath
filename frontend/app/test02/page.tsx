import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/marketing/marketing-link";
import { Test02Shell } from "@/components/test02/site-shell";

import {
  BadgeCheck,
  BookOpen,
  EyeOff,
  FileText,
  GraduationCap,
  Hand,
  MapPin,
  MessagesSquare,
  Mic,
  SquareKanban,
  type LucideIcon,
} from "lucide-react";

import { INDIAN_PHOTOS as P } from "@/content/indian-marketing-photos";

import s from "./test02.module.css";

/*
 * /test02 — /test01's layout in the home page's colours (purple, gold, ink, lavender).
 * /test01 — a layout experiment. Section order, proportions and type scale
 * are measured from a consultancy home page (Squarespace, Montserrat, teal +
 * lime) at 1568px and scaled with the viewport the same way. All words,
 * photographs, icons and shapes are BharatPath's own or drawn here.
 * Nothing on the main site links to it.
 */

export const metadata: Metadata = {
  title: "Test 02",
  robots: { index: false, follow: false },
};

// College students in Jaipur, followed by the team-office photo supplied by BharatPath.
const HERO_PHOTOS = [
  { ...P.studentHero, position: "50% 50%" },
  {
    src: "/images/marketing/test01/hero-team-office.webp",
    alt: "Colleagues working on laptops at shared desks in a bright, modern office",
    position: "60% 55%",
  },
];

const INDUSTRIES = [
  { name: "Technology", photo: "industryTechnology", position: "50% 50%" },
  { name: "Manufacturing", photo: "industryManufacturing", position: "50% 35%" },
  { name: "Healthcare", photo: "industryHealthcare", position: "50% 30%" },
  { name: "Retail", photo: "industryRetail", position: "50% 44%" },
  { name: "Logistics", photo: "industryLogistics", position: "50% 50%" },
  { name: "Hospitality", photo: "industryHospitality", position: "50% 50%" },
  { name: "Construction", photo: "industryConstruction", position: "60% 40%" },
  { name: "Education", photo: "industryEducation", position: "50% 35%" },
  { name: "Accounts", photo: "industryAccounts", position: "50% 50%" },
  { name: "Automotive", photo: "industryAutomotiveRepair", position: "50% 27%" },
  { name: "Food", photo: "industryFood", position: "50% 50%" },
  { name: "Marketing", photo: "industryMarketing", position: "50% 50%" },
];

const COMMITMENTS = [
  { label: "Verified Employers", icon: BadgeCheck },
  { label: "Masked Until Reveal", icon: EyeOff },
  { label: "Consent First", icon: Hand },
  { label: "Made in India", icon: MapPin },
] as const;

const SERVICES = [
  {
    title: "Resume-Based Scoring",
    body: "Your CV is read once, you confirm what we found, and only then is a score attached that every employer reads the same way.",
    icon: "branch",
  },
  {
    title: "Masked Search",
    body: "Employers search by skills, band and city. Contact details stay hidden until a verified employer chooses to reveal them.",
    icon: "ring",
  },
  {
    title: "Campus Placement",
    body: "Colleges link students with a code, follow placements in aggregate, and see individuals only with their consent.",
    icon: "grid",
  },
  {
    title: "Interview Practice",
    body: "AI-led mock interviews in your own language, with written feedback on what went well and what to work on next.",
    icon: "cross",
  },
] as const;

const SOLUTIONS: { mark: string; icon: LucideIcon; tag: string; body: string }[] = [
  {
    mark: "Builder",
    icon: FileText,
    tag: "PROFESSIONAL RESUME BUILDER",
    body: "Thirteen professional layouts, your choice of font and colour, an optional photo, a live preview and a print-ready PDF. Start from the CV you already have or from your onboarding answers, and push it to your profile when it is ready.",
  },
  {
    mark: "Ask",
    icon: MessagesSquare,
    tag: "JOB-SEARCH ASSISTANT",
    body: "A chat that finds jobs that fit, opens them, and reports on your applications. It never applies on your behalf: you confirm every application yourself.",
  },
  {
    mark: "Pipeline",
    icon: SquareKanban,
    tag: "END-TO-END HIRING PIPELINE",
    body: "Post a job, shortlist, message candidates and move each application stage by stage, with a dashboard that shows what needs attention today.",
  },
  {
    mark: "Campus",
    icon: GraduationCap,
    tag: "PLACEMENT ANALYTICS FOR COLLEGES",
    body: "Outcomes across your cohort by department and band, with privacy floors built in so that no number points to one student.",
  },
  {
    mark: "Interview",
    icon: Mic,
    tag: "MOCK INTERVIEWS IN NINE LANGUAGES",
    body: "Questions written fresh for each session and read aloud, answers recorded and transcribed, and a report that names strengths and focus areas.",
  },
  {
    mark: "Learn",
    icon: BookOpen,
    tag: "COURSES & SKILL BADGES",
    body: "Short courses that build real skills, with badges employers can see on your profile once you finish.",
  },
];

function ServiceIcon({ kind }: { kind: (typeof SERVICES)[number]["icon"] }) {
  const primary = "var(--test02-primary)";
  const lime = "#f4d685";
  const node = (cx: number, cy: number, fill = primary) => (
    <circle cx={cx} cy={cy} r={9} fill={fill} stroke={primary} strokeWidth={4} />
  );
  return (
    <svg viewBox="0 0 236 290" className={s.serviceIcon} aria-hidden>
      <g transform="translate(18 45)">
        {kind === "branch" && (
          <g stroke={lime} strokeWidth={4} fill="none">
            <path d="M20 110 H100 L170 40 M100 110 L170 180 M100 110 V20" />
            {node(20, 110, "#fff")}
            {node(100, 110)}
            {node(170, 40, lime)}
            {node(170, 180)}
            {node(100, 20, "#fff")}
          </g>
        )}
        {kind === "ring" && (
          <g stroke={primary} strokeWidth={4} fill="none">
            <ellipse cx={100} cy={60} rx={70} ry={18} stroke={lime} />
            <ellipse cx={100} cy={88} rx={70} ry={18} />
            <path d="M100 106 V150 M30 160 H170" stroke={lime} />
            {node(30, 160)}
            {node(100, 160, lime)}
            {node(170, 160)}
          </g>
        )}
        {kind === "grid" && (
          <g stroke={primary} strokeWidth={4} fill="none">
            <path d="M30 40 H170 V180 H30 Z M100 40 V180 M30 110 H170" stroke={lime} />
            {node(30, 40)}
            {node(100, 40, "#fff")}
            {node(170, 40)}
            {node(30, 110, lime)}
            {node(100, 110)}
            {node(170, 110, lime)}
            {node(30, 180)}
            {node(100, 180, "#fff")}
            {node(170, 180)}
          </g>
        )}
        {kind === "cross" && (
          <g stroke={primary} strokeWidth={4} fill="none">
            <path d="M20 110 H180 M100 30 V190" stroke={lime} />
            {node(20, 110, "#fff")}
            {node(180, 110)}
            {node(100, 30)}
            {node(100, 190, "#fff")}
            <rect x={80} y={90} width={40} height={40} fill={lime} stroke={primary} />
          </g>
        )}
      </g>
    </svg>
  );
}

export default function Test02Page() {
  return (
    <Test02Shell home>

        {/* 1. Hero — 1001px at 1568 */}
        <section className={`${s.section} ${s.hero}`}>
          <div className={s.heroText}>
            <h1 className={s.h2}>Building India&apos;s careers through skills and trust</h1>
            <p className={s.lead}>
              We help candidates, employers and colleges find each other on merit, with a resume-based score that is
              fair, consistent, and private by design.
            </p>
            <Link href="/students" className={`${s.btn} ${s.btnTall}`}>
              Learn more
            </Link>
          </div>
          <div className={s.heroMedia}>
            <div className={s.heroCircle}>
              {HERO_PHOTOS.map((p, i) => (
                <Image
                  key={p.src}
                  src={p.src}
                  alt={p.alt}
                  fill
                  sizes="(max-width: 767px) 90vw, 44vw"
                  priority={i === 0}
                  className={`${s.grey} ${s.slide}`}
                  style={{ animationDelay: `${i * 6 - 0.75}s`, objectPosition: p.position }}
                />
              ))}
            </div>
          </div>
        </section>

        {/* 2. Industries marquee — 271px */}
        <section className={`${s.section} ${s.clients}`}>
          <h4 className={s.eyebrow}>Industries we hire for</h4>
          <div className={s.marquee}>
            <div className={s.marqueeTrack}>
              {[...INDUSTRIES, ...INDUSTRIES].map(({ name, photo, position }, i) => (
                <div key={i} className={s.industryCard} aria-hidden={i >= INDUSTRIES.length}>
                  <Image
                    src={`/images/marketing/${photo}.webp`}
                    alt=""
                    width={235}
                    height={112}
                    sizes="(max-width: 1156px) 170px, (max-width: 1600px) 14.7vw, 235px"
                    className={s.industryPhoto}
                    style={{ objectPosition: position }}
                  />
                  <span className={s.industryCaption}>{name}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3. Commitments — 297px */}
        <section className={`${s.section} ${s.credentials}`}>
          <h4 className={s.eyebrow}>Our commitments</h4>
          <ul className={s.badgeRow} role="list">
            {COMMITMENTS.map(({ label, icon: Icon }) => (
              <li key={label} className={s.badge}>
                <span className={s.badgeMedallion}>
                  <Icon size={21} strokeWidth={1.75} aria-hidden="true" />
                </span>
                {label}
              </li>
            ))}
          </ul>
        </section>

        {/* 4. Who we are — 766px */}
        <section className={`${s.section} ${s.who}`}>
          <div className={s.whoCircle}>
            <Image
              src={P.test01Office.src}
              alt={P.test01Office.alt}
              fill
              sizes="(max-width: 767px) 90vw, 37vw"
              className={s.grey}
            />
          </div>
          <div className={s.whoText}>
            <h2 className={`${s.h2} ${s.upper}`}>Who we are</h2>
            <p>
              BharatPath is a hiring marketplace made in India, for the way India works: from a technician in Jaipur to
              a graduate in Bengaluru, from a five-person shop to an enterprise hiring hundreds.
            </p>
            <p>
              We read resumes carefully, show candidates exactly what we found before anything is scored, keep contact
              details private until an employer is verified, and give colleges an honest view of where their students
              land.
            </p>
            <Link href="/about" className={s.btn}>
              Meet us
            </Link>
          </div>
        </section>

        {/* 5. Vision — 351px */}
        <section className={`${s.section} ${s.vision}`}>
          <h4 className={`${s.eyebrow} ${s.white}`}>Our vision</h4>
          <h2 className={`${s.h2} ${s.white} ${s.visionTitle}`}>
            An India where every career is built on skills, not backgrounds
          </h2>
        </section>

        {/* 6. Services — 1068px */}
        <section className={`${s.section} ${s.services}`}>
          <h2 className={`${s.h2} ${s.upper}`}>Our services</h2>
          <p className={s.sectionLead}>
            One platform for the whole journey: getting a CV right, being found by the right employer, and hiring or
            placing people with confidence.
          </p>
          <div className={s.serviceGrid}>
            {SERVICES.map((svc) => (
              <article key={svc.title}>
                <ServiceIcon kind={svc.icon} />
                <h3 className={s.h3}>{svc.title}</h3>
                <p>{svc.body}</p>
              </article>
            ))}
          </div>
          <div className={s.center}>
            <Link href="/employers" className={s.btn}>
              Learn more
            </Link>
          </div>
        </section>

        {/* 7. Photo CTA — 523px */}
        <section className={`${s.section} ${s.cta}`}>
          <Image
            src={P.test01Skyline.src}
            alt=""
            fill
            sizes="100vw"
            className={`${s.grey} ${s.bgImage}`}
            style={{ objectPosition: P.test01Skyline.position }}
          />
          <div className={s.ctaShade} aria-hidden />
          <div className={s.ctaInner}>
            <h2 className={`${s.h2} ${s.white} ${s.ctaTitle}`}>
              Better Resumes.
              <br />
              Better Hires.
            </h2>
            <h4 className={`${s.eyebrow} ${s.white} ${s.ctaEyebrow}`}>We are ready to start today, are you?</h4>
            <Link href="/contact" className={s.btn}>
              Contact us
            </Link>
          </div>
        </section>

        {/* 8. Solutions — 1766px */}
        <section className={`${s.section} ${s.solutions}`}>
          <h2 className={`${s.h2} ${s.upper}`}>Our solutions</h2>
          <p className={s.sectionLead}>
            Ready-made tools for every side of the marketplace, each one built around privacy and a fair chance.
          </p>
          <div className={s.solutionList}>
            {SOLUTIONS.map((sol) => (
              <article key={sol.tag} className={s.solution}>
                <div className={s.solutionMark}>
                  <span className={s.solutionIcon} aria-hidden>
                    <sol.icon strokeWidth={2} />
                  </span>
                  <span>{sol.mark}</span>
                </div>
                <div>
                  <p className={s.solutionTag}>
                    <strong>{sol.tag}</strong>
                  </p>
                  <p>{sol.body}</p>
                </div>
              </article>
            ))}
          </div>
          <div className={s.center}>
            <Link href="/students" className={s.btn}>
              Learn more about our tools
            </Link>
          </div>
        </section>

        {/* 9. Insights — 451px */}
        <section className={`${s.section} ${s.insights}`}>
          <h2 className={`${s.h2} ${s.lime}`}>Insights</h2>
          <p>
            Hiring trends across Indian cities and industries, practical advice for candidates and placement cells, and
            what is new at BharatPath.
          </p>
          <h4 className={`${s.eyebrow} ${s.gold}`}>Stay up to date!</h4>
          <Link href="/jobs" className={s.btn}>
            Take a look
          </Link>
        </section>

        {/* 10. Photo with circle — 579px */}
        <section className={`${s.section} ${s.closing}`}>
          <Image
            src={P.test01Campus.src}
            alt={P.test01Campus.alt}
            fill
            sizes="100vw"
            className={`${s.grey} ${s.bgImage}`}
          />
          <div className={s.closingCircle}>
            <h3 className={`${s.h3} ${s.white}`}>Your trusted hiring partner, from campus to career</h3>
            <Link href="/contact" className={`${s.btn} ${s.btnShort}`}>
              Contact us
            </Link>
          </div>
        </section>

    </Test02Shell>
  );
}
