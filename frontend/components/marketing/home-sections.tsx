import Link from "@/components/marketing/marketing-link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  Calculator,
  Car,
  ChefHat,
  Cpu,
  Factory,
  GraduationCap,
  HardHat,
  Hotel,
  Landmark,
  Megaphone,
  ShoppingBag,
  Stethoscope,
  Truck,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { SectionHeading } from "@/components/marketing/ui";
import { Photo, PHOTO_PLACEMENTS } from "@/components/marketing/photography";

/* ---------- Three doors ---------- */

const DOORS = [
  {
    icon: UserRound,
    photo: PHOTO_PLACEMENTS.home.doors[0],
    title: "Looking for work",
    body: "Build or upload a CV, apply in a tap, and see every stage of every application.",
    href: "/students/",
    cta: "For job seekers",
    cls: "bg-purple text-white hover:bg-purple-deep hover:shadow-[0_10px_24px_rgba(74,62,143,0.28)]",
    icls: "bg-white/90 text-purple",
    bcls: "text-white/90",
  },
  {
    icon: Building2,
    photo: PHOTO_PLACEMENTS.home.doors[1],
    title: "Hiring for your business",
    body: "Post roles, search by skill and city, and move applicants to hired. MSME to enterprise.",
    href: "/employers/",
    cta: "For employers",
    cls: "border border-[#efe0b0] bg-gold-soft text-ink hover:bg-[#f3e7c4] hover:shadow-[0_10px_24px_rgba(122,92,14,0.12)]",
    icls: "bg-white/70 text-gold-ink",
    bcls: "text-body",
  },
  {
    icon: GraduationCap,
    photo: PHOTO_PLACEMENTS.home.doors[2],
    title: "Placing your students",
    body: "Bring your batch on with one code, cover them with seats and follow every placement.",
    href: "/colleges/",
    cta: "For colleges",
    cls: "border border-lilac-line bg-lilac text-ink hover:bg-[#d4cbee] hover:shadow-[0_10px_24px_rgba(74,62,143,0.14)]",
    icls: "bg-white/70 text-purple-deep",
    bcls: "text-body",
  },
];

export function Doors() {
  return (
    <section aria-label="Who BharatPath is for" className="shell">
      <ul className="grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
        {DOORS.map(({ icon: Icon, ...d }) => (
          <li key={d.title} className="sm:last:col-span-2 lg:last:col-span-1">
            <Link href={d.href} className={`group flex h-full flex-col overflow-hidden rounded-[24px] transition-all duration-150 hover:-translate-y-0.5 ${d.cls}`}>
              <span className="bp-audience-photo block"><Photo name={d.photo} decorative sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw" /><span className={`absolute bottom-4 left-6 grid h-11 w-11 place-items-center rounded-xl backdrop-blur-md ${d.icls}`}><Icon className="h-5 w-5" aria-hidden="true" /></span></span>
              <span className="block p-6 sm:p-7">
                <span className="block text-[22px] font-bold leading-tight tracking-[-0.025em]">{d.title}</span>
                <span className={`mt-2 block text-[15px] ${d.bcls}`}>{d.body}</span>
                <span className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-semibold">
                  {d.cta} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- Categories ---------- */

const CATEGORIES = [
  { label: "Technology", q: "Technology", icon: Cpu, roles: "Developers, data analysts, IT support" },
  { label: "Manufacturing", q: "Manufacturing", icon: Factory, roles: "Production, quality, plant engineering" },
  { label: "Healthcare", q: "Healthcare", icon: Stethoscope, roles: "Nurses, lab technicians, pharmacists" },
  { label: "Retail & e-commerce", q: "Retail", icon: ShoppingBag, roles: "Store managers, merchandisers, CX" },
  { label: "Education", q: "Education", icon: BookOpen, roles: "Teachers, counsellors, administrators" },
  { label: "Logistics", q: "Logistics", icon: Truck, roles: "Warehouse, fleet, supply chain" },
  { label: "Accounts & finance", q: "Tally", icon: Calculator, roles: "Accountants, Tally, GST, audit" },
  { label: "Sales & marketing", q: "sales", icon: Megaphone, roles: "Field sales, digital, brand" },
  { label: "Construction", q: "Construction", icon: HardHat, roles: "Site engineers, supervisors, planners" },
  { label: "Food & culinary", q: "Food", icon: ChefHat, roles: "Chefs, kitchen, food production" },
  { label: "Hospitality", q: "Hospitality", icon: Hotel, roles: "Front office, guest relations, F&B" },
  { label: "Automotive", q: "Automotive", icon: Car, roles: "Service advisors, technicians, sales" },
] satisfies { label: string; q: string; icon: LucideIcon; roles: string }[];

export function Categories() {
  return (
    <section aria-labelledby="cat-heading" className="shell py-20 sm:py-24">
      <SectionHeading id="cat-heading" title="Explore by *industry*" lead="Discover your next chapter with the industries shaping India's future." action={{ href: "/jobs/", label: "All jobs" }} />
      <ul className="bp-industry-index">
        {CATEGORIES.map(({ label, q, icon: Icon, roles }, i) => (
          <li key={label} className="min-w-0">
            <Link href={`/jobs/?q=${encodeURIComponent(q)}`} className="bp-industry-tile group">
              <span className="bp-industry-icon"><Icon className="h-5 w-5" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold leading-snug tracking-[-0.01em] text-ink">{label}</span>
                <span className="mt-1 block truncate text-[14px] text-muted">{roles}</span>
              </span>
              <span className="bp-industry-index-no" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <ArrowUpRight className="bp-industry-arrow h-5 w-5" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- Featured listings ---------- */

export { FeaturedJobs } from "@/components/marketing/featured-jobs";

/* ---------- Cities ---------- */

const CITIES = ["Pune", "Bengaluru", "Hyderabad", "Kolkata", "Ahmedabad", "Jaipur", "Lucknow", "Coimbatore", "Indore", "Ludhiana", "Kochi", "Patna", "Nagpur", "Bhubaneswar", "Rajkot", "Mysuru"];

export function Cities() {
  return (
    <section aria-labelledby="city-heading" className="shell py-20 sm:py-24">
      <SectionHeading id="city-heading" title="Jobs *near you*" lead="Tier-2 and tier-3 cities are where most of India works. They come first here." />
      <ul className="mb-6 grid gap-4 sm:grid-cols-3">
        {([['Jaipur', 'jaipur'], ['Hyderabad', 'hyderabad'], ['Bengaluru', 'bengaluru']] as const).map(([city, photo]) => <li key={city}>
          <Link href={`/jobs/?where=${encodeURIComponent(city)}`} className="bp-city-photo group"><div className="bp-photo-media"><Photo name={photo} decorative sizes="(max-width: 639px) 100vw, 33vw" /><div className="bp-photo-shade" /></div><span className="relative"><span className="block text-[14px] text-white/90">Find your next role in</span><span className="mt-1 block text-[26px] font-semibold">{city}</span></span></Link>
        </li>)}
      </ul>
      <ul className="flex flex-wrap gap-2 sm:gap-3">
        {CITIES.map((c) => (
          <li key={c}>
            <Link
              href={`/jobs/?where=${encodeURIComponent(c)}`}
              className="bp-btn inline-flex min-h-[48px] items-center rounded-full border border-line bg-paper px-5 text-[16px] font-medium text-ink"
            >
              Jobs in {c}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- Government bulletin teaser ---------- */

export function GovTeaser() {
  return (
    <section aria-labelledby="gov-heading" className="shell">
      <Link
        href="/government-jobs/"
        className="group grid gap-6 rounded-[28px] border border-[#efe0b0] bg-gold-soft p-6 transition-all duration-150 hover:shadow-lift sm:p-10 lg:grid-cols-[auto_1fr_auto] lg:items-center lg:gap-10"
      >
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gold text-ink">
          <Landmark className="h-6 w-6" aria-hidden="true" />
        </span>
        <span>
          <span id="gov-heading" className="block text-[24px] font-bold tracking-[-0.025em] sm:text-[28px]">
            Government jobs bulletin
          </span>
          <span className="mt-2 block max-w-[62ch] text-[16px] text-body">
            Recruitment notices from official government websites, gathered in one list. Every notice links back to its official source, where you apply.
          </span>
        </span>
        <span className="inline-flex items-center gap-2 text-[16px] font-semibold text-ink">
          Open the bulletin <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}
