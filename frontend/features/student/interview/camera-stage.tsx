"use client";

/**
 * The student's own picture, filling the window, with room for glass on top.
 * Used to set up and during the interview, so nothing jumps between the two.
 */
import { LoaderCircle, VideoOff } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { GlassBrand, GlassButton, GlassPanel } from "./glass";
import type { Camera, CameraState } from "./use-camera";

/** What the browser was asked for. */
export type Device = "camera" | "microphone" | "camera and microphone";

const trouble = (device: Device): Record<Exclude<CameraState, "on" | "asking">, { title: string; body: string }> => ({
  blocked: {
    title: `${device[0].toUpperCase()}${device.slice(1)} access is off`,
    body: `Allow the ${device} for this site from the address bar of your browser, then try again.`,
  },
  none: {
    title: `No ${device.replace(" and ", " or ")} found`,
    body: `Connect a ${device} and try again.`,
  },
  busy: {
    title: `The ${device} did not start`,
    body: `Close any other app or tab that is using the ${device}, then try again.`,
  },
  lost: {
    title: `The ${device.replace(" and ", " or ")} stopped`,
    body: "Check that it is still connected and allowed, then try again.",
  },
  unsupported: {
    title: `This browser cannot use the ${device}`,
    body: "Open Bharatpath in an up-to-date Chrome, Edge, Safari or Firefox.",
  },
});

const MOTION = `
  @keyframes bp-glass-arrive { from { opacity: 0; translate: 0 -14px; } }
  .bp-glass-arrive { animation: bp-glass-arrive 420ms cubic-bezier(0.22, 1, 0.36, 1); }
  @media (prefers-reduced-motion: reduce) {
    .bp-glass-arrive { animation: none; }
  }
`;

export function CameraStage({ label, camera, device = "camera", keepOpen = false, onBack, onUseAudio, hint, children }: {
  /** What this full window is, for a screen reader. */
  label: string;
  camera: Pick<Camera, "video" | "state" | "retry">;
  device?: Device;
  /** Show the controls whatever the camera does: an answer is being recorded
   * or is not saved yet, and losing the picture must not cost it. */
  keepOpen?: boolean;
  /** The way out while there is no camera. Setting up goes back. An interview
   * already paid for and started carries on with audio, and only then. */
  onBack?: () => void;
  onUseAudio?: () => void;
  /** What else can be done when it cannot be fixed. */
  hint?: string;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDialogElement>(null);
  const { video, state, retry } = camera;
  const more = hint ?? (onUseAudio ? "If it cannot be fixed, you can carry on with your voice only." : "");
  const wayOut = state === "asking" || state === "unsupported" ? "mt-3" : "";

  // A modal dialog, so nothing behind it can be reached or read.
  useLayoutEffect(() => {
    const element = stage.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  return createPortal(
    <dialog
      ref={stage}
      data-scroll-lock-root
      aria-label={label}
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        // Escape would close it with an answer half recorded.
        if (event.key === "Escape") event.preventDefault();
      }}
      onClose={(event) => {
        const element = event.currentTarget;
        if (event.target === element && element.isConnected && !element.open) element.showModal();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-[#06080E] p-0 font-sans text-white outline-none"
    >
      <style>{MOTION}</style>
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        aria-hidden="true"
        className={`absolute inset-0 h-full w-full -scale-x-100 object-cover object-top transition-opacity duration-500 ${state === "on" ? "" : "opacity-0"}`}
      />
      {/* The edges fall into shadow, so the glass sits in the picture. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(6,8,14,0.55),transparent_30%,transparent_60%,rgba(6,8,14,0.6))]"
      />
      <div className="relative flex h-full flex-col gap-3 px-3.5 pb-[max(14px,env(safe-area-inset-bottom))] pt-3.5 sm:px-6 sm:pt-5 lg:pb-6">
        {state === "on" || keepOpen ? children : (
          <>
            <div className="flex"><GlassBrand /></div>
            <div className="flex flex-1 items-center justify-center">
              <GlassPanel className="flex w-full max-w-[420px] flex-col items-center gap-3 rounded-[26px] p-7 text-center" role="status">
                {state === "asking" ? (
                  <>
                    <LoaderCircle size={30} className="animate-spin" aria-hidden="true" />
                    <h2 className="text-[20px] font-semibold leading-[26px]">Turning on your {device}</h2>
                    <p className="text-[15px] leading-[22px] text-white/80">If your browser asks, choose Allow.</p>
                  </>
                ) : (
                  <>
                    <VideoOff size={32} aria-hidden="true" />
                    <h2 className="text-[20px] font-semibold leading-[26px]">{trouble(device)[state].title}</h2>
                    <p className="text-[15px] leading-[22px] text-white/80">
                      {trouble(device)[state].body}
                      {more && ` ${more}`}
                    </p>
                    {state !== "unsupported" && <GlassButton className="mt-3" onClick={retry}>Try again</GlassButton>}
                  </>
                )}
                {onBack && <GlassButton quiet className={wayOut} onClick={onBack}>Go back</GlassButton>}
                {onUseAudio && state !== "asking" && <GlassButton quiet className={wayOut} onClick={onUseAudio}>Continue with audio</GlassButton>}
              </GlassPanel>
            </div>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

const CORNERS = ["left-0 top-0", "right-0 top-0 rotate-90", "bottom-0 right-0 rotate-180", "bottom-0 left-0 -rotate-90"];

/** The four corners around the student's face, amber while something needs
 * fixing. They are steady: students are told they are recorded, and nothing
 * here marks each picture (the client, 2026-12-24). */
export function CameraFrame({ fix = false, children }: { fix?: boolean; children?: ReactNode }) {
  return (
    <div className="relative mx-auto flex min-h-[110px] w-full flex-1 flex-col justify-end sm:max-w-[min(100%,560px)]">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-colors ${fix ? "text-[#FFC76B] opacity-95" : "text-white opacity-60"}`}
      >
        {CORNERS.map((place) => (
          <svg key={place} width={44} height={44} fill="none" className={`absolute ${place}`}>
            <path d="M2 42V24A22 22 0 0 1 24 2H42" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
          </svg>
        ))}
      </div>
      {children}
    </div>
  );
}
