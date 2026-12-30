import { CONTACT_EMAIL } from "@/lib/site";

/**
 * The candidate privacy policy, the words the app shows in You → Privacy
 * Policy (`mobile-app/screens/profile/PrivacyPolicyScreen.tsx`), carried to the
 * portal so a signed-in student reads the same policy in both (2026-12-15).
 *
 * These words are ours, not counsel's. The public /privacy page says the same
 * of itself ("being finalised with legal counsel"); when counsel's policy
 * replaces either, replace both, and change this date with it.
 */
export const PRIVACY_POLICY_UPDATED = "30 December 2026";

export const PRIVACY_POLICY_SECTIONS: { title: string; text: string }[] = [
  {
    title: "About this policy",
    text: "This policy explains how BharatPath uses information when you create a profile, prepare a resume, search and apply for jobs, learn new skills, practise interviews or use BharatPath Saathi.",
  },
  {
    title: "Information you provide",
    text: "We process your account and contact details, profile photo, education, employment history, salary and job preferences, skills, resumes and applications. We also process information you submit through assessments, courses, interviews, support requests and conversations with BharatPath Saathi. Payment providers process payment details; BharatPath uses transaction references and subscription information to manage your access.",
  },
  {
    title: "How we use your information",
    text: "We use this information to operate your account, build and review your resume, calculate your Bharatpath Score, recommend opportunities, send applications, provide feedback, manage memberships and show activity such as application updates and profile views. We also use service and security records to investigate problems and protect accounts.",
  },
  {
    title: "Who can see your information",
    text: "Employers can see candidate information through the recruitment features available to them. Opening a candidate’s full profile can provide access to their CV and contact details. Employer profile visits appear in Profile views. Applying for a job shares your application with that employer. Linked colleges can access information made available through the college features and your sharing settings.",
  },
  {
    title: "Service providers and automated tools",
    text: "We use providers for hosting, authentication, document processing, payments, notifications and AI-assisted features. Information needed to perform a feature may be processed by those providers, including resume content, interview responses or assistant messages. When you build or check your resume, its words go to an AI provider, which can turn what you typed into resume lines and suggest ways to write it better. Review automated suggestions before using them, and avoid entering sensitive information that the feature does not need.",
  },
  {
    title: "AI companies and your permission",
    text: "BharatPath uses AI companies to run parts of the service: OpenAI, outside India, and Sarvam AI, in India. When you sign up, you tick a box giving your permission for this, and an account cannot be created without it. We record when you ticked it and which wording you saw, and keep that record after your account is deleted, as proof of your permission. OpenAI receives the words of your resume and profile, to fill in your details, work out your Bharatpath Score, comment on your resume and match you with jobs. It also receives what you type to BharatPath Saathi, an employer’s job posts and what an employer types into AI search, and the words of interview answers, to write questions and feedback. In a video mock interview it receives what the camera recorded, and in an employer’s interview it receives the job description too and writes feedback on the answers for that employer, which is deleted with the recording. Sarvam AI turns the sound of interview answers into text and reads questions aloud. Your resume is sent as you wrote it, contact details included, so it can be sorted into sections; interview questions are written from a copy with your contact details removed. OpenAI says it does not train its models on this data unless a customer opts in, and we have not; it may keep a copy for up to 30 days to check for misuse. AI can get things wrong, so check what it writes. To take your permission back, delete your account or write to us.",
  },
  {
    title: "App permissions and device information",
    text: "You can choose whether to allow notifications, access to selected documents or photos, and microphone or camera access for features that need them. You can change these permissions in your device settings. Device and notification registration details help deliver app updates and alerts. Disabling a permission may limit the related feature.",
  },
  {
    title: "Storage, security and retention",
    text: "We use access controls and other safeguards to protect information. Keep your login credentials private and sign out on shared devices. Information is retained as needed to provide services, resolve requests and meet applicable record-keeping requirements. Account deletion may not immediately remove records that must be retained for security, payment or other required purposes.",
  },
  {
    title: "Your choices and requests",
    text: "You can review and update your profile through the app. The Your data section below lets you request an export or account deletion, check request progress and withdraw a deletion request when that option is available. Signing out or uninstalling the app does not delete your account.",
  },
  {
    title: "Updates and contact",
    text: `We may update this policy as the app and its services change. Questions about your information or this policy can be sent to ${CONTACT_EMAIL}.`,
  },
];

/** Drawn with its switch, right before Your data (client, 2026-12-23). The switch does what this says. */
export const OFFERS_CLAUSE = {
  title: "Notifications and offers",
  text: "BharatPath sends you messages that are part of the service: interviews, application updates, employer messages, payments, support and your account. These have no separate switch in BharatPath; you can block all BharatPath alerts in your phone settings. If you agree, we also send job suggestions, career tips, course and interview practice reminders, and offers to your phone, at most two a day, and now and then a reminder about your profile or streak. Agreeing is optional. When you are signed in, you can change your mind at any time with the switch on this page, just above Your data. Reminders about your profile or a course can also appear in your Notifications list. Turning the switch off stops those too.",
};

/**
 * What the switch asks for, word for word what the app asks at sign-up
 * (`mobile-app/utils/offers.ts`). The server keeps a yes to these words as
 * consent version `jobs-v2`: a change to what they cover is a new version.
 */
export const OFFERS_LABEL = "Job suggestions, reminders and offers";
export const OFFERS_CONSENT =
  "Optional. At most two a day on your phone, career tips included, and now and then a reminder about your profile or streak.";
