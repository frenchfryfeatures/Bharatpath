/** Reordering rows with the browser's own drag and drop, or the arrow keys. */

import { useState, type DragEvent } from "react";

import { moveTo } from "./order";

export function useDragOrder(enabled: boolean) {
  // Only rows of the same list take each other: a module never lands among lessons.
  const [dragged, setDragged] = useState<{ list: string; id: string } | null>(null);

  return function row(list: string, id: string, ids: string[], save: (ids: string[]) => void) {
    const move = (moved: string, index: number) => {
      const next = enabled ? moveTo(ids, moved, index) : null;
      if (next) save(next);
    };
    return {
      /** On the part that is picked up. */
      source: enabled
        ? {
            draggable: true,
            onDragStart: (event: DragEvent) => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", id); // Firefox needs data to start a drag
              setDragged({ list, id });
            },
            onDragEnd: () => setDragged(null),
          }
        : {},
      /** On the whole row it can be dropped on. */
      target: {
        onDragOver: (event: DragEvent) => {
          if (dragged?.list !== list) return;
          event.preventDefault();
          event.stopPropagation();
        },
        onDrop: (event: DragEvent) => {
          if (dragged?.list !== list) return;
          event.preventDefault();
          event.stopPropagation();
          move(dragged.id, ids.indexOf(id));
          setDragged(null);
        },
      },
      /** One place up or down, for the keyboard. */
      step: (by: -1 | 1) => move(id, ids.indexOf(id) + by),
    };
  };
}

export type RowOrder = ReturnType<ReturnType<typeof useDragOrder>>;
