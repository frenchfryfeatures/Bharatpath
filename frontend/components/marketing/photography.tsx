import Image from "next/image";
import { INDIAN_PHOTOS } from "@/content/indian-marketing-photos";

export const PHOTOS = {
  ...INDIAN_PHOTOS,
  homeHeroCampus: {
    src: "/images/marketing/home-hero-campus.png",
    alt: "Students studying and talking on tiered seats in a campus atrium",
    position: "50% 58%",
  },
};

export type PhotoName = keyof typeof PHOTOS;

// Keep page-level assignments explicit: every public photo has a single home.
// Legacy placement keys are stable; the registry describes the current subject.
export const PHOTO_PLACEMENTS = {
  home: {
    hero: ["homeHeroCampus", "manufacturing", "employers"],
    doors: ["mobile", "homeBusiness", "campus"],
    employer: "homeHiring",
    college: "homeCollege",
    app: "homeApp",
  },
  students: {
    hero: ["studentHero", "studentStudy", "studentInterview"],
    paths: "studentCareer",
    app: "studentApp",
  },
  employers: {
    hero: ["employerHero", "employerRetail", "technology"],
    intro: "employerFactory",
  },
  colleges: {
    hero: ["collegeHero", "logistics", "collegeCollaboration"],
    intro: "collegeEngineering",
  },
  about: ["aboutLearning", "aboutCraft"],
  jobs: { app: "jobsApp" },
} as const;

/** Responsive rendering for local marketing photography. */
export function Photo({ name, className = "", sizes = "(max-width: 1023px) 100vw, 50vw", preload = false, decorative = false, quality = 90 }: {
  name: PhotoName;
  className?: string;
  sizes?: string;
  preload?: boolean;
  decorative?: boolean;
  quality?: 75 | 90;
}) {
  const photo = PHOTOS[name];
  return <Image src={photo.src} alt={decorative ? "" : photo.alt} fill sizes={sizes} quality={quality} preload={preload} className={`object-cover ${className}`} style={{ objectPosition: photo.position }} />;
}

export function HeroPhotography({ audience = "home" }: { audience?: "home" | "students" | "employers" | "colleges" }) {
  const [main, work, growth] = PHOTO_PLACEMENTS[audience].hero;
  return (
    <div className="bp-photo-hero">
      <div className="bp-photo-hero-main">
        <div className="bp-photo-media">
          <Photo name={main} preload sizes="(max-width: 1023px) 100vw, 45vw" />
          <div className="bp-photo-shade" />
        </div>
        <p className="bp-photo-hero-caption">{audience === "employers" ? "Great teams. Ambitious businesses." : audience === "colleges" ? "From campus to possibility." : "Your skills. Your next chapter."}</p>
      </div>
      <div className="bp-photo-hero-bottom">
        <div className="bp-photo-hero-detail"><div className="bp-photo-media"><Photo name={work} sizes="(max-width: 1023px) 45vw, 20vw" /></div><span>{audience === "students" ? "Prepare with purpose" : audience === "colleges" ? "Learn by doing" : audience === "employers" ? "Build your next team" : "Work that matters"}</span></div>
        <div className="bp-photo-hero-detail"><div className="bp-photo-media"><Photo name={growth} sizes="(max-width: 1023px) 45vw, 20vw" /></div><span>{audience === "students" ? "Build digital confidence" : audience === "colleges" ? "Build your future" : audience === "employers" ? "Create room to grow" : "Room to grow"}</span></div>
      </div>
    </div>
  );
}

export function PhotoStory({ name, children, className = "" }: { name: PhotoName; children?: React.ReactNode; className?: string }) {
  return <div className={`bp-photo-story ${className}`}><div className="bp-photo-media"><Photo name={name} /><div className="bp-photo-shade" /></div>{children && <div className="bp-photo-story-content">{children}</div>}</div>;
}
