import type { ReferenceCity } from "@/components/ui/city-combobox";

/**
 * The cities a city box offers before anything is typed. The same metros, in the same
 * order, as the app's city dropdown, so a candidate sees one list on both. Suggestions
 * only: any town can still be typed in full.
 */
export const POPULAR_CITIES: readonly ReferenceCity[] = (
  [
    ["Bengaluru", "KA"],
    ["Mumbai", "MH"],
    ["New Delhi", "DL"],
    ["Delhi", "DL"],
    ["Noida", "UP"],
    ["Gurugram", "HR"],
    ["Hyderabad", "TG"],
    ["Pune", "MH"],
    ["Chennai", "TN"],
    ["Kolkata", "WB"],
    ["Ahmedabad", "GJ"],
    ["Jaipur", "RJ"],
    ["Chandigarh", "CH"],
    ["Indore", "MP"],
  ] as const
).map(([label, state_code]) => ({
  key: `${label.toLowerCase()}|${state_code.toLowerCase()}`,
  label,
  state_code,
}));
