export const JOB_CAROUSEL_GAP = 12;

export function jobCarouselLayout(availableWidth: number, reserveNextCardSpace: boolean) {
  const nextCardSpace = reserveNextCardSpace ? JOB_CAROUSEL_GAP + 16 : 0;
  return {
    width: Math.min(440, Math.max(1, availableWidth - nextCardSpace)),
  };
}

export type JobCarouselLayout = ReturnType<typeof jobCarouselLayout>;
