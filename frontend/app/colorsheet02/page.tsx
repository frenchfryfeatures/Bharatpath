import type { Metadata } from "next";
import Link from "next/link";
import { Montserrat } from "next/font/google";

import { BrandIcon } from "@/components/common/brand-icon";

import { CopyHex } from "./copy-hex";
import s from "./colorsheet02.module.css";

const montserrat = Montserrat({ subsets: ["latin"], weight: ["400", "500", "700"] });

export const metadata: Metadata = {
  title: "Test 02 Color Sheet",
  description: "The colors used on the BharatPath Test 02 homepage.",
  robots: { index: false, follow: false },
};

const palette = [
  {
    title: "Primary palette",
    swatches: [
      { name: "Purple", hex: "#887EB8", use: "Headings, navigation, and the Vision, Insights, and footer backgrounds." },
      { name: "Lime", hex: "#BFF500", use: "Primary buttons, navigation underlines, and the Insights title." },
      { name: "Gold", hex: "#F4D685", use: "The Insights button, service illustrations, and solution icons." },
      { name: "Pale lavender", hex: "#F6F3FD", use: "Hero and Who We Are backgrounds, industry captions, and commitment cards." },
    ],
  },
  {
    title: "Text and surfaces",
    swatches: [
      { name: "Ink", hex: "#0A1931", use: "Button text, card labels, and solution names." },
      { name: "Slate", hex: "#3A4761", use: "Body text." },
      { name: "White", hex: "#FFFFFF", use: "Page backgrounds and text on colored sections." },
      { name: "Photo lavender", hex: "#E0DBF4", use: "The hero photo’s background while the image loads." },
    ],
  },
  {
    title: "Icons and wordmark",
    swatches: [
      { name: "Icon lavender", hex: "#EDE5F8", use: "The circles behind the commitment icons." },
      { name: "Deep purple", hex: "#5D4887", use: "Commitment icon strokes." },
      { name: "Brand navy", hex: "#05255C", use: "The “Bharat” wordmark in the header." },
      { name: "Brand orange", hex: "#FF8A26", use: "The “Path” wordmark in the header and footer." },
    ],
  },
] as const;

const photoOverlay = [
  { label: "Top · 55% opacity", hex: "#0000008C" },
  { label: "Bottom · 62% opacity", hex: "#0000009E" },
] as const;

export default function ColorSheet02Page() {
  return (
    <div className={`${s.page} ${montserrat.className}`}>
      <header className={s.topbar}>
        <div className={`${s.container} ${s.topbarInner}`}>
          <div className={s.brand}>
            <BrandIcon alt="" className={s.brandIcon} sizes="36px" />
            <span>Bharat<span className={s.brandPath}>Path</span></span>
          </div>
          <nav className={s.previewLinks} aria-label="Website previews">
            <Link href="/test02" className={s.previewLink}>
              Test 02 <span aria-hidden="true">↗</span>
            </Link>
            <Link href="/c2" className={s.previewLink}>
              C2 website <span aria-hidden="true">↗</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className={s.container}>
        <h1 className={s.title}>Test 02 color sheet</h1>
        {palette.map(({ title, swatches }, index) => (
          <section key={title} className={s.section}>
            <h2>{title}</h2>
            <ul role="list" className={`${s.grid} ${index === 0 ? s.primaryGrid : ""}`}>
              {swatches.map(({ name, hex, use }) => (
                <li key={hex} className={s.swatch}>
                  <div className={s.color} style={{ backgroundColor: hex }} aria-hidden="true" />
                  <h3>{name}</h3>
                  <CopyHex hex={hex} />
                  <p>{use}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section className={s.section}>
          <h2>Photo overlay</h2>
          <p className={s.overlayDescription}>A black gradient that darkens the photo behind “Better Resumes. Better Hires.”</p>
          <div
            className={s.overlay}
            style={{ backgroundImage: `linear-gradient(${photoOverlay[0].hex}, ${photoOverlay[1].hex})` }}
            aria-hidden="true"
          />
          <dl className={s.overlayValues}>
            {photoOverlay.map(({ label, hex }) => (
              <div key={hex}>
                <dt>{label}</dt>
                <dd><CopyHex hex={hex} /></dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
    </div>
  );
}
