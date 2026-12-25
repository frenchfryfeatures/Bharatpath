import { Bell } from "lucide-react";

import { AccentTitle } from "@/components/marketing/accent-title";
import { AppBadges } from "@/components/marketing/app-badges";
import { Photo, type PhotoName } from "@/components/marketing/photography";

/** Alerts the app really sends, in its own words: a test holds them to `in_app.*`. */
const NOTES = [
  { when: "2 min ago", text: "A hospital in Nagpur would like to interview you on 14 January." },
  { when: "Yesterday", text: "A hospital in Nagpur shortlisted your application." },
  { when: "Mon", text: "A diagnostics company has shortlisted you for a job. Accept or decline." },
];

/** The app band: download links, and what the app is for, shown rather than listed. */
export function AppDownload({ photo }: { photo: PhotoName }) {
  return (
    <section aria-labelledby="app-heading" className="shell py-6 sm:py-8">
      <div className="relative grid gap-7 overflow-hidden bp-on-dark rounded-[28px] bg-purple p-6 text-white sm:p-8 lg:grid-cols-2 lg:items-center lg:gap-8 lg:px-10">
        <div>
          <h2 id="app-heading" className="bp-h2">
            <AccentTitle text="Your job search, *in your pocket*" />
          </h2>
          <p className="mt-4 max-w-[46ch] text-[17px] text-white/90">
            Apply from your phone, hear the moment an application moves, practise interviews out loud and keep your streak going.
          </p>
          <div className="mt-6">
            <AppBadges tone="light" />
          </div>
        </div>
        <div className="relative min-w-0">
          <div className="relative ml-auto h-[260px] w-[88%] overflow-hidden rounded-[24px] sm:h-[300px] sm:w-[64%] lg:h-[320px]"><Photo name={photo} sizes="(max-width: 639px) 80vw, (max-width: 1023px) 60vw, 25vw" /></div>
        <ul data-ui inert className="relative -mt-24 w-full space-y-2 sm:-mt-36 lg:-mt-44" aria-label="Example notifications from the app">
          {NOTES.map((n, i) => (
            <li key={n.text} className={`bp-mock flex w-[86%] items-start gap-3 rounded-[18px] bg-paper p-3 text-ink shadow-[0_8px_24px_rgba(46,38,103,0.2)] sm:w-[72%] sm:max-w-[360px] ${i === 1 ? "ml-[7%] sm:ml-[10%]" : i === 2 ? "ml-[14%] sm:ml-[20%]" : ""}`}>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-lavender text-purple">
                <Bell className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-medium leading-snug">{n.text}</span>
                <span className="mt-0.5 block text-[13px] text-muted">BharatPath · {n.when}</span>
              </span>
            </li>
          ))}
        </ul>
        </div>
      </div>
    </section>
  );
}
