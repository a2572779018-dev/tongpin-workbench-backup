import { describe, expect, it } from "vitest";
import { dayCarryoverView, daySelectionSources, syncPastTaskGroups } from "./taskCarryoverClient";

describe("history batch result reconciliation", () => {
  it("keeps the failed date selected, without resending an earlier successful date", async () => {
    const input = [{ id: "a", date: "2026-10-30" }, { id: "b", date: "2026-10-20" }];
    const result = await syncPastTaskGroups(async <T>(_path: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      if (request.sourceDate === "2026-10-20") throw new Error("暂时失败");
      return { targetDate: "2026-11-02", created: [{ sourceTaskId: "a" }], skippedTaskIds: [], rejectedTaskIds: [] } as T;
    }, input, "account-a");
    expect(result.handledIds).toEqual(["a"]); expect(result.failedIds).toEqual(["b"]); expect(result.createdCount).toBe(1);
    expect(result.errors[0]).toContain("暂时失败");
  });
  it("never marks rejected ids, foreign returned ids or a missing result as successful", async () => {
    const result = await syncPastTaskGroups(async <T>() => ({ targetDate: "2026-11-02", created: [{ sourceTaskId: "foreign" }], skippedTaskIds: ["a"], rejectedTaskIds: ["b"] }) as T, [{ id: "a", date: "2026-10-30" }, { id: "b", date: "2026-10-30" }], "account-a");
    expect(result.handledIds).toEqual(["a"]); expect(result.failedIds).toEqual(["b"]); expect(result.createdCount).toBe(0);
  });
  it("chunks at 100 and deduplicates selected ids without losing results", async () => {
    let largest = 0;
    const records = Array.from({ length: 101 }, (_, n) => ({ id: String(n), date: "2026-10-30" }));
    const result = await syncPastTaskGroups(async <T>(_path: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)); largest = Math.max(largest, request.taskIds.length);
      return { targetDate: "2026-11-02", created: request.taskIds.map((sourceTaskId: string) => ({ sourceTaskId })), skippedTaskIds: [], rejectedTaskIds: [] } as T;
    }, [...records, records[0]], "account-a");
    expect(largest).toBe(100); expect(result.createdCount).toBe(101); expect(result.handledIds).toHaveLength(101); expect(result.failedIds).toEqual([]);
  });
  it("binds every date group to the starting account so auth rejects a switched session before transport", async () => {
    const accounts: (string | null)[] = [];
    await syncPastTaskGroups(async <T>(_path: string, init?: RequestInit) => {
      accounts.push(new Headers(init?.headers).get("X-Tongpin-Account"));
      return { targetDate: "2026-11-02", created: [], skippedTaskIds: JSON.parse(String(init?.body)).taskIds, rejectedTaskIds: [] } as T;
    }, [{ id: "a", date: "2026-10-30" }, { id: "b", date: "2026-10-20" }], "account-a");
    expect(accounts).toEqual(["account-a", "account-a"]);
  });
});

it("maps historical cards to the current copy without selecting done or already scheduled records", () => {
  const tasks = ["a", "b", "c", "d", "e"].map(id => ({ id, date: "2026-10-01", status: id === "e" ? "done" : "todo" }));
  const status = { tasks, syncedTaskIds: ["c"], unavailableTaskIds: ["a", "d"] };
  const sources = daySelectionSources({ ...status, continuationSources: { a: { id: "new-a", date: "2026-11-01" } } });
  expect([...sources.keys()]).toEqual(["a", "b"]);
  expect(sources.get("a")).toEqual({ id: "new-a", date: "2026-11-01" });
  expect([...daySelectionSources(status).keys()]).toEqual(["b"]);
});

it("keeps each reason separate from selection and counts only distinct eligible copies", () => {
  const tasks = ["a", "b", "c", "d", "e", "f"].map(id => ({ id, date: "2026-12-21", status: id === "e" ? "done" : "doing" }));
  const next = { id: "next", date: "2026-12-22" };
  const view = dayCarryoverView(tasks, {
    tasks: tasks.slice(0, 4), syncedTaskIds: ["c"], unavailableTaskIds: ["a", "b", "d"],
    continuationSources: { a: next, b: next },
  });
  expect(view.sources.size).toBe(2);
  expect(view.available).toEqual([next]);
  expect([...view.reasons]).toEqual([["c", "今日已有"], ["d", "历史副本"], ["f", "状态已变"]]);
  expect(view.summary).toBe("可结转 1 项 · 今日已有 1 项 · 历史副本 1 项 · 状态已变 1 项");
});

it("does not mislabel synced tasks as the empty state or allow hidden items in select all", () => {
  const tasks = ["1", "2"].map(id => ({ id, date: "2026-12-21", status: "todo" }));
  const result = { tasks, syncedTaskIds: ["1"] };
  expect(dayCarryoverView([tasks[0]], result).summary).toBe("今日已有 1 项");
  expect(dayCarryoverView([], result).available).toHaveLength(0);
  expect(dayCarryoverView([], result).summary).toBe("当日没有未完成任务");
  expect(dayCarryoverView(tasks).reasons.size).toBe(0);
});

it("does not claim that a duplicate of a still-selectable task is already in today", () => {
  const tasks = ["a", "b"].map(id => ({ id, sourceTaskId: "prior", date: "2026-12-21", status: "todo" }));
  const view = dayCarryoverView(tasks, { tasks, syncedTaskIds: ["b"] });
  expect(view.available.map(t => t.id)).toEqual(["a"]);
  expect(view.reasons.get("b")).toBe("历史副本");
});
