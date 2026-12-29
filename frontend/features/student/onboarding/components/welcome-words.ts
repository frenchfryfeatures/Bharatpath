/*
 * The slides beside Create your account. The app has the same ones
 * (`mobile-app/screens/onboarding/WelcomeSlides.tsx`), held equal by a test.
 * What a slide says must be true of BharatPath: it promises no job, pay or score.
 */

/** How long a slide stays: time to read the longest one. */
export const SLIDE_MS = 6000;
export const MOVE_MS = 420;

export const WELCOME_SLIDES = [
  {
    picture: "profile",
    title: "Build your career profile",
    text: "Add your resume/CV. Scoring starts once you have a plan or a college seat.",
    note: "Every big career starts small",
  },
  {
    picture: "jobs",
    title: "Find jobs that fit you",
    text: "See jobs matched to your skills and your city, and apply in a few taps.",
    note: "Your skills count",
  },
  {
    picture: "interview",
    title: "Practise for the big day",
    text: "Take a mock interview on your resume, and get feedback on every answer.",
    note: "It’s okay to be nervous",
  },
  {
    picture: "course",
    title: "Grow a little every day",
    text: "Learn new skills from short video lessons, and keep your daily streak going.",
    note: "Small steps add up",
  },
  {
    picture: "news",
    title: "Good news finds you",
    text: "We tell you when an employer shortlists you or invites you to an interview.",
    note: "We are cheering for you",
  },
] as const;
