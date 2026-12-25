/** What a good picture looks like: the interview's own four corners around a
 * head and shoulders, lit from the front, with room above. */
export function FramingPicture({ className = "" }: { className?: string }) {
  return (
    <div role="img" aria-label="A face and shoulders in the middle of the picture, lit from the front" className={className}>
      <svg viewBox="0 0 328 216" className="block h-auto w-full" aria-hidden="true">
        <defs>
          <radialGradient id="framing-light" cx="50%" cy="38%" r="62%">
            <stop offset="0" stopColor="#7C6BD0" />
            <stop offset="1" stopColor="#2A2358" />
          </radialGradient>
        </defs>
        <rect width={328} height={216} rx={18} fill="url(#framing-light)" />
        <path d="M92 216C94 172 126 156 164 156C202 156 234 172 236 216Z" fill="#0A1931" />
        <path d="M147 128H181V160C181 170 147 170 147 160Z" fill="#E5D9FF" />
        <circle cx={164} cy={100} r={38} fill="#F4EEFF" />
        <path
          d="M80 60V46A18 18 0 0 1 98 28H112M216 28H230A18 18 0 0 1 248 46V60M248 156V170A18 18 0 0 1 230 188H216M112 188H98A18 18 0 0 1 80 170V156"
          stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" fill="none"
        />
      </svg>
    </div>
  );
}
