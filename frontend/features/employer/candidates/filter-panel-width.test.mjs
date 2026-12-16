import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clampPanelWidth,
  maxPanelWidth,
  PANEL_WIDTH,
  parsePanelWidth,
  widthForKey,
} from "./filter-panel-width.ts";

test("a width stays inside the panel's limits", () => {
  assert.equal(clampPanelWidth(100), PANEL_WIDTH.min);
  assert.equal(clampPanelWidth(9999), PANEL_WIDTH.max);
  assert.equal(clampPanelWidth(321.6), 322);
});

test("a narrow window lowers the widest the panel may be, so the cards keep their room", () => {
  assert.equal(maxPanelWidth(2000), PANEL_WIDTH.max);
  assert.equal(maxPanelWidth(800), 320);
  assert.equal(maxPanelWidth(500), PANEL_WIDTH.min, "never below the minimum");
  assert.equal(clampPanelWidth(400, 320), 320);
});

test("a missing or damaged saved width falls back to the default", () => {
  assert.equal(parsePanelWidth(null), PANEL_WIDTH.default);
  assert.equal(parsePanelWidth(""), PANEL_WIDTH.default);
  assert.equal(parsePanelWidth("wide"), PANEL_WIDTH.default);
  assert.equal(parsePanelWidth("360"), 360);
  assert.equal(parsePanelWidth("5000"), PANEL_WIDTH.max);
});

test("the handle is on the panel's left edge, so the left arrow widens", () => {
  assert.equal(widthForKey("ArrowLeft", 300, 480), 316);
  assert.equal(widthForKey("ArrowRight", 300, 480), 284);
  assert.equal(widthForKey("ArrowLeft", 300, 480, true), 348);
  assert.equal(widthForKey("Home", 300, 480), PANEL_WIDTH.min);
  assert.equal(widthForKey("End", 300, 360), 360);
  assert.equal(widthForKey("Enter", 400, 480), PANEL_WIDTH.default);
  assert.equal(widthForKey("Tab", 300, 480), null);
});
