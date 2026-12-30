// The boxes of a career, drawn for real. What asks the server is given here.
import fs from "node:fs";
import { createRequire } from "node:module";
import { hook } from "./hook.mjs";
import { nodes } from "./component.mjs";
import { html, loader } from "./html.mjs";

const { createElement } = createRequire(import.meta.url)("react");
const file = (path) => JSON.parse(fs.readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));
export const FIELDS = file("../backend/tests/fixtures/entry_fields.json").fields;
export const OPTIONS = [["q1", "Doctorate / PhD"], ["q2", "Masters / Post-Graduation"], ["q3", "Graduation / Diploma"], ["q4", "12th"]].map(([id, name]) => ({ id, name }));

const box = ({ id, label, invalid }) => createElement("input", { id, "aria-label": label, "aria-invalid": invalid });
/** `world.skills`: what the server suggests. */
export const given = (world = {}) => ({
  "@/features/student/profile/education-field": {
    EducationField: box, useEducationAutoNA: () => Boolean(world.plain),
    educationOptionsApi: { useGetEducationOptionsQuery: () => ({ data: { items: OPTIONS } }) },
  },
  "@/features/student/profile/taxonomy-field": { TaxonomyField: box },
  "@/components/ui/city-combobox": { CityCombobox: ({ id, value }) => createElement("input", { id, defaultValue: value }) },
  "@/store/student": { useGetBuilderSkillsQuery: () => ({ data: world.skills ?? [] }), usePreviewBuilderMutation: () => [() => ({ unwrap: async () => ({ mime: "image/png", pages: [] }) })] },
  "@/lib/hooks/use-debounced-value": { useDebouncedValue: (value) => value },
  "@/assets/bharatpath-icon.png": "",
  "@/lib/resume/editor-contract.json": file("lib/resume/editor-contract.json"),
});
const load = loader(given());
export const career = (name) => load(`features/student/career/${name}`);
export const markup = (component, props) => html(component, props);
/** The keys of the boxes, in the order they are drawn. */
export const boxes = (page) => [...page.matchAll(/data-career-field="([^"]+)"/g)].map(([, key]) => key);
/** The label each box is known by. */
export const labels = (page) => [...page.matchAll(/data-career-field="[^"]+"[^>]*>(.*?)<\/(?:label|span)>/g)].map(([, inner]) => inner.replace(/<[^>]*>/g, ""));

/** A draft being edited through one of the two hooks, as a page holds it. */
export function draft(name, content, records) {
  const page = { content, records, saves: 0 };
  const run = hook((files) => files("features/student/career/use-entries.ts")[name], given());
  const patch = (values, next) => { page.saves++; page.content = { ...page.content, ...values }; if (next) page.records = next; };
  page.now = () => run.render({ content: page.content, records: page.records, patch });
  page.now();
  return page;
}
/** One component run by hand: `find(name or tag, props)` in what it last drew. */
export function pressed(path, name, props, world) {
  const place = { focus() {}, querySelector: () => null };
  const run = hook((files) => files(path)[name], given(world), { window: { matchMedia: () => ({ matches: true }) } });
  const draw = () => nodes(run.render(props()));
  return { draw, place, find: (type, match = {}) => draw().find((node) => (node.type === type || node.type?.name === type) && Object.entries(match).every(([key, value]) => node.props[key] === value)) };
}
