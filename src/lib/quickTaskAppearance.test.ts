import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QUICK_TASK_PRIORITIES } from "./quickTaskPanel";

const quick = readFileSync(new URL("../quick-task.css", import.meta.url), "utf8");
const dusk = readFileSync(new URL("../dusk/dusk.css", import.meta.url), "utf8");

describe("quick task surfaces", () => {
  it("shares the Dusk tokens without painting the transparent desktop window", () => {
    for (const surface of ["quick-panel", "quick-corner"]) {
      const selector = 'html[data-surface="' + surface + '"]';
      expect(dusk.split("--dusk-photo:")[0]).toContain(selector);
      expect(quick.split("background: transparent;")[0]).toContain(selector);
    }
    expect(quick).not.toMatch(/#(?:ffd84d|fffdf8|ffd7d4|fff1ad|171717)\b/i);
    expect(quick).toContain("var(--layer)");
  });

  it.each(QUICK_TASK_PRIORITIES)("uses the board palette for %s", (priority) => {
    const rule = dusk.split(".lane-task--priority-" + priority + ",")[1]?.split("}")[0];
    expect(rule).toContain('[data-quick-priority="' + priority + '"]');
    expect(rule).toContain("--priority:");
  });

  it("keeps a visible keyboard focus and supports reduced motion", () => {
    expect(quick).toContain(":focus-visible");
    expect(quick).toContain("(prefers-reduced-motion: reduce)");
    expect(quick).toContain("transition: none");
  });
});
