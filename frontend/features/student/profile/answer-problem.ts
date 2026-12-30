/** What is wrong with an answer of the profile as it was typed. */
import { isProfileSalary } from "../salary";
import type { CareerDetails, CareerField } from "./career-api";
import { parseConversationAnswer } from "./conversation-validation";

/** As the server wants it: an Indian number may be typed without its code. */
export const phoneOf = (typed: unknown) => {
  const phone = String(typed ?? "").trim().replace(/[\s-]/g, "");
  return /^\d{10}$/.test(phone) ? `+91${phone}` : phone;
};

/**
 * Words are checked for length only: an old answer the server still takes must
 * not stop an edit beside it. `text`: what was typed for a salary.
 */
export function answerProblem(field: CareerField, value: CareerDetails[string] | undefined, text: string | undefined, details: CareerDetails): string | undefined {
  if (field.key === "phone") {
    const phone = phoneOf(value);
    return phone && !/^\+[1-9]\d{7,14}$/.test(phone) ? "Use international format, for example +919876543210." : undefined;
  }
  if (isProfileSalary(field.key)) return text === undefined ? undefined : parseConversationAnswer(field, text, false, details).error;
  if (value === null || value === undefined || value === "") return undefined;
  const long = Array.isArray(value) ? value.length > 100 || value.some((item) => item.length > 80) : field.type === "text" && String(value).length > 300;
  const counted = ["employment_start", "employment_end", "starting_year", "passing_year", "team_size_managed"].includes(field.key);
  return long || counted ? parseConversationAnswer(field, Array.isArray(value) ? value.join(", ") : String(value), false, details).error : undefined;
}
