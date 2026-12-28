import { describe, expect, it } from "vitest";
import { laneItems, laneOrderKey, placeCard, pointerSlot, type LaneOrder } from "./laneOrder";
import type { TaskPriority, TaskStatus } from "../types";

const card = (id: string, priority: TaskPriority = "p1", status: TaskStatus = "todo") => ({ id, priority, status });
const rows = [card("urgent", "p0"), card("a"), card("b"), card("c"), card("later", "p2")];
const names = (order: LaneOrder, items = rows) => laneItems(items, "todo", order).map(item => item.id);
describe("manual order of priority groups", () => {
  it("moves up, down, and clamps drops on either side", () => {
    const up = placeCard({}, rows, rows[3], "todo", 0);
    expect(names(up)).toEqual(["urgent", "c", "a", "b", "later"]);
    const down = placeCard(up, laneItems(rows, "todo", up), rows[3], "todo", 99);
    expect(names(down)).toEqual(["urgent", "a", "b", "c", "later"]);
    expect(placeCard(down, rows, rows[1], "todo", 1)).toBe(down);
  });
  it("handles any destination including empty lanes, independent of creation time", () => {
    for (const status of ["doing", "todo", "done"] as const) {
      const source = card("other", "p1", status === "todo" ? "done" : "todo");
      const items = rows.map(item => ({ ...item, status }));
      const order = placeCard({}, items, source, status, 2);
      expect(laneItems([...items, {...source, status}], status, order).map(t => t.id))
        .toEqual(["urgent", "a", "other", "b", "c", "later"]);
      expect(Object.values(placeCard({}, [], source, status, 0))).toEqual([["other"]]);
    }
  });
  it("does not resurrect missing cards or mix priorities and accounts", () => {
    const order = placeCard({}, rows, rows[3], "todo", 2);
    expect(names(order, [card("new"), rows[2], rows[3], card("a", "p4")])).toEqual(["new", "c", "b", "a"]);
    expect(laneOrderKey("one", "2026-12-28")).not.toBe(laneOrderKey("two", "2026-12-28"));
    expect(laneOrderKey("one", "2026-12-28")).not.toBe(laneOrderKey("one", "2026-12-29"));
  });
  it("uses the hovered card midpoint even on a scrolled board and skips the source", () => {
    const lane = { querySelector: () => ({
      getBoundingClientRect: () => ({ top: -150 }),
      querySelectorAll: () => rows.map((t,i) => ({dataset: {taskId:t.id}, offsetTop:i*110, offsetHeight:100})),
    }) } as unknown as HTMLElement;
    expect(pointerSlot(lane, 119, rows, rows[1])).toBe(1);
    expect(pointerSlot(lane, 121, rows, rows[1])).toBe(2);
  });
});
