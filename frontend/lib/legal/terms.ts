/**
 * The full Terms and Conditions, in the words of the Word draft
 * (`docs/Terms and Conditions - BharatPath.docx`): change one, change the other.
 *
 * `{company}`, `{address}` and the other braces are filled from `company.ts`;
 * `{ref:key}` becomes the number of that section.
 */
export type Clause = string | { text: string; list?: readonly string[]; officer?: boolean };
export type Section = { key: string; title: string; clauses: readonly Clause[] };

export const INTRO: readonly string[] = [
  "These Terms and Conditions (“Terms”) are the agreement between you and {company} (“we”, “us”), the company that runs BharatPath. They cover our website, the BharatPath app and everything we offer through them (together, “BharatPath”).",
  "Our company registration number (CIN) is {cin} and our registered office is at {address}.",
  "By creating an account, or by using BharatPath without one, you agree to these Terms. Please also read our Privacy Policy, which explains how we handle personal information. If you do not agree, please do not use BharatPath. You accept these Terms before you can post or send anything.",
  "In these Terms, “student” means anyone who uses BharatPath to look for work or to learn, whether or not they study at a college. Employers know students as “candidates”."
];

export const SUMMARY: readonly string[] = [
  "Be honest. Your resume, job posts and organisation details must be true.",
  "We help students and employers find each other. We do not promise a job, an interview, a hire or a particular score.",
  "Nobody may charge a student money for a job, an interview or an application.",
  "Abuse, threats, scams and sexual content are not allowed. You can report and block, and we act on reports.",
  "Employers may use a candidate’s details only to hire for a real job.",
  "Cancelling a plan stops the next payment. You keep your access until the period you paid for ends.",
  "Students can ask for a copy of their data, or delete their account, at any time."
];

export const PARTS: readonly { title: string; sections: readonly Section[] }[] = [
  {
    "title": "Part A. Terms for everyone",
    "sections": [
      {
        "key": "who",
        "title": "Who can use BharatPath",
        "clauses": [
          "BharatPath is for people in India who are looking for work or building their skills, for employers who are hiring, and for colleges that support their students.",
          "To agree to these Terms by yourself, you must be able to enter into a contract under Indian law. If you are under 18, a parent or guardian must read these Terms, agree to them for you and approve any payment you make.",
          "If you use BharatPath for an employer, a college or another organisation, you confirm that you are allowed to agree to these Terms for it. “You” then means both you and the organisation.",
          "If we closed your account because you broke these Terms, you may not open another one unless we agree in writing."
        ]
      },
      {
        "key": "account",
        "title": "Your account",
        "clauses": [
          "Give us details that are true, and keep them up to date.",
          "One person holds one account. Do not share, sell or transfer it, or let someone else use it.",
          "Keep your password and sign-in codes secret. You are responsible for what is done from your account, unless it happened because of our mistake. If you think someone else has used it, tell us at once.",
          "If we see unusual activity, we may ask you to confirm who you are, or limit the account until you do.",
          "We send you messages that are part of the service, such as news about applications, interviews, payments and your account. We send job suggestions, reminders and offers to a student’s phone only if the student agrees, and that choice can be changed at any time."
        ]
      },
      {
        "key": "what",
        "title": "What BharatPath does",
        "clauses": [
          "Students can build and check a resume, get a Bharatpath Score, find and apply for jobs, take courses and practise interviews. Employers can post jobs, find candidates and manage applications. Colleges can support the students who choose to link with them.",
          "We provide the place where students and employers meet. We are not the employer, we do not act for either side, and we are not part of any job agreement between them.",
          "We do not promise that you will get a job, an interview, a reply, a hire or a particular score.",
          "We ask employers for registration details before they can publish a job, but we cannot confirm everything they say. Check for yourself before you accept an offer, hand over documents or travel for a job.",
          "We may add, change or stop features. If we stop a main feature that you have paid for, {ref:refunds} applies."
        ]
      },
      {
        "key": "rules",
        "title": "Using BharatPath fairly",
        "clauses": [
          {
            "text": "You must not:",
            "list": [
              "give false information, pretend to be someone else, or claim a link with an organisation that you do not have;",
              "post or send anything that is unlawful, obscene or sexually explicit, hateful, violent, threatening, bullying, defamatory or misleading, that encourages self-harm, that invades someone’s privacy, or that harms or sexualises a child;",
              "run a scam, post a fake job, or ask anyone for money, a password, a PIN or a one-time code;",
              "post anything that belongs to someone else without their permission;",
              "treat anyone unlawfully because of who they are, or harass, threaten or stalk them;",
              "send spam, or messages that have nothing to do with a real job, application or course;",
              "copy, scrape or download profiles, jobs or other content in bulk, by hand or with software, or use them to train an AI model or build another service, without our written permission;",
              "create or share images, sound or video made or changed with AI in a way that could make people think they are real;",
              "upload a virus, break into any account or system, test our security without our written permission, overload BharatPath or get round any limit;",
              "take apart, copy or resell BharatPath or any part of it; or",
              "do anything that threatens the unity, security or public order of India, or that breaks any law."
            ]
          },
          "We do not tolerate objectionable content or abusive users.",
          "If you break these Terms or the law, we may remove your content and limit, suspend or close your account. You may also face penalties under the law. We report matters to the authorities when the law requires it."
        ]
      },
      {
        "key": "report",
        "title": "Reporting, blocking and moderation",
        "clauses": [
          "These rules cover everything people add or send, including job posts, employer messages, profiles and the replies of our AI features.",
          "You can report a job, an employer, a message or an AI reply from inside the app or the website. Anyone can also write to {email}.",
          "Students can block an employer from a job, an invitation or an application. A blocked employer can no longer contact you. You can see and remove your blocks in Support.",
          "Automated checks stop some abusive and scam content. They can miss things, so please report what you see.",
          "We review reports of objectionable content and abuse within 24 hours. We remove content that breaks these Terms and may suspend or close the account of the person who posted it.",
          "Reporting something honestly never counts against you."
        ]
      }
    ]
  },
  {
    "title": "Part B. Terms for students",
    "sections": [
      {
        "key": "resume",
        "title": "Your resume and profile",
        "clauses": [
          "Your resume and profile must be your own and true. This includes your studies, marks, jobs, dates, skills and projects.",
          "When you upload a resume, our software reads it and fills in your details. It can make mistakes. Check every detail and correct what is wrong before you approve it. You are responsible for what you approve.",
          "Do not hide text in your resume or write instructions in it to trick our software. If our checks find this, employers may not see your profile until a person on our team has reviewed it.",
          "Please do not put Aadhaar, PAN, passport or bank details in your resume or profile. We do not need them there."
        ]
      },
      {
        "key": "score",
        "title": "Your Bharatpath Score",
        "clauses": [
          "Your Bharatpath Score is a number that our software works out from the resume you approved. It reflects the experience, skills and education that the resume shows. You need a plan of your own, or a seat paid for by your college, to get it.",
          "The score is a guide to how your resume presents your background. It does not measure your worth or your ability, and it does not say whether you will be hired.",
          "We do not publish how the score is worked out, because that would make it easy to cheat. If a detail behind it is wrong, correct your resume and approve it again. The app shows how many score updates your plan includes.",
          "Your score cannot be bought. Courses, assessments, interview practice, streaks and referrals do not change it.",
          "Employers see a broad band when they search. They see the score itself when they open your full profile or when you apply to their job."
        ]
      },
      {
        "key": "applying",
        "title": "Applying for jobs",
        "clauses": [
          "When you apply for a job on BharatPath, your profile, resume, contact details and Bharatpath Score go to that employer.",
          "An employer may decide who can apply for a job, for example by experience or by Bharatpath Score. If a job is not open to you, BharatPath tells you.",
          "An employer that has opened your profile may invite you to be considered for a job. It is your choice to accept or say no.",
          "You can withdraw an application while it is still open. An application can also close by itself if the employer does nothing with it for a long time, currently 30 days.",
          "When an employer says that it has hired you, we ask you to confirm it. If it is not true, say so and our team will look into it.",
          "Never pay for a job. No employer may ask you for money for an application, an interview, training or a job offer. If someone does, do not pay, and tell us."
        ]
      },
      {
        "key": "visible",
        "title": "Who can see your information",
        "clauses": [
          "Employers who search BharatPath see your name, city, skills, experience and score band. They see your phone number, email address, resume and Bharatpath Score only when they open your full profile or when you apply to their job.",
          "You can see which organisations opened your full profile in the last 90 days.",
          "If you link with a college, you make two separate choices. The first lets the college count you in totals that do not name you. The second lets it see you by name, with your contact details, resume, score, course progress and job applications. You can end either one at any time, and ending the first also ends the second."
        ]
      },
      {
        "key": "learning",
        "title": "Courses, assessments and interview practice",
        "clauses": [
          "Courses and interview practice are there to help you learn. They are not a degree or a qualification recognised by the government, and they do not guarantee a job.",
          "Courses are for your own use. Do not record, copy or share lessons, assessment questions or answers.",
          "Take every assessment yourself. We may cancel a result if we find cheating.",
          "Interview practice records your voice. Software turns your answers into text and writes feedback on them. Employers and colleges do not hear your practice interviews.",
          "Video practice also records you with the camera, and is only for people aged 18 or older. Audio practice is open to everyone. We tell you what is recorded, and ask you to agree, before you start.",
          "If an interview is interrupted, open it again and carry on from where it stopped."
        ]
      },
      {
        "key": "ai",
        "title": "AI features and your permission",
        "clauses": [
          "Some features use artificial intelligence (AI). It reads your resume, suggests how to improve it, writes interview questions and feedback, and answers you in BharatPath Saathi.",
          "BharatPath uses AI companies to run parts of the service: OpenAI, outside India, and Sarvam AI, in India.",
          "When you sign up, you tick a box giving your permission for this. You cannot sign up without it.",
          {
            "text": "What is sent includes:",
            "list": [
              "the words of your resume and profile, to fill in your details, work out your Bharatpath Score, comment on your resume and match you with jobs;",
              "what you type to BharatPath Saathi;",
              "your interview answers: Sarvam AI turns the sound into text and reads questions aloud, and OpenAI uses the text to write questions and feedback. In a mock interview the feedback is for you; in an employer’s interview it goes to that employer;",
              "what the camera records in a video mock interview;",
              "in an employer’s interview, your resume without your contact details, and the job description. The video picture is not sent; and",
              "for employers, job posts and what is typed into AI search."
            ]
          },
          "To take your permission back, delete your account or write to us.",
          "You can report any AI reply. Do not use an AI feature to create harmful, deceptive, sexual or abusive content.",
          "AI can be wrong or incomplete. Check what it says before you rely on it. It does not replace advice from a qualified person.",
          "BharatPath Saathi can find jobs and get an application ready. It applies only after you confirm.",
          "Do not type passwords, bank details, identity numbers or other people’s private information into an AI feature."
        ]
      },
      {
        "key": "rewards",
        "title": "Streaks, points and referrals",
        "clauses": [
          "Streak points and referral points are there to encourage you. They are separate from your Bharatpath Score. They have no cash value, and you cannot sell or transfer them.",
          "You earn referral points when a new person joins with your invite and makes their first payment. The app shows how many points that is.",
          "Do not invite yourself, create false accounts or send spam to earn points. We may remove points earned this way.",
          "We may change, pause or end streaks, points and referrals."
        ]
      }
    ]
  },
  {
    "title": "Part C. Terms for employers",
    "sections": [
      {
        "key": "employer",
        "title": "Your organisation’s account",
        "clauses": [
          "Before you can publish a job or open a candidate’s profile, give us your organisation’s registration details and documents. Keep them correct. We may approve them, ask for changes or refuse them, and we may check again later.",
          "The account owner decides who joins the team, and your organisation is responsible for what the team does. Give access only to people who hire for you and who must keep candidate information private. Remove them when they leave.",
          "Your plan is for your own organisation. You may not resell it, share it or use it to hire for another organisation unless we agree in writing."
        ]
      },
      {
        "key": "jobs",
        "title": "Job posts",
        "clauses": [
          "Every job must be real and open, and you must have the authority to fill it. State the true pay, place and work.",
          "Never charge a candidate, or ask a candidate to buy anything, at any stage of hiring.",
          "Never filter, reject or question anyone on age, gender, religion, caste, marital status, pregnancy, family plans, disability or any other ground the law protects.",
          "Follow the labour, wage and other laws that apply to you, and hold any licence that your hiring needs.",
          "We may refuse, pause or remove a job post that breaks these Terms.",
          "We do not promise how many people will apply or how suitable they will be. Check identity, qualifications and references yourself.",
          "The Bharatpath Score and band are a guide and do not replace your own judgement. You are responsible for every hiring decision, including any minimum score you set for a job."
        ]
      },
      {
        "key": "candidates",
        "title": "Candidate information",
        "clauses": [
          "Use a candidate’s information only to contact and consider that person for a real job in your organisation.",
          {
            "text": "You must not:",
            "list": [
              "sell or publish it, or share it with anyone outside your hiring team;",
              "copy or export it to build a list or a database;",
              "use it for marketing or to train an AI model; or",
              "tell a candidate’s current employer that they are looking for work."
            ]
          },
          "Once you have a candidate’s information, you are responsible for it under data protection law, including the Digital Personal Data Protection Act, 2023. Keep it safe, and delete it when you no longer need it for hiring. If it is lost or seen by the wrong person, tell us without delay.",
          "If a candidate asks you to stop contacting them or to delete their information, do so unless the law requires you to keep it.",
          "We limit how many profiles an organisation can open, and we record every opening. Candidates can see that your organisation opened their profile."
        ]
      },
      {
        "key": "aiint",
        "title": "AI Interviews for a job",
        "clauses": [
          "Where we offer AI Interviews, you can buy interview seats for a job and invite applicants to answer recorded questions. AI writes the questions from the job and the applicant’s resume, and you can add your own. When an applicant finishes, or their time runs out, AI can also write feedback on the answers for you. We show the price, the number of seats and the other conditions before you pay.",
          "Only the people who manage hiring for that job, and a few authorised people at BharatPath, can play a recording, and only the first can read the feedback. Do not copy, download or share them.",
          "The feedback describes what the applicant said. It gives no score, it does not tell you whom to hire, and it can be wrong. Watch the answers yourself before you decide: the decision is yours. An applicant may decline, or may answer in audio when you invited them to video. Do not treat them unfairly for that.",
          "We delete recordings and feedback 30 days after you decide on the application or close the job, and never keep them longer than 180 days. If the applicant withdraws or deletes their account, we delete them then.",
          "Seats belong to the job they were bought for. Unused seats are not refunded."
        ]
      }
    ]
  },
  {
    "title": "Part D. Terms for colleges",
    "sections": [
      {
        "key": "college",
        "title": "Colleges and their students",
        "clauses": [
          "Invite only your own students, and use only contact details that you are allowed to use for this.",
          "Each student decides whether to link with you, and whether you can see them by name. You cannot make either choice for them or pressure them into it.",
          "Use what you see about students only to support their learning and placement. Do not sell it, publish it or give it to anyone else without the student’s permission. When a student stops sharing with you, stop using it unless the law requires you to keep it.",
          "Your plan covers a set number of seats for a set period. A seat gives a student the paid features while your plan is active. It ends when your plan ends or when the student disconnects from you.",
          "Your organisation is responsible for the staff you add to your account. You are also responsible, under data protection law, for the student information you hold."
        ]
      }
    ]
  },
  {
    "title": "Part E. Payments",
    "sections": [
      {
        "key": "plans",
        "title": "Plans and prices",
        "clauses": [
          "Some features are free. Others need a plan or a one-time purchase. Prices are in Indian rupees. Before you pay we show the price, what you get, how long it lasts, whether it renews and whether GST is included.",
          "Courses and interview practice are one-time purchases, not subscriptions.",
          "Payments on our website are processed by Razorpay, our payment partner. We never see or store your card details or UPI PIN.",
          "If you buy inside the app through Apple or Google billing, their terms also apply to that payment, and you manage renewal, cancellation and refunds for it in your store account.",
          "A discount code works only under the conditions set for it. It has no cash value and cannot be sold.",
          "We may change our prices. A new price applies to your next purchase or renewal, never to a period you have already paid for."
        ]
      },
      {
        "key": "delivery",
        "title": "Delivery of what you buy",
        "clauses": [
          "Everything we sell is digital. Nothing is posted or shipped.",
          "Plans, courses, interview practice and AI Interview seats are added to your account when the payment is confirmed, usually within a few minutes.",
          "If you have not received what you paid for within 24 hours, write to us with the payment reference and we will put it right or refund you."
        ]
      },
      {
        "key": "renewal",
        "title": "Renewing and cancelling",
        "clauses": [
          "A plan does not renew by itself unless you turn on automatic renewal.",
          "If you turn it on with UPI AutoPay, you approve the highest amount in your own UPI app. We never take more than that, and we tell you at least 24 hours before each payment.",
          "If an automatic payment fails, we may try again and keep your access open for a few days. If it still fails, the plan ends.",
          "You can cancel automatic renewal at any time on your plan page in the app or on the website, or in your Apple or Google account if you subscribed there. Your access continues until the end of the period you paid for.",
          "When a plan ends, the paid features stop. Students can still see and withdraw their applications, and can still get or delete their data."
        ]
      },
      {
        "key": "refunds",
        "title": "Cancellation and refunds",
        "clauses": [
          "Cancelling stops the next payment. It does not refund the period you have already paid for. Courses, interview practice and AI Interview seats are not refunded after payment, except as this section says.",
          {
            "text": "We refund you when:",
            "list": [
              "you were charged twice or charged the wrong amount;",
              "you paid but did not get what you bought, and we cannot put it right within a reasonable time;",
              "we stop a main feature you paid for, or close your account when you did nothing wrong. We then refund the part you have not used; or",
              "the law requires it."
            ]
          },
          "To ask for a refund, write to us with the payment reference. If we approve it, we start it within 7 working days, back to the payment method you used. Your bank may take up to 12 more working days to show it.",
          "Apple and Google decide and pay refunds for purchases made through their billing, under their own rules.",
          "If we close your account because you broke these Terms, we do not refund you unless the law requires it."
        ]
      }
    ]
  },
  {
    "title": "Part F. Content, privacy and other websites",
    "sections": [
      {
        "key": "yours",
        "title": "Your content",
        "clauses": [
          "What you add to BharatPath stays yours. This includes your resume, photos, recordings, messages and job posts.",
          "You let us store, copy, process and show it as needed to run BharatPath, for example to read your resume, work out your score or send your application to an employer. This permission is free and is not exclusive. It ends when the content is deleted, except for copies the law requires us to keep.",
          "We do not sell your personal information.",
          "You confirm that you have the right to share everything you add.",
          "If you send us an idea to improve BharatPath, we may use it without paying you."
        ]
      },
      {
        "key": "ours",
        "title": "Our content",
        "clauses": [
          "The BharatPath name, logo, software, designs, courses, questions and scoring method belong to us or to the people who license them to us.",
          "You may use BharatPath for your own job search and learning, for your organisation’s hiring, or to support your college’s students. You cannot pass this permission to anyone else, and it ends when your account closes. We give you no other rights."
        ]
      },
      {
        "key": "privacy",
        "title": "Privacy and deleting your account",
        "clauses": [
          "Our Privacy Policy explains what we collect, why, who sees it and how long we keep it.",
          "Students can delete their account in the app: open You, then Privacy Policy, then Your data, and choose Request deletion. On the website, sign in and open Profile, then Privacy Policy, then Your data. A copy of your data is available in the same place.",
          "If you cannot sign in or no longer have the app, write to {email} from the email address on your account and ask us to delete it.",
          "You can take back a deletion request within 24 hours. After that it cannot be undone.",
          "When your account is deleted, your access to any plan ends and the remaining time is not refunded. Before you ask, save anything you need and turn off automatic renewal. We keep payment and security records where the law or a genuine need requires it.",
          "To close an employer or college account, write to us."
        ]
      },
      {
        "key": "others",
        "title": "Other websites and services",
        "clauses": [
          "BharatPath shows some jobs from other companies’ career pages and from government sources, and links to them. You apply on that website, and its own terms and privacy policy apply there.",
          "We show these jobs as they were published. They may change or close at any time. Showing one does not mean that we recommend it or that the organisation works with us. Check the official page before you apply.",
          "If your organisation’s jobs appear this way and you want them removed, write to us.",
          "Some features use other companies’ services, such as maps, videos and payments. We are not responsible for services that we do not control."
        ]
      }
    ]
  },
  {
    "title": "Part G. Legal terms",
    "sections": [
      {
        "key": "closing",
        "title": "Suspending or closing an account",
        "clauses": [
          "You can stop using BharatPath at any time.",
          "We may limit, suspend or close your account if you break these Terms, put other people at risk or do not pay what you owe, or if the law requires it.",
          "We tell you the reason and give you a chance to reply, unless the matter is urgent or the law does not allow it. You can ask us to look at a decision again under {ref:complaints}.",
          "When an account closes, your permission to use BharatPath ends. The terms on candidate information, payments, content, liability and disputes continue to apply."
        ]
      },
      {
        "key": "promise",
        "title": "What we do not promise",
        "clauses": [
          "We work to keep BharatPath safe, accurate and running, but we provide it “as is” and “as available”. We cannot promise that it will never stop or have a fault.",
          "We cannot confirm that every resume, job post, employer, college or statement on BharatPath is true.",
          "As far as the law allows, we make no promises other than the ones in these Terms.",
          "Nothing in these Terms takes away any right that the law gives you as a consumer."
        ]
      },
      {
        "key": "liability",
        "title": "Limits on our responsibility",
        "clauses": [
          {
            "text": "As far as the law allows, we are not responsible for:",
            "list": [
              "what other users say, do or decide, including hiring decisions, pay and working conditions;",
              "other companies’ websites and services;",
              "events we cannot reasonably control, such as natural disasters, power or network failures, strikes and government action; or",
              "indirect losses, or lost profit, data or business opportunities."
            ]
          },
          "The most we will pay for all claims about BharatPath is the amount you paid us in the 12 months before the event that caused the claim.",
          "These limits do not apply to fraud, to death or injury caused by our negligence, or to anything else that the law does not let us limit."
        ]
      },
      {
        "key": "indemnity",
        "title": "Your responsibility to us",
        "clauses": [
          "If someone makes a claim against us because you broke these Terms, broke the law or misused another person’s information, you agree to cover our reasonable losses and legal costs.",
          "For a student, this applies only when the student acted dishonestly or broke the law."
        ]
      },
      {
        "key": "complaints",
        "title": "Help and complaints",
        "clauses": [
          "For help, students can use Support in the app or on the website. Anyone can write to {email}.",
          {
            "text": "You can also send a complaint about content, an account, a payment or your personal information to our Grievance Officer:",
            "officer": true
          },
          "Tell us your name and contact details, what happened, and where on BharatPath we can see it.",
          "We confirm that we have your complaint within 24 hours. We resolve complaints about content or accounts within 7 days, and complaints about payments or personal information within one month. We act faster when the law requires it, for example when a private image was shared without consent."
        ]
      },
      {
        "key": "law",
        "title": "Law and courts",
        "clauses": [
          "Indian law applies to these Terms.",
          "If we disagree about something, please write to us first and give us 30 days to settle it with you.",
          "If we cannot settle it, the courts in {city} will decide. A consumer can still go to any consumer commission that the law allows."
        ]
      },
      {
        "key": "changes",
        "title": "Changes to these Terms",
        "clauses": [
          "We may change these Terms. The date at the top shows when they last changed. If a change is important, we tell you by email or in BharatPath before it starts.",
          "If you do not agree with a change, stop using BharatPath and close your account. If you keep using BharatPath after the change starts, you accept it.",
          "We remind you of these Terms and our Privacy Policy as often as the law requires."
        ]
      },
      {
        "key": "general",
        "title": "Other terms",
        "clauses": [
          "These Terms, our Privacy Policy and the conditions we show for a particular feature or purchase are the whole agreement between us. If they differ, the conditions for that feature or purchase apply to it. If your organisation has signed a separate contract with us, that contract comes first.",
          "If a court finds that one part of these Terms is not valid, the rest still applies.",
          "If we do not act on something straight away, we can still act on it later.",
          "You may not transfer your rights under these Terms to anyone else. If another company takes over BharatPath, we may transfer ours to it, and we will tell you.",
          "This is an electronic record under the Information Technology Act, 2000. It does not need a signature.",
          "If we translate these Terms and the two versions differ, the English version applies."
        ]
      },
      {
        "key": "stores",
        "title": "If you use the app from an app store",
        "clauses": [
          "This section applies to the app you download from Apple’s App Store or Google Play. These Terms are between you and us only, not Apple or Google. We alone are responsible for the app and what is in it. The store’s own rules on using apps also apply.",
          "We give you a personal, non-transferable permission to use the app on devices you own or control. On Apple devices this means Apple-branded products, as the usage rules in the Apple Media Services Terms allow, including through Family Sharing and volume purchasing.",
          "We alone provide maintenance and support for the app. Apple has no obligation to provide any.",
          "We alone are responsible for any warranty. If the app fails to meet a warranty that applies, you may tell Apple, and Apple will refund what you paid it for the app, if anything. As far as the law allows, Apple has no other warranty obligation for the app.",
          "We, not Apple, are responsible for any claim about the app or your use of it, including claims about product liability, legal or regulatory requirements, consumer protection and privacy.",
          "We, not Apple, are responsible for investigating, defending and settling any claim that the app infringes someone’s intellectual property rights.",
          "You confirm that you are not in a country under a United States government embargo, or one it has named as supporting terrorism, and that you are not on any United States government list of prohibited or restricted people.",
          "When you use the app, follow the terms of other companies that apply to you, such as your mobile data plan.",
          "Apple and its subsidiaries are third-party beneficiaries of these Terms for the app. Once you accept them, Apple has the right to enforce them against you.",
          "Send questions, complaints and claims about the app to {company}, {address}, {email}, {phone}."
        ]
      },
      {
        "key": "contact",
        "title": "Contact us",
        "clauses": [
          "Write to us at {email}, call {phone}, or write to {company}, {address}."
        ]
      }
    ]
  }
];
