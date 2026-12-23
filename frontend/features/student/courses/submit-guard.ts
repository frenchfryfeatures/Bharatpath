export type SubmitGuard = {
  /** Runs `work`, or returns undefined without running it while an earlier call is still going. */
  run: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  busy: () => boolean;
};

/**
 * One request at a time, whatever the taps. A disabled button is not enough: it is disabled on
 * the next render, and two presses can both land before that.
 */
export function createSubmitGuard(): SubmitGuard {
  let running = false;
  return {
    async run(work) {
      if (running) return undefined;
      running = true;
      try {
        return await work();
      } finally {
        running = false;
      }
    },
    busy: () => running,
  };
}
