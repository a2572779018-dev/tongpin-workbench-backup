import { describe, it, expect } from "vitest";
import { recurringDates, workload, conflicts, parsePlan, monthDay, queryRange } from "../shared/planning";
import { indexTaskCarryover } from "../shared/taskCarryover";
import { personalReport, personalHistory } from "./planning";
import type { Task, TaskAuditEvent } from "./types";

const base: Task = {
  id: "root",
  userId: "me",
  date: "2026-12-25",
  status: "doing",
  title: "任务",
  details: "",
  priority: "p1",
  origin: "self",
  assignedBy: null,
  assignmentId: null,
  sourceTaskId: null,
  assignmentDeliveredAt: null,
  assignmentViewedAt: null,
  completedAt: null,
  createdAt: "2026-12-21T03:00:00Z",
  updatedAt: "2026-12-25T02:00:00Z",
};
const event = (task: Task, action: TaskAuditEvent["action"], createdAt = task.updatedAt): TaskAuditEvent => ({
  id: task.id + createdAt,
  userId: task.userId,
  actorId: "me",
  taskId: task.id,
  snapshot: task,
  createdAt,
  action,
  changes: [],
});

describe("personal planning", () => {
  it("anchors to the original day and recovers from shorter months", () => {
    expect(recurringDates("2028-01-31", { kind: "monthly", until: "2028-04-30" })).toEqual([
      "2028-01-31",
      "2028-02-29",
      "2028-03-31",
      "2028-04-30",
    ]);
    expect(recurringDates("2026-12-29", { kind: "end", until: "2027-02-28" })).toEqual([
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
    ]);
    expect(monthDay("2026-12-31", 1)).toBe("2027-01-31");
  });
  it("skips weekends and rejects invalid or unbounded periods", () => {
    expect(recurringDates("2026-12-25", { kind: "weekdays", until: "2026-12-28" })).toEqual([
      "2026-12-25",
      "2026-12-28",
    ]);
    expect(recurringDates("2026-12-25", { kind: "weekly", until: "2027-01-01" })).toEqual([
      "2026-12-25",
      "2027-01-01",
    ]);
    expect(recurringDates("2026-02-29", { kind: "daily", until: "2026-03-03" })).toEqual([]);
    expect(recurringDates("2026-12-25", { kind: "daily", until: "2028-01-01" })).toEqual([]);
    expect(queryRange("2026-12-25", "2027-02-05")).toBeNull();
    expect(() =>
      parsePlan({ minutes: 45, start: 1410 }, (s) => {
        throw Error(s);
      }),
    ).toThrow();
  });
  it("separates unknown durations, lunch and conflicts", () => {
    expect(
      workload([
        { status: "doing", plan: { minutes: 240, start: null } },
        { status: "todo" },
        { status: "done", plan: { minutes: 270, start: null } },
      ]),
    ).toEqual({ total: 510, unknown: 1, remaining: 240, excess: 60 });
    expect(conflicts({ start: 690, minutes: 30 }, [])).toBe("");
    expect(conflicts({ start: 720, minutes: 1 }, [])).toBe("与午休重叠");
    expect(conflicts({ start: 810, minutes: 20 }, [])).toBe("");
    expect(conflicts({ start: 810, minutes: 60 }, [{ plan: { start: 869, minutes: 30 } }])).toBe("时段重叠");
  });
  it("uses the Shanghai period-end snapshot even after reopening on Monday", () => {
    const done = {
      ...base,
      status: "done" as const,
      completedAt: "2026-12-25T15:59:59Z",
      updatedAt: "2026-12-25T15:59:59Z",
    };
    const again = { ...base, date: "2026-12-28", updatedAt: "2026-12-28T01:00:00Z" };
    const events = [event(base, "created"), event(done, "completed"), event(again, "reopened")];
    expect(personalReport("me", [again], events, "2026-12-25", "2026-12-25").done).toEqual(["任务"]);
    expect(personalReport("me", [again], events, "2026-12-28", "2026-12-28").doing).toEqual(["任务"]);
    expect(personalReport("other", [again], events, "2026-12-25", "2026-12-25").done).toEqual([]);
  });
  it("does not infer completion from a title edit", () => {
    const legacy = { ...base, status: "done" as const };
    expect(personalReport("me", [legacy], [], "2026-12-25", "2026-12-25")).toMatchObject({
      done: [],
      incomplete: true,
    });
    expect(personalHistory(indexTaskCarryover([legacy], [], "me"), legacy.id, [])).toMatchObject({
      days: null,
      incomplete: true,
    });
  });
  it("links through deleted continuations, but never by title", () => {
    const copied = {
      ...base,
      id: "copy",
      sourceTaskId: base.id,
      date: "2026-12-26",
      createdAt: "2026-12-26T05:00:00Z",
      updatedAt: "2026-12-26T05:00:00Z",
    };
    const child = {
      ...copied,
      id: "child",
      sourceTaskId: "copy",
      date: "2026-12-28",
      createdAt: "2026-12-28T01:00:00Z",
      updatedAt: "2026-12-28T01:00:00Z",
    };
    const other = { ...child, id: "other", sourceTaskId: null };
    const events = [
      event(base, "created"),
      event(copied, "carried_over"),
      event(copied, "deleted"),
      event(child, "carried_over"),
      event(other, "created"),
    ];
    const tasks = [base, child, other];
    const result = personalHistory(
      indexTaskCarryover(tasks, [copied], "me", events),
      "child",
      events,
      "2026-12-28",
    );
    expect(result.days).toBe(3);
    expect(result.history).toHaveLength(4);
    expect(personalReport("me", tasks, events, "2026-12-25", "2026-12-25").doing).toEqual(["任务"]);
    expect(personalReport("me", tasks, events, "2026-12-28", "2026-12-28").doing).toEqual(["任务", "任务"]);
  });
});
