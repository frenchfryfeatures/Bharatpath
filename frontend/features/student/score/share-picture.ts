import { UI_SCORE_MAX } from "@/features/student/formatters";

/** What the Bharatpath Card says. */
export interface CardWords {
  exact: number;
  band: string;
  /** Name, field of study and city. */
  details: string;
  /** "DEC 2026", or nothing when it is not known. */
  date: string;
}

export const CARD = { width: 1080, height: 1350 } as const;
const EDGE = 81;
const FONT = '"General Sans", sans-serif';

/** The picture's own purple, from the bottom left to the top right, for when it did not load. */
const PURPLES = ["#2A1A7E", "#3D2AA4", "#5F48D6"];
const LILAC = "#C9BCFB";
/** The picture behind the words. The app draws the same one (`components/cards/cardArtXml.ts`). */
export const CARD_ART = "/images/bharatpath-card.svg";

/** The words beside the picture: they say no more than the card. */
export function cardCaption({ exact, band }: Pick<CardWords, "exact" | "band">): string {
  const reached = `${exact}/${UI_SCORE_MAX} (${band})`;
  return `I reached ${reached} on BharatPath! Verify your Bharatpath Score and get discovered by top employers.`;
}

/** The same card in words, for somebody who cannot see the picture. */
export function cardInWords({ exact, band, details, date }: CardWords): string {
  return [`BharatPath. ${exact} / ${UI_SCORE_MAX}, ${band}`, details, ["Scored from my resume", date].filter(Boolean).join(", ")].filter(Boolean).join(". ");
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

/** Draws the card, over the purple alone when the picture did not load. What is on screen is this same picture, so sharing it says no more than they saw. */
export function drawCard(context: CanvasRenderingContext2D, words: CardWords, logo: CanvasImageSource | null, art: CanvasImageSource | null): void {
  const { width, height } = CARD;
  const inside = width - EDGE * 2;
  const logoSize = 96;
  const write = (text: string, x: number, y: number, weight: number, size: number, colour: string) => {
    context.font = `${weight} ${size}px ${FONT}`;
    context.fillStyle = colour;
    context.fillText(text, x, y);
    return context.measureText(text).width;
  };
  /** The largest size up to `size` at which it fits on one line. */
  const writeOne = (text: string, y: number, size: number, colour: string, available = inside) => {
    context.font = `700 ${size}px ${FONT}`;
    const fitted = Math.min(size, Math.floor((size * available) / Math.max(1, context.measureText(text).width)));
    return write(text, EDGE, y, 700, fitted, colour);
  };

  context.clearRect(0, 0, width, height);
  const purple = context.createLinearGradient(0, height, width, 0);
  PURPLES.forEach((colour, at) => purple.addColorStop(at / 2, colour));
  context.fillStyle = purple;
  context.fillRect(0, 0, width, height);
  if (art) context.drawImage(art, 0, 0, width, height);
  context.textBaseline = "alphabetic";

  if (logo) {
    // The logo's navy is lost on purple.
    context.fillStyle = "#FFFFFF";
    context.beginPath();
    context.roundRect(EDGE, EDGE, logoSize, logoSize, 24);
    context.fill();
    context.drawImage(logo, EDGE + 14, EDGE + 14, logoSize - 28, logoSize - 28);
  }
  const brand = EDGE + (logo ? logoSize + 24 : 0);
  const first = write("Bharat", brand, EDGE + 68, 700, 57, "#FFFFFF");
  write("Path", brand + first, EDGE + 68, 700, 57, "#FF8A26");

  // A calendar, as an outline, before the date.
  const foot = height - EDGE;
  context.strokeStyle = LILAC;
  context.lineWidth = 4;
  context.lineCap = "round";
  context.beginPath();
  context.roundRect(EDGE + 2, foot - 27, 34, 30, 6);
  for (const [x1, y1, x2, y2] of [[2, -16, 36, -16], [11, -33, 11, -23], [27, -33, 27, -23]]) {
    context.moveTo(EDGE + x1, foot + y1);
    context.lineTo(EDGE + x2, foot + y2);
  }
  context.stroke();
  write(["SCORED FROM MY RESUME", words.date].filter(Boolean).join(" · "), EDGE + 56, foot, 500, 34, LILAC);
  context.font = `500 44px ${FONT}`;
  const lines = words.details ? wrap(context, words.details, inside, 2) : [];
  let y = height - EDGE - 62;
  for (const line of [...lines].reverse()) {
    write(line, EDGE, y, 500, 44, "rgba(255,255,255,0.92)");
    y -= 58;
  }
  const divider = y - 12;
  context.fillStyle = "rgba(255,255,255,0.25)";
  context.fillRect(EDGE, divider, inside, 3);

  // The band, and the number above it, stand on the divider at the foot.
  const bandLine = divider - 56;
  const baseline = bandLine - 112;
  const maximum = `/ ${UI_SCORE_MAX}`;
  context.font = `500 48px ${FONT}`;
  const available = inside - context.measureText(maximum).width - 28;
  const number = writeOne(String(words.exact), baseline, 270, "#FFFFFF", available);
  write(maximum, EDGE + number + 28, baseline, 500, 48, LILAC);
  writeOne(words.band, bandLine, 80, "#FFD95A");
}
