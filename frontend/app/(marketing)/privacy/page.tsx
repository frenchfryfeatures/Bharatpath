import type { Metadata } from "next";

import { LegalPage } from "@/components/marketing/legal-page";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy",
  description: "How BharatPath collects, uses, shares, stores and deletes personal data.",
  alternates: { canonical: "/privacy/" },
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="30 December 2026">
      <section>
        <h2>What we collect</h2>
        <ul>
          <li>Account details: your name, email address, phone number and city.</li>
          <li>Your profile: education, work history, skills, salary and job preferences, and a photo if you add one.</li>
          <li>Your CV and what we read from it, and anything you add or correct on the review screen.</li>
          <li>Your applications, the messages about them, and anything you write to our support team.</li>
          <li>Mock interviews: the recording of your voice (and of your camera in a video interview), the words in it and the feedback you received. Courses: which lessons you watched.</li>
          <li>An employer’s interview: the recording, the words in it and feedback written by AI. They go to that employer, and we delete them together.</li>
          <li>The days you open BharatPath, for your streak, and security records such as sign-ins.</li>
          <li>For employers and colleges, details of the organisation and of the people in its team.</li>
          <li>Payments, through our payment partner. We never see or store your card or UPI PIN.</li>
        </ul>
        <p>We ask for your gender in your profile, and you can choose &ldquo;Prefer not to say&rdquo;. Employers never see it, and we do not use it to score you, to match you to jobs or to decide who sees you.</p>
        <p>We never ask for your age, date of birth, religion, caste or marital status.</p>
      </section>
      <section>
        <h2>Who sees what</h2>
        <ul>
          <li>Employers see a search card with your name, skills, city, experience and band. Your phone, email, CV and Bharatpath Score are shown only when an employer opens your full profile or you apply to its job, and every open is recorded.</li>
          <li>You can see which organisations opened your profile in the last 90 days.</li>
          <li>A college sees you in counts if you link to it, and by name only if you choose to share.</li>
          <li>We do not sell your data, and employers cannot export candidate lists.</li>
        </ul>
      </section>
      <section>
        <h2>Where it is kept</h2>
        <p>Your account, CV and recordings are stored on servers in Mumbai, India.</p>
      </section>
      <section>
        <h2>Companies that help us run BharatPath</h2>
        <p>Each one receives only what its part of the work needs.</p>
        <ul>
          <li>Amazon Web Services, in Mumbai: runs the service, stores files, handles sign-in and email, and reads scanned CVs.</li>
          <li>OpenAI, outside India: reads the text of your CV, turns what you type about your work into resume lines, suggests ways to write your resume better, matches your profile to the job posts employers publish, turns an employer’s typed search into filters, writes interview questions and feedback, looks at the camera recording of a video mock interview, and answers you in the job-search assistant.</li>
          <li>Sarvam AI: turns your spoken interview answers into text and reads questions aloud.</li>
          <li>Expo, Google and Apple: deliver notifications to your phone.</li>
          <li>YouTube: plays some course videos. OpenStreetMap and Photon: show maps and find places when you choose a location.</li>
        </ul>
      </section>
      <section>
        <h2>AI companies and your permission</h2>
        <p>When you sign up, you tick a box giving us permission to send what the AI features need to OpenAI, outside India, and Sarvam AI, in India. An account cannot be created without it. We record when you ticked it and which wording you saw, and keep that record after your account is deleted, as proof of your permission.</p>
        <p>Your CV is sent as you wrote it, contact details included, so it can be sorted into sections. Interview questions are written from a copy with your contact details removed. OpenAI says it does not train its models on this data unless a customer opts in, and we have not. It may keep a copy for up to 30 days to check for misuse.</p>
        <p>To take your permission back, delete your account or write to us.</p>
      </section>
      <section>
        <h2>Notifications and offers</h2>
        <p>We send you messages that are part of the service: interviews, application updates, employer messages, payments, support and your account.</p>
        <p>If you agree, we also send job suggestions, career tips, course and interview practice reminders, and offers to your phone, at most two a day, and now and then a reminder about your profile or streak. Agreeing is optional. You can change your mind at any time: sign in, open Privacy Policy (in Profile on the website, in the You tab of the app) and use the switch just above Your data. Reminders about your profile or a course can also appear in your Notifications list. Turning the switch off stops those too.</p>
      </section>
      <section>
        <h2>Your rights</h2>
        <ul>
          <li>Ask for a copy of your data, as one download. It does not include AI feedback written for an employer about their interview.</li>
          <li>Ask us to delete your account. Deletion runs after a 24-hour cooling-off period, during which you can change your mind.</li>
          <li>Payment and audit records are kept for as long as the law requires, without your profile attached.</li>
        </ul>
      </section>
      <section>
        <h2>Contact</h2>
        <p>
          Questions or complaints about your data: <a className="text-purple underline" href={`mailto:${CONTACT_EMAIL}?subject=Privacy`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    </LegalPage>
  );
}
