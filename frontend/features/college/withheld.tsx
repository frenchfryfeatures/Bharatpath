/**
 * The server withholds a figure (`null`) while showing it could point at one
 * student. It is unknown, not nothing, so it is a dash and never a 0.
 */
export function figure(value: number | null | undefined): number | string {
  return value ?? "\u2014";
}

/** Why a page is full of dashes, and what fills it in. */
export function WithheldNote({ minCohortSize, linked }: Readonly<{ minCohortSize: number; linked?: number }>) {
  return (
    <p role="note" className="rounded-xl border border-[#e5e7ec] bg-[#f5f6f8] px-4 py-3 text-xs leading-5 text-[#5d6673]">
      {`These figures appear once ${minCohortSize} students are linked, so that nobody can be picked out of a small group.`}
      {linked === undefined ? null : ` ${linked} linked so far.`}
    </p>
  );
}
