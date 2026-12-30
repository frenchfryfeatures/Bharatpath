/*
 * What Create your account asks for and says. The app has the same words
 * (`mobile-app/screens/auth/SignUpScreen.tsx`), held equal by a test.
 */
import { nameProblem } from "@/lib/career/full-name";

export interface SignUpForm {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  /** The box beside the terms, AI companies included. */
  agreed: boolean;
}

export type SignUpField = Exclude<keyof SignUpForm, "agreed"> | "terms";

export const PASSWORD_RULES: ReadonlyArray<{ label: string; met: (password: string) => boolean }> = [
  { label: "At least 8 characters", met: (password) => password.length >= 8 },
  { label: "An uppercase letter", met: (password) => /[A-Z]/.test(password) },
  { label: "A lowercase letter", met: (password) => /[a-z]/.test(password) },
  { label: "A number", met: (password) => /\d/.test(password) },
];

/** The first thing to correct, in the order of the form. Null: it can be sent. */
export function signUpProblem(form: SignUpForm): { field: SignUpField; message: string } | null {
  const name = nameProblem(form.fullName);
  if (name) return { field: "fullName", message: name };
  const email = form.email.trim();
  if (!email) return { field: "email", message: "Please enter your email address." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { field: "email", message: "Please enter a valid email address." };
  if (!/^\+[1-9]\d{7,14}$/.test(form.phone)) return { field: "phone", message: "Enter a valid mobile number for the selected country." };
  const [length, ...kinds] = PASSWORD_RULES;
  if (!length.met(form.password)) return { field: "password", message: "Password must be at least 8 characters long." };
  if (!kinds.every((rule) => rule.met(form.password))) {
    return { field: "password", message: "Password must include uppercase, lowercase and a number. Symbols are optional." };
  }
  if (form.password !== form.confirmPassword) return { field: "confirmPassword", message: "Passwords do not match." };
  if (!form.agreed) return { field: "terms", message: "Tick the box to create your account." };
  return null;
}
