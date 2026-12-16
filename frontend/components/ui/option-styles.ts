export const optionPanel =
  "rounded-[14px] border border-[#DDD6F0] bg-white p-[5px] shadow-[0_10px_32px_rgba(43,30,89,0.14)]";

export function optionRow(selected: boolean, disabled = false) {
  const base =
    "flex min-h-[38px] w-full items-center justify-between gap-2 rounded-[9px] px-3 py-2 text-left text-[13px] leading-5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7560C8]";
  if (disabled) return base + " cursor-not-allowed text-[#A3ABBA]";
  return (
    base +
    (selected
      ? " cursor-pointer bg-[#F0EBFB] font-semibold text-[#503B9C]"
      : " cursor-pointer font-medium text-[#24334B] hover:bg-[#F6F3FC] focus-visible:bg-[#F6F3FC]")
  );
}
