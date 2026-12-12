import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Montserrat } from "next/font/google";

import { BookOpen, FileText, GraduationCap, MessagesSquare, Mic, SquareKanban, type LucideIcon } from "lucide-react";

import { BrandIcon } from "@/components/common/brand-icon";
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

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Test 02",
  robots: { index: false, follow: false },
};

const NAV = [
  { label: "Home", href: "/test02", active: true },
  { label: "Students", href: "/students" },
  { label: "Employers", href: "/employers" },
  { label: "Colleges", href: "/colleges" },
  { label: "Jobs", href: "/jobs" },
  { label: "Government Jobs", href: "/government-jobs" },
  { label: "About", href: "/about" },
  { label: "FAQ", href: "/faq" },
  { label: "Contact", href: "/contact" },
];

// College students at work together (Jaipur, public/images/marketing/india/sources.json), then two
// photos supplied by the BharatPath team on 2026-11-26 (public/images/marketing/test01/).
const HERO_PHOTOS = [
  { ...P.studentHero, position: "50% 50%" },
  {
    src: "/images/marketing/test01/hero-meeting-room.webp",
    alt: "A team in a glass-walled meeting room following a presentation on a wall screen",
    position: "50% 30%",
  },
  {
    src: "/images/marketing/test01/hero-team-office.webp",
    alt: "Colleagues working on laptops at shared desks in a bright, modern office",
    position: "60% 55%",
  },
];

const INDUSTRIES = [
  "Technology",
  "Manufacturing",
  "Healthcare",
  "Retail",
  "Logistics",
  "Hospitality",
  "Construction",
  "Education",
  "Accounts",
  "Automotive",
  "Food",
  "Marketing",
];

const COMMITMENTS = [
  { line1: "Verified", line2: "Employers", glyph: "check" },
  { line1: "Masked", line2: "Until Reveal", glyph: "eye" },
  { line1: "Consent", line2: "First", glyph: "hand" },
  { line1: "Made in", line2: "India", glyph: "pin" },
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

function CommitmentBadge({ glyph, line1, line2 }: (typeof COMMITMENTS)[number]) {
  return (
    <svg viewBox="0 0 113 128" className={s.badge} role="img" aria-label={`${line1} ${line2}`}>
      <rect x={1.5} y={1.5} width={110} height={125} rx={10} fill="#fff" stroke="#cdc4ea" strokeWidth={2} />
      <circle cx={56.5} cy={46} r={26} fill="var(--test02-primary)" />
      <g stroke="#f4d685" strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round">
        {glyph === "check" && <path d="M44 46 L53 55 L70 37" />}
        {glyph === "eye" && (
          <>
            <path d="M40 46 Q56.5 30 73 46 Q56.5 62 40 46 Z" />
            <circle cx={56.5} cy={46} r={4} fill="#f4d685" />
          </>
        )}
        {glyph === "hand" && <path d="M46 52 V38 M52 50 V34 M58 50 V35 M64 52 V40 M46 52 Q48 62 56 62 Q66 62 66 50" />}
        {glyph === "pin" && (
          <>
            <path d="M56.5 64 Q42 48 44 40 A12.5 12.5 0 0 1 69 40 Q71 48 56.5 64 Z" />
            <circle cx={56.5} cy={41} r={3.5} fill="#f4d685" />
          </>
        )}
      </g>
      <text x={56.5} y={93} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0a1931">
        {line1}
      </text>
      <text x={56.5} y={108} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0a1931">
        {line2}
      </text>
    </svg>
  );
}

/** Our own cut-out: a few joined circles in the section colour over the photo's lower-left. */
function HeroCutout() {
  return (
    <svg viewBox="0 0 779 687" className={s.heroCutout} aria-hidden preserveAspectRatio="none">
      <g fill="#f6f3fd">
        <circle cx={18} cy={450} r={64} />
        <circle cx={142} cy={515} r={58} />
        <circle cx={60} cy={640} r={70} />
        <circle cx={232} cy={662} r={52} />
        <path d="M18 450 L142 515 L60 640 L232 662 L232 700 L-10 700 L-10 420 Z" />
        <rect x={-10} y={0} width={12} height={700} />
      </g>
    </svg>
  );
}

/** Our own line pattern for the left edge of "Who we are". */
function NodeEdge() {
  return (
    <svg viewBox="0 0 346 763" className={s.nodeEdge} aria-hidden preserveAspectRatio="xMinYMid slice">
      <g stroke="#ffffff" strokeWidth={22} fill="none" strokeLinecap="round" opacity={0.95}>
        <path d="M-20 90 C 80 60, 150 140, 120 230 S 10 330, 70 420 S 230 470, 210 570 S 60 700, 120 790" />
        <path d="M-20 300 C 40 300, 60 360, 20 410" />
        <path d="M240 120 C 300 160, 290 230, 230 260" />
      </g>
      <g fill="#ffffff">
        <circle cx={120} cy={230} r={30} />
        <circle cx={70} cy={420} r={34} />
        <circle cx={210} cy={570} r={28} />
        <circle cx={240} cy={120} r={22} />
      </g>
    </svg>
  );
}

export default function Test01Page() {
  return (
    <div className={`${s.page} ${montserrat.className}`}>
      <header className={s.header}>
        <Link href="/test01" className={s.brand} aria-label="BharatPath home">
          <BrandIcon className={s.brandIcon} sizes="56px" />
          <span className={s.wordBharat}>
            BHARAT<span className={s.wordPath}>PATH</span>
          </span>
        </Link>
        <nav className={s.nav} aria-label="Main">
          {NAV.map((item) => (
            <Link key={item.label} href={item.href} className={item.active ? s.navActive : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
      </header>

      <main>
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
            <HeroCutout />
          </div>
        </section>

        {/* 2. Industries marquee — 271px */}
        <section className={`${s.section} ${s.clients}`}>
          <h4 className={s.eyebrow}>Industries we hire for</h4>
          <div className={s.marquee}>
            <div className={s.marqueeTrack}>
              {[...INDUSTRIES, ...INDUSTRIES].map((name, i) => (
                <span key={i} className={s.marqueeItem} aria-hidden={i >= INDUSTRIES.length}>
                  {name}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* 3. Commitments — 297px */}
        <section className={`${s.section} ${s.credentials}`}>
          <h4 className={s.eyebrow}>Our commitments</h4>
          <div className={s.badgeRow}>
            {COMMITMENTS.map((c) => (
              <CommitmentBadge key={c.line1} {...c} />
            ))}
          </div>
        </section>

        {/* 4. Who we are — 766px */}
        <section className={`${s.section} ${s.who}`}>
          <NodeEdge />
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
      </main>

      {/* 11. Footer — 299px */}
      <footer className={s.footer}>
        <nav className={s.footerNav} aria-label="Footer">
          {NAV.map((item) => (
            <Link key={item.label} href={item.href}>
              {item.label}
            </Link>
          ))}
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
        <div className={s.footerBottom}>
          <Link href="/test01" className={`${s.brand} ${s.brandLight}`} aria-label="BharatPath home">
            <BrandIcon className={s.brandIcon} sizes="56px" />
            <span className={s.wordBharat}>
              BHARAT<span className={s.wordPath}>PATH</span>
            </span>
          </Link>
          <p className={s.copyright}>© {new Date().getFullYear()} BharatPath. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
