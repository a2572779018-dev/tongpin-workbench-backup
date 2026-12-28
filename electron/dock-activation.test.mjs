import assert from "node:assert/strict";
import { test } from "vitest";
import { shouldMinimizeOnReopen } from "./dock-activation.cjs";

const front = {
  isVisible: () => true,
  isFocused: () => true,
  isMinimized: () => false,
  isFullScreen: () => false,
  isMinimizable: () => true,
  isEnabled: () => true,
};

test("reopening a settled foreground main window minimizes it", () => {
  assert.equal(shouldMinimizeOnReopen(front, true, true, 1000), true);
});

test("first activation, app switch and same-click focus must not minimize", () => {
  assert.equal(shouldMinimizeOnReopen(front, false, true, 500), false);
  assert.equal(shouldMinimizeOnReopen(front, true, false, 500), false);
  assert.equal(shouldMinimizeOnReopen(front, true, true, 0), false);
  assert.equal(shouldMinimizeOnReopen(front, true, true, 70), false);
});

for (const key of Object.keys(front)) {
  test("do not minimize an ineligible main window (" + key + ")", () => {
    const win = { ...front, [key]: () => !front[key]() };
    assert.equal(shouldMinimizeOnReopen(win, true, true, 500), false);
  });
}
