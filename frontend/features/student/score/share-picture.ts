import { UI_SCORE_MAX } from "@/features/student/formatters";

/** What the Bharatpath Card says. */
export interface CardWords {
  /** Null while the switch is off: then the number is nowhere on the card. */
  exact: number | null;
  band: string;
  /** Name, field of study and city. */
  details: string;
  /** "DEC 2026", or nothing when it is not known. */
  date: string;
}

export const CARD = { width: 1080, height: 1350 } as const;
const EDGE = 84;
const FONT = '"General Sans", sans-serif';

/** The words beside the picture: they say no more than the card. */
export function cardCaption({ exact, band }: Pick<CardWords, "exact" | "band">): string {
  const reached = exact === null ? `${band} band` : `${exact}/${UI_SCORE_MAX} (${band})`;
  return `I reached ${reached} on BharatPath! Verify your Bharatpath Score and get discovered by top employers.`;
}

/** The same card in words, for somebody who cannot see the picture. */
export function cardInWords({ exact, band, details, date }: CardWords): string {
  return [`BharatPath. ${exact === null ? band : `${exact} / ${UI_SCORE_MAX}, ${band}`}`, details, ["Scored from my resume", date].filter(Boolean).join(", ")].filter(Boolean).join(". ");
}

/** The first drawing would be in another font without this: a canvas does not wait for ours. */
export async function loadCardFonts(): Promise<void> {
  await Promise.all([500, 600, 700].map((weight) => document.fonts.load(`${weight} 48px "General Sans"`))).catch(() => undefined);
}

/** Up to `most` lines that fit, the last one shortened when there is more. */
function wrap(context: CanvasRenderingContext2D, text: string, width: number, most: number): string[] {
  const lines = [""];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (context.measureText(longer).width <= width || !lines[lines.length - 1]) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  const shown = lines.slice(0, most);
  let last = shown[shown.length - 1];
  const cut = lines.length > most;
  if (!cut && context.measureText(last).width <= width) return shown;
  while (last && context.measureText(`${last}…`).width > width) last = last.slice(0, -1);
  shown[shown.length - 1] = `${last.trimEnd()}…`;
  return shown;
}

/** Draws the card. What is on screen is this same picture, so sharing it says no more than they saw. */
export function drawCard(context: CanvasRenderingContext2D, words: CardWords, logo: CanvasImageSource | null): void {
  const { width, height } = CARD;
  const inside = width - EDGE * 2;
  const write = (text: string, x: number, y: number, weight: number, size: number, colour: string) => {
    context.font = `${weight} ${size}px ${FONT}`;
    context.fillStyle = colour;
    context.fillText(text, x, y);
    return context.measureText(text).width;
  };
  /** The largest size up to `size` at which it fits on one line. */
  const writeOne = (text: string, y: number, size: number, colour: string) => {
    context.font = `700 ${size}px ${FONT}`;
    const fitted = Math.min(size, Math.floor((size * inside) / Math.max(1, context.measureText(text).width)));
    return write(text, EDGE, y, 700, fitted, colour);
  };

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#5F4DB2";
  context.fillRect(0, 0, width, height);
  context.textBaseline = "alphabetic";

  if (logo) context.drawImage(logo, EDGE, EDGE, 80, 80);
  const brand = EDGE + (logo ? 104 : 0);
  const first = write("Bharat", brand, EDGE + 58, 700, 52, "#FFFFFF");
  write("Path", brand + first, EDGE + 58, 700, 52, "#FF8A26");

  write(["SCORED FROM MY RESUME", words.date].filter(Boolean).join(" · "), EDGE, height - EDGE, 500, 34, "rgba(255,255,255,0.72)");
  context.font = `500 44px ${FONT}`;
  const lines = words.details ? wrap(context, words.details, inside, 2) : [];
  let y = height - EDGE - 62;
  for (const line of [...lines].reverse()) {
    write(line, EDGE, y, 500, 44, "rgba(255,255,255,0.92)");
    y -= 58;
  }
  context.fillStyle = "rgba(255,255,255,0.25)";
  context.fillRect(EDGE, y - 12, inside, 3);
  y -= 66;

  if (words.exact === null) {
    writeOne(words.band, y, 140, "#FFFFFF");
    return;
  }
  writeOne(words.band, y, 76, "#FFFFFF");
  const number = write(String(words.exact), EDGE, y - 108, 700, 248, "#FFFFFF");
  write(`/ ${UI_SCORE_MAX}`, EDGE + number + 28, y - 108, 500, 52, "rgba(255,255,255,0.75)");
}
