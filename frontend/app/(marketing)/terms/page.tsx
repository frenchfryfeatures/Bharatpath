import type { Metadata } from "next";

import { FullTerms } from "@/components/marketing/full-terms";
import { LegalPage } from "@/components/marketing/legal-page";
import { LEGAL_VISIBLE } from "@/lib/legal/company";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms",
  description: "The terms of using BharatPath for candidates, employers and colleges.",
  alternates: { canonical: "/terms/" },
};

export default function TermsPage() {
  // The full Terms replace the summary below once they are published.
  if (LEGAL_VISIBLE) return <FullTerms />;
  return (
    <LegalPage title="Terms of use" updated="30 December 2026">
      <section>
        <h2>Using BharatPath</h2>
        <p>BharatPath is a hiring platform for candidates, employers and colleges in India. One person holds one account, and you are responsible for what is done from it.</p>
      </section>
      <section>
        <h2>Candidates</h2>
        <ul>
          <li>Your CV must be your own and true. Hidden text, invented experience or instructions written into a CV to game the score are flagged and can remove you from search until a person reviews them.</li>
          <li>Plans and add-ons are described in the app before you pay.</li>
        </ul>
      </section>
      <section>
        <h2>Employers</h2>
        <ul>
          <li>Post only real vacancies, at real pay, for your own organisation.</li>
          <li>Never charge a candidate a fee, and never filter or reject anyone on age, gender, religion, caste or any other ground the law protects.</li>
          <li>Use candidate contact details only to discuss a role. Copying, exporting or reselling them ends your account.</li>
        </ul>
      </section>
      <section>
        <h2>Colleges</h2>
        <ul>
          <li>Invite only your own students, and respect each student’s choice about sharing.</li>
        </ul>
      </section>
      <section>
        <h2>Safety and reporting</h2>
        <p>Harassment, threats, hate speech, sexual exploitation, scams, impersonation and requests for passwords or payment codes are prohibited. You can report a job, employer, message or AI reply in the app. Block an employer from a job, invitation or application. Manage blocks in Support. We review reports and may remove content or suspend accounts.</p>
      </section>
      <section>
        <h2>AI features and your permission</h2>
        <p>BharatPath uses AI companies to run parts of the service: OpenAI, outside India, and Sarvam AI, in India.</p>
        <p>When you sign up, you tick a box giving your permission for this. You cannot sign up without it.</p>
        <p>For students, what is sent includes the words of your resume and profile (to fill in your details, work out your Bharatpath Score, comment on your resume and match you with jobs), what you type to BharatPath Saathi, and your interview answers: Sarvam AI turns the sound into text, and OpenAI uses that text to write questions. For a mock interview OpenAI also writes feedback, and in a video mock interview it receives what the camera recorded. In an employer’s interview, OpenAI also receives your resume without your contact details and the job description, and writes feedback on your answers for that employer; the video picture is not sent.</p>
        <p>For employers, it includes job posts and what is typed into AI search.</p>
        <p>AI can get things wrong, so check what it writes before you rely on it.</p>
        <p>To take your permission back, delete your account or write to us.</p>
      </section>
      <section>
        <h2>Contact</h2>
        <p>
          <a className="text-purple underline" href={`mailto:${CONTACT_EMAIL}?subject=Terms`}>{CONTACT_EMAIL}</a>
        </p>
      </section>
    </LegalPage>
  );
}
