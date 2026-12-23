// Flag 76: the payment box said "₹319.2" while the line under it said
// "₹319.20". One formatter for every price a customer reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMinor } from "./money.ts";

test("whole rupees carry no paise, and anything else always carries two digits", () => {
  assert.equal(formatMinor(39900), "₹399");
  assert.equal(formatMinor(31920), "₹319.20");
  assert.equal(formatMinor(31925), "₹319.25");
  assert.equal(formatMinor(5), "₹0.05");
  assert.equal(formatMinor(0), "₹0");
});

test("lakhs are grouped the Indian way, and a missing currency means rupees", () => {
  assert.equal(formatMinor(12345600), "₹1,23,456");
  assert.equal(formatMinor(49950, ""), "₹499.50");
  assert.equal(formatMinor(49950, null), "₹499.50");
  assert.match(formatMinor(49950, "USD"), /^\$499\.50$/);
});
