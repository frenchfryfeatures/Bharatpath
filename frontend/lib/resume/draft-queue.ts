export type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Saves a form while it is typed in: one save at a time, once the typing
 * stops, and always the latest. Two saves at once could land in the wrong
 * order. The app has the same queue (`resumeDraftQueue.ts`), held equal by a test.
 */
export class DraftQueue<T> {
  private latest: T;
  private savedKey: string | null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly write: (value: T) => Promise<unknown>;
  private readonly onStatus: (state: SaveState, error?: unknown) => void;
  private readonly delay: number;

  /** `saved`: the server already holds `initial`. */
  constructor(
    initial: T,
    saved: boolean,
    write: (value: T) => Promise<unknown>,
    onStatus: (state: SaveState, error?: unknown) => void,
    delay = 700,
  ) {
    this.latest = initial;
    this.savedKey = saved ? JSON.stringify(initial) : null;
    this.write = write;
    this.onStatus = onStatus;
    this.delay = delay;
  }

  get value(): T {
    return this.latest;
  }

  /** Something here has not reached the server. */
  get dirty(): boolean {
    return JSON.stringify(this.latest) !== this.savedKey;
  }

  update(value: T): void {
    this.latest = value;
    this.dispose();
    if (!this.dirty) return;
    if (!this.running) this.onStatus("idle");
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch(() => { /* onStatus has the reason. */ });
    }, this.delay);
  }

  /** Save now, and wait for it. Rejects with the reason when it cannot. */
  async flush(): Promise<void> {
    this.dispose();
    if (this.running) {
      await this.running;
      return this.flush();
    }
    if (!this.dirty) return;
    this.running = this.drain();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }

  /** Forget the save that is waiting. One already sent goes on. */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async drain(): Promise<void> {
    try {
      // What was typed during a save goes next.
      while (this.dirty) {
        const value = this.latest;
        const key = JSON.stringify(value);
        this.onStatus("saving");
        await this.write(value);
        this.savedKey = key;
      }
      this.onStatus("saved");
    } catch (error) {
      this.onStatus("error", error);
      throw error;
    }
  }
}
