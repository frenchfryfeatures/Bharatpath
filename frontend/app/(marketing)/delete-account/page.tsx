import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LegalPage } from "@/components/marketing/legal-page";
import { Detail, Email } from "@/components/marketing/legal-text";
import Link from "@/components/marketing/marketing-link";
import { LEGAL_VISIBLE } from "@/lib/legal/company";

export const metadata: Metadata = {
  title: "Delete your account",
  description: "How to delete your BharatPath account, what is deleted and what is kept.",
  alternates: { canonical: "/delete-account/" },
};

/** Google Play asks for a page like this that anyone can open without the app. */
export default function DeleteAccountPage() {
  if (!LEGAL_VISIBLE) notFound();
  return (
    <LegalPage title="Delete your account" note={false}>
      <p>This applies to accounts in the BharatPath app and on the BharatPath website. It costs nothing, with or without a plan.</p>
      <section>
        <h2>In the app</h2>
        <p>Open You, then Privacy Policy, then Your data, and choose Request deletion.</p>
      </section>
      <section>
        <h2>On the website</h2>
        <p>
          <Link className="text-purple underline" href="/login?as=student">Sign in</Link>, open Profile, then Privacy policy,
          then Your data, and choose Request deletion.
        </p>
      </section>
      <section>
        <h2>If you cannot sign in</h2>
        <p>
          Write to <Email /> from the email address on your account and ask us to delete it. Employers and colleges close
          their accounts the same way.
        </p>
      </section>
      <section>
        <h2>What happens next</h2>
        <p>You have 24 hours to take the request back. After that it cannot be undone.</p>
        <p className="mt-3">Turn off automatic renewal first. The time left on a plan is not refunded.</p>
      </section>
      <section>
        <h2>What is deleted</h2>
        <ul>
          <li>Your profile, photo, resume and uploaded files.</li>
          <li>Your score, job applications and messages.</li>
          <li>Your practice interviews and their feedback, and your course progress.</li>
        </ul>
      </section>
      <section>
        <h2>What is kept</h2>
        <ul>
          <li>Payment records and receipts, because the law requires us to keep financial records.</li>
          <li>Records of security and of who on our team or which organisation did what.</li>
          <li>A college’s own list that names you. Ask your college to remove you from it.</li>
        </ul>
      </section>
      <section>
        <h2>Who we are</h2>
        <p>
          BharatPath is run by <Detail field="company" />, <Detail field="address" />. See our{" "}
          <Link className="text-purple underline" href="/privacy/">Privacy Policy</Link>.
        </p>
      </section>
    </LegalPage>
  );
}
