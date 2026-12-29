import { useId } from "react";

const INK = "#36236F";
const ACCENT = "#6954B3";

/** The app's own drawings (`mobile-app/components/cards/FeatureArt.tsx`), in the brand purple. */
export function FeatureArt({ kind, className }: Readonly<{ kind: "course" | "interview" | "jobs"; className?: string }>) {
  const id = useId();
  const gradient = `url(#${id})`;
  return (
    <svg viewBox="0 0 152 108" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="85%" y2="100%">
          <stop offset="0" stopColor="#B9A5F4" />
          <stop offset="1" stopColor={ACCENT} />
        </linearGradient>
      </defs>
      <ellipse cx="76" cy="93" rx="48" ry="5" fill={INK} opacity={0.12} />
      <path d="M24 26Q25 33 31 34Q25 35 24 42Q23 35 17 34Q23 33 24 26Z" fill="#FFCF61" stroke="#182441" strokeWidth={0.8} />
      <path d="M131 61Q132 66 137 67Q132 68 131 73Q130 68 125 67Q130 66 131 61Z" fill={ACCENT} />
      <circle cx="32" cy="52" r="2" fill={ACCENT} opacity={0.6} />
      <g stroke="#182441" strokeWidth={1.1} strokeLinejoin="round">
        {kind === "jobs" && (
          <>
            <path d="M55 45v-8a9 9 0 0 1 9-9h12a9 9 0 0 1 9 9v8" fill="none" stroke={INK} strokeWidth="5" />
            <rect x="32" y="43" width="76" height="49" rx="9" fill={gradient} />
            <path d="M32 60v-8a9 9 0 0 1 9-9h58a9 9 0 0 1 9 9v8q-38 15-76 0Z" fill="#513AA4" />
            <rect x="63" y="60" width="14" height="11" rx="3" fill="#FFCE6D" />
            <rect x="88" y="14" width="46" height="34" rx="7" fill="#FFF" />
            <path d="M101 39q-7-7-7-11a7 7 0 0 1 14 0q0 4-7 11Z" fill={ACCENT} />
            <circle cx="101" cy="28" r="2.4" fill="#FFF" />
            <path d="M114 25h13m-13 7h9" stroke="#C9BFF2" strokeWidth="3" strokeLinecap="round" />
            <circle cx="108" cy="84" r="12" fill="#FFC43D" />
            <path d="m102.5 84.5 4 4 7.5-8.5" fill="none" strokeWidth="2.8" strokeLinecap="round" />
          </>
        )}
        {kind === "course" && (
          <>
            <path d="M112 74H47a9 9 0 0 0 0 18h65Z" fill={INK} />
            <path d="M112 78H48a5 5 0 0 0 0 10h64Z" fill="#FFF9EC" />
            <path d="M81 78v18l6-4 6 4V78" fill="#FFAD30" />
            <rect x="46" y="58" width="73" height="17" rx="8" fill={gradient} />
            <path d="M46 61h60a5 5 0 0 1 0 10H46Z" fill="#fff" />
            <path d="M52 66H94M53 83H73" stroke="#D4CBED" strokeWidth="2" strokeLinecap="round" />
            <path d="M47 35v15q25 18 50 0V35Z" fill={INK} />
            <path d="M72 43v15q15-1 25-8V35Z" fill="#513AA4" />
            <path d="M28 30v4l44 18 44-18v-4Z" fill={INK} />
            <path d="M28 30 72 12l44 18-44 18Z" fill={gradient} />
            <path d="M73 30 108 36v12" fill="none" stroke="#FFBA45" strokeWidth="3" strokeLinejoin="round" />
            <ellipse cx="72" cy="30" rx="5" ry="3" fill="#FFE096" />
            <path d="M108 44q-4 3-5 13h10q-1-10-5-13" fill="#F59D19" />
            <circle cx="108" cy="45" r="3.5" fill="#FFD875" />
          </>
        )}
        {kind === "interview" && (
          <>
            <path d="M24 69v6m6-10v14m6-9v4m62-4v4m6-11v18m6-14v10m6-8v6" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" opacity={0.65} />
            <rect x="61" y="66" width="8" height="24" fill={INK} />
            <rect x="46" y="86" width="38" height="7" rx="3.5" fill={INK} />
            <path d="M42 44v7a23 23 0 0 0 46 0v-7" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
            <rect x="48" y="16" width="34" height="50" rx="17" fill={gradient} />
            <path d="M48 47h34v2a17 17 0 0 1-34 0Z" fill="#513AA4" />
            <path d="M50 31h8m-8 7h8m14-7h8m-8 7h8" stroke={INK} strokeWidth="3" strokeLinecap="round" />
            <circle cx="65" cy="55" r="3" fill="#FFCE6D" />
            <path d="M94 16h22a13 13 0 0 1 13 13v6a13 13 0 0 1-13 13h-12l-12 9 2-9a13 13 0 0 1-13-13v-6a13 13 0 0 1 13-13" fill="#FFF" />
            <path d="M93 30v4m6-8v12m6-16v20m6-14v8m6-6v4" stroke={ACCENT} strokeWidth="3" strokeLinecap="round" />
          </>
        )}
      </g>
    </svg>
  );
}
