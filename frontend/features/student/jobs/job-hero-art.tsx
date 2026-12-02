/**
 * The job page's backdrop (2026-12-01): soft lavender shapes behind the
 * header, a purple briefcase in the corner, and the wave behind the pinned
 * apply bar. Decorative only. The mobile app draws the same shapes
 * (`mobile-app/components/jobs/JobHeroArt.tsx`); change both together.
 */

/** The shapes behind the header; stretches to its box. */
export function JobHeroBackdrop({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
      viewBox="0 0 400 300"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="job-hero-wash" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F3F0FC" />
          <stop offset="1" stopColor="#FFFCF7" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="400" height="300" fill="url(#job-hero-wash)" />
      <path
        d="M168 0 C 152 66, 220 126, 312 138 S 400 186, 400 186 L 400 0 Z"
        fill="#ECE7FA"
        opacity="0.75"
      />
      <path
        d="M240 0 C 232 48, 280 90, 344 96 S 400 126, 400 126 L 400 0 Z"
        fill="#E3DCF7"
        opacity="0.7"
      />
    </svg>
  );
}

/** The briefcase, tilted, with three spark lines above it. */
export function JobBriefcaseArt({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none ${className}`}
      viewBox="0 0 200 180"
    >
      <defs>
        <linearGradient id="job-case-front" x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#7C6BDD" />
          <stop offset="1" stopColor="#5140B4" />
        </linearGradient>
        <linearGradient id="job-case-lid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8676E3" />
          <stop offset="1" stopColor="#6A58D0" />
        </linearGradient>
      </defs>
      <ellipse cx="114" cy="163" rx="56" ry="7" fill="#5F4DB2" opacity="0.14" />
      <g stroke="#5F4DB2" strokeWidth="5" strokeLinecap="round">
        <path d="M44 46 L52 58" />
        <path d="M62 32 L64 48" />
        <path d="M28 66 L42 69" />
      </g>
      <g transform="rotate(8 112 100)">
        <path
          d="M92 58 v-9 a11 11 0 0 1 11 -11 h20 a11 11 0 0 1 11 11 v9"
          fill="none"
          stroke="#4B3AA8"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <rect x="60" y="62" width="114" height="86" rx="16" fill="#3A2B8C" />
        <rect x="54" y="56" width="114" height="86" rx="16" fill="url(#job-case-front)" />
        <path d="M54 72 a16 16 0 0 1 16 -16 h82 a16 16 0 0 1 16 16 v20 h-114 Z" fill="url(#job-case-lid)" />
        <path d="M54 92 h114" stroke="#3B2C8E" strokeWidth="3" opacity="0.5" />
        <rect x="78" y="56" width="6" height="86" fill="#FFFFFF" opacity="0.1" />
        <rect x="138" y="56" width="6" height="86" fill="#FFFFFF" opacity="0.1" />
        <rect x="64" y="62" width="52" height="6" rx="3" fill="#FFFFFF" opacity="0.22" />
        <rect x="99" y="84" width="24" height="17" rx="4.5" fill="#EDE8FC" />
        <rect x="104" y="89" width="14" height="7" rx="2.5" fill="#C9BFF2" />
      </g>
    </svg>
  );
}

/** The soft wave above the pinned apply bar. */
export function JobFooterWave({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={`pointer-events-none absolute -top-[22px] left-0 h-6 w-full ${className}`}
      viewBox="0 0 400 24"
      preserveAspectRatio="none"
    >
      <path d="M0 24 C 100 2, 240 0, 400 14 L 400 24 Z" fill="#F1EDFB" />
    </svg>
  );
}
