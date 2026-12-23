import assert from "node:assert/strict";
import { test } from "node:test";

import { indianMobileDigits, indianMobileError } from "./indian-mobile.ts";

test("accepts valid 10-digit Indian mobile numbers across MOBILE, FIXED_LINE_OR_MOBILE, and FIXED_LINE classifications", () => {
  assert.equal(indianMobileError(""), "");
  assert.equal(indianMobileError("9876543210"), "");
  assert.equal(indianMobileError("+919876543210"), "");
  assert.equal(indianMobileError("8750463270"), "");
  assert.equal(indianMobileError("+918750463270"), "");
  assert.equal(indianMobileError("8050000000"), "");
  assert.equal(indianMobileError("8020000000"), "");
  assert.equal(indianMobileError("6122000000"), "");
});

test("rejects non-Indian, short, or invalid-prefix numbers", () => {
  assert.match(indianMobileError("+911234567890"), /10-digit Indian mobile number/);
  assert.match(indianMobileError("5876543210"), /10-digit Indian mobile number/);
  assert.match(indianMobileError("+91987654321"), /10-digit Indian mobile number/);
  assert.match(indianMobileError("+14155552671"), /10-digit Indian mobile number/);
});

test("normalizes Indian mobile digits to 10 digits", () => {
  assert.equal(indianMobileDigits("+91 87504-63270"), "8750463270");
  assert.equal(indianMobileDigits("08750463270"), "8750463270");
  assert.equal(indianMobileDigits("+1 415 555 2671"), undefined);
});
