/** The time left, with the ring around it running out. */
import { timeLeft } from "./interview-words";

const SIZE = 84;
const RIM = 5;
const RADIUS = (SIZE - RIM) / 2;
const AROUND = 2 * Math.PI * RADIUS;

export function TimeRing({ leftMs, wholeMs, color }: { leftMs: number; wholeMs: number; color: string }) {
  const used = Math.min(1, Math.max(0, 1 - leftMs / wholeMs));
  return (
    <span role="timer" aria-label={`${timeLeft(leftMs)} left`} className="relative grid h-[84px] w-[84px] shrink-0 place-items-center">
      <svg width={SIZE} height={SIZE} fill="none" strokeWidth={RIM} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke="rgba(255,255,255,0.18)" />
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke={color} strokeLinecap="round"
          strokeDasharray={AROUND} strokeDashoffset={-AROUND * used} />
      </svg>
      <span className="text-[22px] font-semibold tabular-nums tracking-[-0.01em]">{timeLeft(leftMs)}</span>
    </span>
  );
}
