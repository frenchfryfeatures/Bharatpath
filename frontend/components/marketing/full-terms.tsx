import { LegalPage } from "@/components/marketing/legal-page";
import { Clauses, Detail, LegalText, sectionNumber } from "@/components/marketing/legal-text";
import Link from "@/components/marketing/marketing-link";
import { INTRO, PARTS, SUMMARY } from "@/lib/legal/terms";

export function FullTerms() {
  return (
    <LegalPage title="Terms and Conditions" updated={<Detail field="publishedOn" />} note={false}>
      <div className="space-y-3">
        {INTRO.map((text) => <p key={text}><LegalText>{text}</LegalText></p>)}
        <p>
          <Link className="text-purple underline" href="/privacy/">Read the Privacy Policy</Link>
        </p>
      </div>
      <div className="rounded-[24px] bg-sand p-6">
        <h2>The main points</h2>
        <ul>{SUMMARY.map((text) => <li key={text}>{text}</li>)}</ul>
        <p className="mt-3 italic">This summary is only a guide. The numbered terms below are the agreement.</p>
      </div>
      <nav aria-label="Contents">
        <h2>Contents</h2>
        {PARTS.map((part) => (
          <div key={part.title} className="mt-4">
            <p className="font-medium">{part.title}</p>
            {part.sections.map((section) => (
              <a key={section.key} href={`#${section.key}`} className="flex gap-3 py-0.5 text-muted hover:text-purple">
                <span className="w-7 shrink-0 tabular-nums">{sectionNumber(section.key)}.</span>
                {section.title}
              </a>
            ))}
          </div>
        ))}
      </nav>
      {PARTS.map((part) => (
        <div key={part.title} className="space-y-8">
          <h2 className="border-b border-purple/20 pb-2">{part.title}</h2>
          {part.sections.map((section) => (
            <section key={section.key} id={section.key} className="scroll-mt-28">
              <h3 className="text-[18px] font-semibold">{sectionNumber(section.key)}. {section.title}</h3>
              <Clauses section={section} number={sectionNumber(section.key)} />
            </section>
          ))}
        </div>
      ))}
    </LegalPage>
  );
}
