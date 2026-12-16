/** The desktop width of the candidate filter panel, in CSS pixels. */
export const PANEL_WIDTH = { default: 268, min: 240, max: 480 } as const;

/** What the candidate cards keep beside the panel, however far it is dragged. */
const MIN_LIST_WIDTH = 480;

const KEY_STEP = 16;
const KEY_STEP_LARGE = 48;

/** The widest the panel may be in a container (cards + panel) of this width. */
export function maxPanelWidth(containerWidth: number): number {
  return Math.max(
    PANEL_WIDTH.min,
    Math.min(PANEL_WIDTH.max, containerWidth - MIN_LIST_WIDTH),
  );
}

export function clampPanelWidth(
  width: number,
  max: number = PANEL_WIDTH.max,
): number {
  return Math.round(Math.min(Math.max(width, PANEL_WIDTH.min), max));
}

export function parsePanelWidth(stored: string | null): number {
  const width = Number.parseFloat(stored ?? "");
  return Number.isFinite(width) ? clampPanelWidth(width) : PANEL_WIDTH.default;
}

/**
 * The width a key on the resize handle asks for, or null for a key it ignores.
 * The handle is the panel's left edge, so moving left makes the panel wider.
 */
export function widthForKey(
  key: string,
  current: number,
  max: number,
  large = false,
): number | null {
  const step = large ? KEY_STEP_LARGE : KEY_STEP;

  switch (key) {
    case "ArrowLeft":
      return clampPanelWidth(current + step, max);
    case "ArrowRight":
      return clampPanelWidth(current - step, max);
    case "Home":
      return PANEL_WIDTH.min;
    case "End":
      return max;
    case "Enter":
      return PANEL_WIDTH.default;
    default:
      return null;
  }
}
