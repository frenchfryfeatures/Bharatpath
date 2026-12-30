import { useState } from "react";

import type { BoardPage, Filters } from "./board-filters";

interface Board<T> {
  pages: BoardPage<T>[];
}

interface Kept<T> {
  board: Board<T>;
  /** What it was asked with, which is what an empty list has to speak about. */
  asked: Filters;
  /** False once another question failed: these rows are not the answer to it. */
  shown: boolean;
}

/**
 * The last answer, which stays on screen until the next one. `board` is the answer to
 * these very `filters`, when there is one. `counts` and `companies` are the last known.
 */
export function useKeptBoard<T>(board: Board<T> | undefined, filters: Filters, failed: boolean) {
  const [kept, keep] = useState<Kept<T> | null>(null);
  let now = kept;
  if (board) {
    if (kept?.board !== board || !kept.shown) now = { board, asked: filters, shown: true };
  } else if (failed && kept?.shown) {
    now = { ...kept, shown: false };
  }
  if (now !== kept) keep(now);

  return {
    pages: now?.shown ? now.board.pages : [],
    asked: now?.shown ? now.asked : null,
    counts: now?.board.pages[0]?.counts,
    companies: now?.board.pages[0]?.companies ?? [],
  };
}
