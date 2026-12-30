import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LegalPage } from "@/components/marketing/legal-page";
import { Clauses, Detail, Email, sectionByKey } from "@/components/marketing/legal-text";
import Link from "@/components/marketing/marketing-link";
import { LEGAL_VISIBLE } from "@/lib/legal/company";

export const metadata: Metadata = {
  title: "Cancellation and refunds",
  description: "When BharatPath refunds a payment, how to cancel a plan and when you get what you bought.",
  alternates: { canonical: "/refunds/" },
};

/** The Terms' own words, so this page cannot say something else. */
export default function RefundsPage() {
  if (!LEGAL_VISIBLE) notFound();
  return (
    <LegalPage title="Cancellation and refunds" updated={<Detail field="publishedOn" />} note={false}>
      {["refunds", "renewal", "delivery"].map((key) => (
        <section key={key}>
          {key !== "refunds" && <h2>{sectionByKey(key).title}</h2>}
          <Clauses section={sectionByKey(key)} />
        </section>
      ))}
      <section>
        <h2>Contact us</h2>
        <p>
          Write to <Email /> or call <Detail field="phone" />. <Detail field="company" />, <Detail field="address" />.
        </p>
        <p className="mt-3">
          This page is part of our <Link className="text-purple underline" href="/terms/">Terms and Conditions</Link>.
        </p>
      </section>
    </LegalPage>
  );
}
