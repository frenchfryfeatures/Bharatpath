import type { ReactNode } from "react";

import { Wordmark } from "./ui";
import { WelcomePanel } from "./welcome-panel";
import { WelcomeSlides } from "./welcome-slides";

interface WelcomeFrameProps {
  /** On a phone the form is the second page. A wide screen shows both side by side. */
  form: boolean;
  onCreate: () => void;
  children: ReactNode;
}

/** The first page of a visitor who is not signed in. */
export function WelcomeFrame({ form, onCreate, children }: Readonly<WelcomeFrameProps>) {
  return (
    <div className="min-h-dvh bg-[#FFFCF7] text-[#0A1931] lg:grid lg:grid-cols-2">
      <aside
        className={`${form ? "hidden" : "flex"} min-h-dvh min-w-0 flex-col bg-[linear-gradient(180deg,#DFD6F8_0%,#EFEAFB_40%,#F7F4EC_80%)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:min-h-0 lg:overflow-y-auto`}
      >
        <div className="flex h-16 shrink-0 items-center justify-center px-5 lg:justify-start lg:px-8"><Wordmark /></div>
        <WelcomeSlides className="flex-1 lg:pb-8" />
        <div className="lg:hidden"><WelcomePanel onCreate={onCreate} /></div>
      </aside>
      <main className={`${form ? "" : "hidden"} min-w-0 lg:block`}>
        <div className="mx-auto w-full max-w-[520px] px-5 pb-10 lg:pt-10">{children}</div>
      </main>
    </div>
  );
}
