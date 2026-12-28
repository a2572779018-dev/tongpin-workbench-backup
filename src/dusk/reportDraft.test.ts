import { it, expect } from "vitest";
import { reportDraft } from "./reportDraft";
it("retains full titles and counts omitted tasks when a report exceeds the private message limit", () => {
  const header = "周报 · 2026-12-28 至 2027-01-03\n";
  const list = Array.from({ length: 40 }, (_, i) => "跟进新的客户需求和验收说明" + i);
  const { full, summary } = reportDraft({ done: list, doing: list, todo: list }, header);
  expect(full).toContain(list.at(-1));
  expect(summary.length + header.length).toBeLessThanOrEqual(500);
  expect(summary.match(/另 \d+ 项/g)).toHaveLength(3);
  const short = reportDraft({ done: ["设计稿"], doing: [], todo: [] }, header);
  expect(short.full).toBe(short.summary);
});
