/*
 * The builder's template keys, held equal to the backend's `TemplateKey`.
 * A plain module (no RTK) so server components can import it.
 */
export type BuilderTemplateKey =
  | "classic" | "modern" | "minimal" | "sidebar" | "executive" | "corporate" | "professional"
  | "elegant" | "structured" | "timeline" | "prestige" | "spotlight" | "contemporary";

export const BUILDER_TEMPLATE_KEYS: readonly BuilderTemplateKey[] = [
  "classic", "modern", "minimal", "sidebar", "executive", "corporate", "professional",
  "elegant", "structured", "timeline", "prestige", "spotlight", "contemporary",
];

