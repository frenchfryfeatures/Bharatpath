import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LegalPage } from "@/components/marketing/legal-page";
import Link from "@/components/marketing/marketing-link";
import { LEGAL_VISIBLE } from "@/lib/legal/company";
import { COLLEGE_PLANS, EMPLOYER_PLANS, INTERVIEW_PRACTICE, rupees, STUDENT_PLANS } from "@/lib/legal/prices";

export const metadata: Metadata = {
  title: "Pricing",
  description: "What BharatPath's plans and one-time purchases cost, in Indian rupees.",
  alternates: { canonical: "/pricing/" },
};

function Prices({ rows }: { rows: readonly { label: string; minor: number }[] }) {
  return (
    <table className="mt-3 w-full text-left">
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-b border-purple/10">
            <th scope="row" className="py-2.5 pr-4 font-normal text-muted">{row.label}</th>
            <td className="py-2.5 text-right font-medium tabular-nums">{rupees(row.minor)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function PricingPage() {
  if (!LEGAL_VISIBLE) notFound();
  return (
    <LegalPage title="Pricing" note={false}>
      <p>All prices are in Indian rupees. Everything is digital: nothing is posted or shipped.</p>
      <section>
        <h2>Students</h2>
        <p>A plan gives you your Bharatpath Score and lets you apply for jobs on BharatPath. GST is included.</p>
        <Prices rows={STUDENT_PLANS} />
      </section>
      <section>
        <h2>Courses and interview practice</h2>
        <p>Bought once, not a subscription. Each course shows its price before you pay. GST is included.</p>
        <Prices rows={[{ label: "One audio interview practice session", minor: INTERVIEW_PRACTICE.minor }]} />
      </section>
      <section>
        <h2>Employers</h2>
        <p>A plan lets your organisation post jobs, search candidates and manage applications. GST is added to these prices.</p>
        <Prices rows={EMPLOYER_PLANS} />
      </section>
      <section>
        <h2>Colleges</h2>
        <p>One payment for a number of student seats. A seat covers the student’s plan. GST is added to these prices.</p>
        <Prices rows={COLLEGE_PLANS} />
      </section>
      <p>
        Read our <Link className="text-purple underline" href="/refunds/">cancellation and refund rules</Link> before you pay.
      </p>
    </LegalPage>
  );
}
