"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { BadgeCheck, ChevronLeft, ChevronRight, Footprints, Megaphone, Pause, Play, Smile, Sprout } from "lucide-react";

import { FeatureArt } from "./feature-art";
import styles from "./welcome-slides.module.css";
import { MOVE_MS, SLIDE_MS, WELCOME_SLIDES } from "./welcome-words";

const COUNT = WELCOME_SLIDES.length;
const NOTE_ICON = { profile: Sprout, jobs: BadgeCheck, interview: Smile, course: Footprints, news: Megaphone } as const;
/** How far a finger goes, in px, before the slide goes with it. */
const SWIPE = 48;

const CONTROL =
  "grid size-10 cursor-pointer place-items-center rounded-full bg-white/70 text-[#4A3E8F] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]";

function SlidePicture({ picture }: Readonly<{ picture: (typeof WELCOME_SLIDES)[number]["picture"] }>) {
  if (picture !== "profile" && picture !== "news") return <FeatureArt kind={picture} className="h-full w-full" />;
  return (
    <Image
      src={`/images/onboarding/${picture === "profile" ? "intro-hero" : "notify-bell"}.webp`}
      alt=""
      width={900}
      height={600}
      priority={picture === "profile"}
      draggable={false}
      className="h-full w-full object-contain"
    />
  );
}

/** Where a slide waits: on show, one step to either side, or out of the way of those moving. */
function place(slide: number, shown: number): { x: number; moves: boolean } {
  const ahead = (slide - shown + COUNT) % COUNT;
  if (ahead === 0) return { x: 0, moves: true };
  if (ahead === 1) return { x: 100, moves: true };
  if (ahead === COUNT - 1) return { x: -100, moves: true };
  return { x: ahead * 2 < COUNT ? 200 : -200, moves: false };
}

/**
 * Five slides that go round by themselves. A mouse over them, a finger on them,
 * the keyboard inside them, another tab and the pause button all hold them, and
 * nothing moves by itself for somebody who asked for less motion.
 */
export function WelcomeSlides({ className = "" }: Readonly<{ className?: string }>) {
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [away, setAway] = useState(false);
  /** How far a finger has moved them, in px. Null: none is on them. */
  const [drag, setDrag] = useState<number | null>(null);
  const from = useRef(0);

  useEffect(() => {
    const look = () => setAway(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  const go = (by: 1 | -1) => setAt((now) => (now + by + COUNT) % COUNT);
  const held = paused || away || drag !== null;

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    from.current = event.clientX;
    setDrag(0);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag === null) return;
    const far = event.clientX - from.current;
    // Theirs until they let go, even outside the slides.
    if (Math.abs(far) > 8) event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag(far);
  };
  const letGo = (event: PointerEvent<HTMLDivElement>) => {
    if (drag === null) return;
    const far = event.type === "pointercancel" ? 0 : event.clientX - from.current;
    setDrag(null);
    if (Math.abs(far) >= SWIPE) go(far < 0 ? 1 : -1);
  };

  return (
    <section aria-roledescription="carousel" aria-label="About BharatPath" className={`${styles.slides} flex min-w-0 flex-col ${className}`}>
      <div aria-hidden="true" className="mx-auto flex w-full max-w-[420px] gap-1.5 px-6">
        {WELCOME_SLIDES.map((slide, i) => (
          <span key={slide.title} className="h-1 flex-1 overflow-hidden rounded-full bg-[#5F4DB2]/18">
            {i < at && <span className="block h-full rounded-full bg-[#5F4DB2]" />}
            {i === at && (
              <span
                className={`${styles.timer} block h-full rounded-full bg-[#5F4DB2]`}
                // Left out when nothing holds them: the stylesheet still may.
                style={{ animationDuration: `${SLIDE_MS}ms`, ...(held ? { animationPlayState: "paused" } : {}) }}
                onAnimationEnd={() => go(1)}
              />
            )}
          </span>
        ))}
      </div>

      <div
        className="grid flex-1 cursor-grab touch-pan-y content-center overflow-hidden py-4 select-none active:cursor-grabbing"
        aria-live={paused ? "polite" : "off"}
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={letGo}
        onPointerCancel={letGo}
      >
        {WELCOME_SLIDES.map((slide, i) => {
          const Icon = NOTE_ICON[slide.picture];
          const { x, moves } = place(i, at);
          return (
            <div
              key={slide.title}
              role="group"
              aria-roledescription="slide"
              aria-label={`Slide ${i + 1} of ${COUNT}`}
              aria-hidden={i !== at}
              // One on top of the other, so the row is as tall as the tallest and nothing under it jumps.
              className="col-start-1 row-start-1 flex flex-col items-center justify-center px-6 text-center ease-out motion-reduce:!transition-none"
              style={{
                transform: `translateX(calc(${x}% + ${drag ?? 0}px))`,
                transition: moves && drag === null ? `transform ${MOVE_MS}ms cubic-bezier(0.33, 1, 0.68, 1)` : "none",
              }}
            >
              <div className="relative grid aspect-[3/2] w-[min(100%,300px)] place-items-center max-sm:w-[min(100%,34vh)] lg:w-[min(100%,380px,48vh)]">
                <span aria-hidden="true" className="absolute aspect-square h-full rounded-full bg-white/60" />
                <div className="relative h-full w-full"><SlidePicture picture={slide.picture} /></div>
              </div>
              <h2 className="m-0 mt-5 text-[24px] font-semibold leading-[30px] tracking-[-0.02em] text-[#0A1931] sm:text-[26px] sm:leading-8">{slide.title}</h2>
              <p className="m-0 mt-2 max-w-[320px] text-[14px] leading-[22px] text-[#3A4761] sm:max-w-[360px] sm:text-[15px]">{slide.text}</p>
              <p className="m-0 mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium leading-[18px] text-[#4A3E8F]">
                <Icon size={16} strokeWidth={1.75} className="shrink-0 text-[#5F4DB2]" aria-hidden="true" />
                {slide.note}
              </p>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-center gap-2 pb-3">
        <button type="button" aria-label="Previous slide" onClick={() => go(-1)} className={CONTROL}><ChevronLeft size={18} aria-hidden="true" /></button>
        <button type="button" aria-label={paused ? "Play slides" : "Pause slides"} onClick={() => setPaused((now) => !now)} className={`${CONTROL} motion-reduce:hidden`}>
          {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
        </button>
        <button type="button" aria-label="Next slide" onClick={() => go(1)} className={CONTROL}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </section>
  );
}
