import type { ReactNode } from "react";

import { SignupFrame, Wordmark } from "./ui";
import { WelcomePanel } from "./welcome-panel";
import { WelcomeSlides } from "./welcome-slides";

interface WelcomeFrameProps {
  /** On a phone the slides come first and the form is the second page. A wide screen has the form at once. */
  form: boolean;
  onCreate: () => void;
  children: ReactNode;
}

/** The first page of a visitor who is not signed in. */
export function WelcomeFrame({ form, onCreate, children }: Readonly<WelcomeFrameProps>) {
  return (
    <>
      {!form && (
        <div className="flex min-h-dvh min-w-0 flex-col bg-[linear-gradient(180deg,#DFD6F8_0%,#EFEAFB_40%,#F7F4EC_80%)] lg:hidden">
          <div className="flex h-16 shrink-0 items-center justify-center px-5"><Wordmark /></div>
          <WelcomeSlides className="flex-1" />
          <WelcomePanel onCreate={onCreate} />
        </div>
      )}
      <div className={form ? "" : "max-lg:hidden"}><SignupFrame step="account" signIn>{children}</SignupFrame></div>
    </>
  );
}
