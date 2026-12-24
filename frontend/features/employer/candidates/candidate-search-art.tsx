/** Decorative recruitment mark for the empty search state. */
export function CandidateSearchArt() {
  return (
    <svg viewBox="0 0 276 102" aria-hidden="true" className="mx-auto h-[72px] w-auto sm:h-[92px]">
      <defs>
        <linearGradient id="search-rim" x2="0.8" y2="1">
          <stop stopColor="#769bff" />
          <stop offset=".55" stopColor="#4769e9" />
          <stop offset="1" stopColor="#2545bc" />
        </linearGradient>
        <clipPath id="search-face">
          <circle cx="136" cy="44" r="33" />
        </clipPath>
        <clipPath id="search-left">
          <circle cx="47" cy="58" r="21" />
        </clipPath>
        <clipPath id="search-right">
          <circle cx="226" cy="45" r="22" />
        </clipPath>
      </defs>
      <path
        d="M19 66Q42 4 114 42M157 42Q218 -7 259 63"
        fill="none"
        stroke="#99b4e9"
        strokeWidth="1.6"
        strokeDasharray="3 5"
        strokeLinecap="round"
      />
      <path d="m80 64 2.2 6.9L89 73l-6.8 2.1L80 82l-2.1-6.9L71 73l6.9-2.1Z" fill="#f9aa4e" />
      <path d="m179 4 3.2 9.7L192 17l-9.8 3.2L179 30l-3.2-9.8L166 17l9.8-3.3Z" fill="#5274ed" />
      <path d="m64 11 1.8 5.2L71 18l-5.2 1.8L64 25l-1.8-5.2L57 18l5.2-1.8Z" fill="#90a8fa" />
      <circle cx="203" cy="73" r="3" fill="#99aeff" />
      <circle cx="19" cy="66" r="3.5" fill="#7190ef" />
      <circle cx="259" cy="63" r="3.5" fill="#f6a947" />
      <circle cx="47" cy="59" r="24.5" fill="#dce6fa" />
      <circle cx="47" cy="58" r="24" fill="white" />
      <g clipPath="url(#search-left)">
        <circle cx="47" cy="58" r="21" fill="#ffe6c3" />
        <path d="M26 83Q29 67 47 67T68 83" fill="#e18b36" />
        <path d="M42 62v7l5 5 5-5v-8" fill="#b86339" />
        <rect x="37" y="44" width="20" height="23" rx="10" fill="#da8856" />
        <path
          fill="#263656"
          d="M37 57q-5-12 3-13 3-6 14-2 8 1 3 15l-2-7-1-2q-6 4-14 2Zm2 2q3 3 8 2t9-3q-1 10-9 10t-8-9"
        />
        <g fill="none" stroke="#172844" strokeWidth="1.25">
          <rect x="39" y="53" width="7" height="5" rx="2" />
          <rect x="49" y="53" width="7" height="5" rx="2" />
          <path d="M46 55h3" />
        </g>
        <path d="M45 63q2 2 5 0" stroke="white" fill="none" strokeLinecap="round" />
      </g>
      <circle cx="226" cy="46" r="25.5" fill="#dce6fa" />
      <circle cx="226" cy="45" r="25" fill="white" />
      <g clipPath="url(#search-right)">
        <circle cx="226" cy="45" r="22" fill="#c0ede4" />
        <path d="M212 55q-1-32 14-28 15 0 14 28Z" fill="#273156" />
        <path d="M204 74q3-22 22-21 20 0 22 21" fill="#249a9b" />
        <path d="M222 48v7q4 7 8 0v-7" fill="#d88254" />
        <path d="M217 39q7-2 10-8 1 5 8 8 0 13-9 13t-9-13" fill="#f2aa7b" />
        <path d="M222 41v1m8-1v1" stroke="#29324d" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M224 46q2 2 4 0" stroke="#a15140" fill="none" strokeLinecap="round" />
      </g>
      <path d="m162 69 22 21" stroke="#233e9f" strokeWidth="14" strokeLinecap="round" />
      <path d="m166 71 18 17" stroke="url(#search-rim)" strokeWidth="12" strokeLinecap="round" />
      <path d="m172 74 13 12" stroke="#819ffe" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="136" cy="45" r="41" fill="#3047ab" />
      <circle cx="136" cy="43" r="40" fill="url(#search-rim)" />
      <circle cx="136" cy="44" r="35" fill="white" />
      <g clipPath="url(#search-face)">
        <circle cx="136" cy="44" r="33" fill="#dfebff" />
        <circle cx="148" cy="28" r="10" fill="#232d50" />
        <path d="M118 55q-5-35 18-35 22 1 18 35Z" fill="#202a49" />
        <path d="M103 86q3-29 33-29 29 0 32 29Z" fill="#4c67d8" />
        <path fill="#c6794b" d="M129 50v11l7 10 7-10V50Z" />
        <path d="M122 38q-4-3-4 1t5 6m26-7q5-3 5 1t-5 6" fill="#e59462" />
        <path d="M122 36q10-1 16-11 3 7 12 10v6q-1 15-14 15t-14-15Z" fill="#eea470" />
        <path
          d="M127 36q2-1.5 5-1m8 0q2-.5 5 1"
          fill="none"
          stroke="#492f30"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path d="M130 40v1m12-1v1" stroke="#253153" strokeWidth="2.6" strokeLinecap="round" />
        <path
          d="M132 47q4 5 8 0"
          stroke="#a04238"
          strokeWidth="1.6"
          fill="white"
          strokeLinecap="round"
        />
        <path d="m129 57 7 12-8-3-4-7Zm14 0-7 12 8-3 4-7Z" fill="white" />
        <circle cx="121" cy="46" r="1.8" fill="#ffd576" />
        <circle cx="151" cy="46" r="1.8" fill="#ffd576" />
      </g>
    </svg>
  );
}
