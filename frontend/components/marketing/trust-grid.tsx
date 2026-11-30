import { ApproveCvDemo, ContactPrivacyDemo, ProfileAccessDemo, VerifiedEmployerDemo, ViewedByDemo } from "@/components/marketing/trust-demos";
import { SectionHeading } from "@/components/marketing/ui";

const ITEMS = [
  {
    title: "Only verified employers",
    body: "Every organisation is checked against its business documents before it can post a job or search for candidates.",
    demo: <VerifiedEmployerDemo />,
    span: "lg:col-span-2",
    featured: true,
  },
  { title: "See who looked", body: "See which organisations opened your profile in the last 90 days.", demo: <ViewedByDemo /> },
  { title: "You approve your CV first", body: "We show you what we read from your CV. Nothing is scored until you confirm it.", demo: <ApproveCvDemo /> },
  { title: "Search keeps your contact details private", body: "Verified employers can see your phone number and email only when they open your full profile.", demo: <ContactPrivacyDemo /> },
  { title: "Employers open profiles one at a time", body: "Hourly and daily limits apply to profile opens. Employers cannot export candidate profiles in bulk.", demo: <ProfileAccessDemo /> },
];

export function TrustGrid() {
  return (
    <section aria-labelledby="trust-heading" className="shell py-20 sm:py-24">
      <SectionHeading id="trust-heading" underline title="Built so people *trust it*" lead="Before you share your CV, here is exactly who sees what. These rules are built into the product, not written in a promise." />
      <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {ITEMS.map((i) => (
          <li
            key={i.title}
            data-reveal
            className={`flex min-w-0 flex-col gap-6 rounded-[24px] p-6 sm:p-7 ${i.span ?? ""} ${i.featured ? "bg-purple text-white" : "border border-[#ebe5f7] bg-white"}`}
          >
            <div
              inert
              className={`pointer-events-none flex min-h-[132px] min-w-0 select-none items-center rounded-[18px] p-4 sm:p-5 ${i.featured ? "bg-white/10" : "bg-[#f6f3fd]"}`}
            >
              {i.demo}
            </div>
            <div className="mt-auto">
              <h3 className="text-[19px] font-semibold tracking-[-0.02em]">{i.title}</h3>
              <p className={`mt-2 text-[15px] ${i.featured ? "text-white/85" : "text-muted"}`}>{i.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
