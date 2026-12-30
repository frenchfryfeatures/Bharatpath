"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Copy, Download, Share2 } from "lucide-react";

import logo from "@/assets/bharatpath-icon.png";
import { Skeleton } from "@/components/common/loading";
import { PillButton } from "@/features/student/components";
import { bandLabel } from "@/features/student/formatters";
import { StudentPage, StudentTopBar } from "@/features/student/shell";
import { showErrorFeedback, showSuccessFeedback } from "@/lib/feedback/success-feedback";
import {
  useGetResumeVersionQuery,
  useGetResumeVersionsQuery,
  useGetStudentProfileQuery,
  type useGetStudentScoreQuery,
} from "@/store/student";

import { CARD, CARD_ART, cardCaption, cardInWords, drawCard, loadCardFonts, type CardWords } from "./share-picture";

const FILE_NAME = "bharatpath-card.png";
/** "DEC 2026", as on the app's card. American, because the Indian one says "Sept". */
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const never = () => () => {};
const canSharePictures = () =>
  typeof navigator.share === "function" && navigator.canShare?.({ files: [new File([], FILE_NAME, { type: "image/png" })] }) === true;

/** What the card says about them, from the resume that is theirs now and the profile. */
type Score = NonNullable<ReturnType<typeof useGetStudentScoreQuery>["data"]>;

function useCardWords(score: Score) {
  const profile = useGetStudentProfileQuery();
  const versions = useGetResumeVersionsQuery();
  const current = versions.data?.find((version) => version.current);
  const version = useGetResumeVersionQuery(current?.resumeVersionId ?? "", { skip: !current });

  const value = score.value;
  const resume = version.data?.structuredResume;
  const study = resume?.education?.[0];
  const details = [
    profile.data?.fullName || resume?.full_name,
    study?.field_of_study || study?.qualification,
    resume?.location?.split(",")[0] || profile.data?.city,
  ].map((part) => part?.trim()).filter(Boolean).join(" · ");
  const scoredOn = current?.confirmedAt ?? current?.createdAt ?? score.computedAt;
  const words: CardWords | null = value === null ? null : {
    exact: value,
    band: bandLabel(score.band),
    details,
    date: scoredOn ? MONTH.format(new Date(scoredOn)).toUpperCase() : "",
  };
  return {
    words,
    // The card is drawn once, with everything it will say.
    loading: profile.isLoading || versions.isLoading || version.isLoading,
  };
}

/** Their Bharatpath Card. It is drawn in the browser: nothing is uploaded, and no public link is made. */
export function ShareCard({ score, backHref }: { readonly score: Score; readonly backHref?: string }) {
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = useSyncExternalStore(never, canSharePictures, () => false);
  const { words, loading } = useCardWords(score);
  const said = words ? JSON.stringify(words) : null;

  useEffect(() => {
    if (loading || !said) return;
    let live = true;
    // The card is still a card without its pictures.
    const load = (src: string) => {
      const image = new Image();
      image.src = src;
      return image.decode().then(() => image, () => null);
    };
    void Promise.all([loadCardFonts(), load(logo.src), load(CARD_ART)]).then(([, icon, art]) => {
      const context = canvas.current?.getContext("2d");
      if (!live || !context) return;
      drawCard(context, JSON.parse(said) as CardWords, icon, art);
      setDrawn(true);
    });
    return () => { live = false; };
  }, [loading, said]);

  const pictureOf = () => new Promise<Blob>((resolve, reject) => {
    if (!canvas.current) reject(new Error("no card"));
    else canvas.current.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture"))), "image/png");
  });

  async function share() {
    if (!words) return;
    setBusy(true);
    try {
      const file = new File([await pictureOf()], FILE_NAME, { type: "image/png" });
      await navigator.share({ files: [file], text: cardCaption(words) });
    } catch (failure) {
      // Closing the list of apps is not a failure.
      if ((failure as { name?: unknown })?.name !== "AbortError") showErrorFeedback("Your card could not be shared. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setBusy(true);
    try {
      const url = URL.createObjectURL(await pictureOf());
      const link = document.createElement("a");
      link.href = url;
      link.download = FILE_NAME;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch {
      showErrorFeedback("Your card could not be downloaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!words) return;
    try {
      await navigator.clipboard.writeText(cardCaption(words));
      showSuccessFeedback("Text copied.");
    } catch {
      showErrorFeedback("The text could not be copied. Please try again.");
    }
  }

  return (
    <StudentPage>
      <StudentTopBar title="Share your Bharatpath Card" backHref={backHref} />
      {loading || !words ? (
        <div role="status" className="mx-auto w-full max-w-[380px]">
          <span className="sr-only">Loading your Bharatpath Card</span>
          <Skeleton width="100%" height={460} radius={26} />
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-[380px] gap-5 md:max-w-[820px] md:grid-cols-[380px_minmax(0,1fr)] md:items-center md:gap-8">
          <canvas ref={canvas} width={CARD.width} height={CARD.height} role="img" aria-label={cardInWords(words)}
            className="block h-auto w-full rounded-[26px] bg-[#5F4DB2] shadow-[0_18px_40px_rgba(10,25,49,0.22)]" />
          <div className="flex flex-col gap-4">
            {picture ? (
              <PillButton onClick={() => void share()} disabled={!drawn || busy} className="w-full"><Share2 size={18} aria-hidden="true" /> Share</PillButton>
            ) : (
              <>
                <PillButton onClick={() => void download()} disabled={!drawn || busy} className="w-full"><Download size={18} aria-hidden="true" /> Download picture</PillButton>
                <PillButton variant="secondary" onClick={() => void copy()} className="w-full"><Copy size={18} aria-hidden="true" /> Copy text</PillButton>
              </>
            )}
          </div>
        </div>
      )}
    </StudentPage>
  );
}
