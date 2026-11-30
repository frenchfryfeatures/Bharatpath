import { AccentTitle } from "@/components/marketing/accent-title";
import { Photo, type PhotoName } from "@/components/marketing/photography";

/** One photo beside a short, general introduction: the "who this is for"
 *  section on the Students, Employers and Colleges pages. Deliberately not
 *  a list of sectors or institution types, which could never be complete. */
export function AudienceIntro({ id, photo, title, paragraphs, tagline }: { id: string; photo: PhotoName; title: string; paragraphs: string[]; tagline: string }) {
  return (
    <section aria-labelledby={id} className="shell pt-12 sm:pt-20">
      <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
        <div className="relative aspect-[4/3] overflow-hidden rounded-[28px]">
          <Photo name={photo} />
        </div>
        <div className="max-w-[600px]">
          <h2 id={id} className="bp-h2">
            <AccentTitle text={title} />
          </h2>
          {paragraphs.map((p, i) => (
            <p key={i} className={`${i === 0 ? "mt-5" : "mt-4"} text-[16px] leading-relaxed text-muted sm:text-[18px]`}>
              {p}
            </p>
          ))}
          <p className="mt-6 text-[17px] font-semibold text-purple-deep">{tagline}</p>
        </div>
      </div>
    </section>
  );
}
