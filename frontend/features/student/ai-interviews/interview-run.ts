/**
 * One AI Interview for an employer, from its first question to its last answer.
 * Kept identical in the student portal and native client.
 *
 * An answer is recorded once and there are no retakes, so nothing here may lose
 * one: it is held until the server has it, however long the internet is away,
 * and the next question does not wait for it. The server decides everything
 * else: which questions, whether a recording can be used, and when time is up.
 */

export type AskedQuestion = { index: number; prompt: string; state: "ASKED" | "RECORDED" | "STORED" };
export type Take<Clip> = { index: number; clip: Clip; durationMs: number };

/** What a failed request means here. `again`: no answer, or not now. `closed`:
 * the interview is over. `redo`: the recording cannot be used. `stored`: the
 * server already has it. */
export type Trouble = "again" | "closed" | "redo" | "stored";

export type RunServer<Clip> = {
  /** Recording has started, and has finished. */
  begin: (index: number) => Promise<unknown>;
  recorded: (index: number) => Promise<unknown>;
  /** Asks the next question; every question asked so far comes back. */
  next: () => Promise<AskedQuestion[]>;
  /** Uploads an answer and has it kept. */
  send: (take: Take<Clip>) => Promise<unknown>;
  why: (error: unknown) => Trouble;
};

export type RunView = {
  phase: "preparing" | "reading" | "answering" | "sending" | "sent" | "closed";
  question: AskedQuestion | null;
  /** Changes each time a question is put, so the time to read starts afresh. */
  turn: number;
  /** This question again: its first recording could not be used. */
  redo: boolean;
  /** How many answers the server has. */
  stored: number;
  /** Answers still on this device only. */
  unsent: number[];
  /** Something did not get through and is being tried again. */
  waiting: boolean;
};

/** The next question can follow up the last answer only once it has arrived. */
const HEAR_FIRST_MS = 8_000;
const FIRST_RETRY_MS = 2_000;
const LONGEST_RETRY_MS = 30_000;

export function createRun<Clip>({ total, asked: already, server, changed, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }: {
  total: number;
  asked: AskedQuestion[];
  server: RunServer<Clip>;
  /** Draw `view()` again. */
  changed: () => void;
  wait?: (ms: number) => Promise<unknown>;
}) {
  let asked = [...already].sort((a, b) => a.index - b.index);
  let phase: RunView["phase"] = "preparing";
  let question: AskedQuestion | null = null;
  let turn = 0;
  let retrying = 0;
  let over = false;
  let moving = false;
  const held = new Map<number, Take<Clip>>();
  const refused = new Set<number>();
  const begun = new Map<number, Promise<unknown>>();
  let last: { noted: Promise<unknown>; sent: Promise<unknown> } | null = null;
  const wakers: (() => void)[] = [];

  const show = (next: RunView["phase"]) => {
    phase = next;
    changed();
  };

  const close = () => {
    if (over) return;
    over = true;
    question = null;
    show("closed");
  };

  const pause = (ms: number) => Promise.race([wait(ms), new Promise<void>((woken) => wakers.push(woken))]);

  /** Until it goes through, or can never go through. */
  async function keepTrying<T>(task: () => Promise<T>): Promise<T> {
    let delay = FIRST_RETRY_MS;
    let counted = false;
    try {
      while (!over) {
        try {
          return await task();
        } catch (error) {
          const trouble = server.why(error);
          if (trouble === "closed") close();
          if (trouble !== "again") throw error;
        }
        if (over) break;
        if (!counted) {
          counted = true;
          retrying += 1;
          changed();
        }
        await pause(delay);
        delay = Math.min(delay * 2, LONGEST_RETRY_MS);
      }
      throw new Error("The interview is over.");
    } finally {
      if (counted) {
        retrying -= 1;
        if (!over) changed();
      }
    }
  }

  const put = (next: AskedQuestion) => {
    question = next;
    turn += 1;
    show("reading");
  };

  /** The first question without an answer, else a new one, else the end. */
  async function move() {
    if (moving) return;
    moving = true;
    let heard = false;
    try {
      while (!over) {
        const open = asked.find((row) => row.state !== "STORED" && !held.has(row.index));
        if (open) return put(open);
        question = null;
        if (asked.length >= total) return show(held.size ? "sending" : "sent");
        show("preparing");
        if (last && !heard) {
          // The server gives no new question while it thinks one is unanswered.
          await last.noted;
          if (!over) await Promise.race([last.sent, pause(HEAR_FIRST_MS)]);
          heard = true;
          continue;
        }
        const before = asked.length;
        const rows = await keepTrying(server.next);
        const stored = new Set(asked.filter((row) => row.state === "STORED").map((row) => row.index));
        asked = rows.map((row) => (stored.has(row.index) ? { ...row, state: "STORED" as const } : row))
          .sort((a, b) => a.index - b.index);
        if (asked.length === before) await pause(FIRST_RETRY_MS);
      }
    } catch {
      // Closed: the page reads the interview again and says why.
    } finally {
      moving = false;
    }
  }

  async function send(take: Take<Clip>, started: Promise<unknown>) {
    await started;
    try {
      await keepTrying(() => server.send(take));
    } catch (error) {
      if (over) return;
      if (server.why(error) !== "stored") {
        held.delete(take.index);
        refused.add(take.index);
        changed();
        if (phase === "sending") void move();
        return;
      }
    }
    held.delete(take.index);
    asked = asked.map((row) => (row.index === take.index ? { ...row, state: "STORED" as const } : row));
    changed();
    if (phase === "sending") void move();
  }

  return {
    view: (): RunView => ({
      phase,
      question,
      turn,
      redo: question !== null && refused.has(question.index),
      stored: asked.filter((row) => row.state === "STORED").length,
      unsent: [...held.keys()].sort((a, b) => a - b),
      waiting: retrying > 0,
    }),
    start: () => void move(),
    /** Recording has started. */
    began() {
      if (phase !== "reading" || !question) return;
      const { index } = question;
      begun.set(index, server.begin(index).catch((error) => {
        if (server.why(error) === "closed") close();
      }));
      show("answering");
    },
    /** Recording has finished, and this is it. */
    took(clip: Clip, durationMs: number) {
      if (phase !== "answering" || !question) return;
      const { index } = question;
      const take = { index, clip, durationMs };
      held.set(index, take);
      refused.delete(index);
      const started = begun.get(index) ?? Promise.resolve();
      last = {
        noted: started.then(() => keepTrying(() => server.recorded(index))).catch(() => undefined),
        sent: send(take, started),
      };
      void move();
    },
    /** The camera or the microphone stopped: the take is gone, the question is not. */
    lost() {
      if (phase === "answering" && question) put(question);
    },
    /** The internet is back: try now rather than later. */
    wake() {
      wakers.splice(0).forEach((woken) => woken());
    },
    /** The page is closing. */
    stop() {
      over = true;
      wakers.splice(0).forEach((woken) => woken());
    },
  };
}

export type InterviewRun<Clip> = ReturnType<typeof createRun<Clip>>;
