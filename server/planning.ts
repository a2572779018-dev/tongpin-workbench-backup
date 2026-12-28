import type { Task, TaskAuditEvent } from "./types";
import { businessDateKey } from "./business-date";
import { indexTaskCarryover } from "../shared/taskCarryover";
import { dayKey, daysBetween, describePlan } from "../shared/planning";

type Index = ReturnType<typeof indexTaskCarryover>;
export function withPlan(task: Task) {
  return { ...task, plan: describePlan(task.plan) };
}

export function personalHistory(
  index: Index,
  taskId: string,
  events: TaskAuditEvent[],
  today = businessDateKey(),
) {
  const root = index.rootOf(taskId);
  const history = events
    .filter(
      (e) =>
        e.userId === index.userId &&
        e.snapshot?.userId === e.userId &&
        e.snapshot.id === e.taskId &&
        index.links.has(e.taskId) &&
        index.rootOf(e.taskId) === root &&
        Array.isArray(e.changes) &&
        Number.isFinite(Date.parse(e.createdAt)),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const first = history.find((e) => e.taskId === root && (e.action === "created" || e.action === "assigned"));
  const original =
    first?.snapshot.date ??
    history
      .filter((e) => e.taskId === root)
      .flatMap((e) => e.changes)
      .find((c) => c.field === "date")?.before ??
    history
      .find((e) => e.action === "carried_over" && e.snapshot.sourceTaskId === root)
      ?.changes.find((c) => c.field === "date")?.before ??
    index.links.get(root)?.date;
  const closed = index.completions.get(root);
  const confirmed =
    closed &&
    (index.links.get(closed.taskId)?.completedAt ||
      history.filter((e) => e.action === "completed" && e.taskId === closed.taskId).at(-1)?.createdAt);
  const end =
    closed && !index.latest.has(root)
      ? confirmed && Number.isFinite(Date.parse(confirmed))
        ? businessDateKey(new Date(confirmed))
        : null
      : today;
  return {
    days: end && dayKey(original) ? Math.max(0, daysBetween(original, end)) : null,
    incomplete: !first || !end,
    history: history
      .reverse()
      .map(({ id, createdAt, action, changes, snapshot }) => ({
        id,
        createdAt,
        action,
        changes,
        date: snapshot.date,
        title: snapshot.title,
      })),
  };
}

// A carryover is a continuation. Every scheduled occurrence, however, has its own root.
export function personalReport(
  userId: string,
  live: Task[],
  events: TaskAuditEvent[],
  from: string,
  to: string,
) {
  const cutoff = Date.parse(to + "T23:59:59.999+08:00");
  const history = events
    .filter(
      (e) =>
        e.userId === userId &&
        e.snapshot?.userId === userId &&
        e.snapshot.id === e.taskId &&
        Date.parse(e.createdAt) <= cutoff,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const state = new Map<string, Task>(),
    deleted: Task[] = [];
  for (const event of history) {
    if (event.action === "deleted") {
      state.delete(event.taskId);
      deleted.push(event.snapshot);
    } else state.set(event.taskId, event.snapshot);
  }
  let incomplete = false;
  for (const task of live) {
    if (task.userId !== userId || Date.parse(task.createdAt) > cutoff) continue;
    if (Date.parse(task.updatedAt) <= cutoff) state.set(task.id, task);
    else if (!state.has(task.id) && task.date >= from && task.date <= to) incomplete = true;
  }
  const tasks = [...state.values()];
  const index = indexTaskCarryover(tasks, deleted, userId, history);
  const done = new Map<string, string>(),
    doing: string[] = [],
    todo: string[] = [];
  for (const task of tasks) {
    const root = index.rootOf(task.id);
    const current = index.latest.get(root);
    if (current) {
      if (current.id === task.id && task.date >= from && task.date <= to)
        (task.status === "doing" ? doing : todo).push(task.title);
      continue;
    }
    const completed = index.completions.get(root);
    if (!completed || completed.taskId !== task.id) continue;
    const when = task.completedAt || (completed.order >= 0 ? completed.createdAt : null);
    if (!when || !Number.isFinite(Date.parse(when))) {
      if (task.date >= from && task.date <= to) incomplete = true;
      continue;
    }
    const date = businessDateKey(new Date(when));
    if (date >= from && date <= to) done.set(root, task.title);
  }
  return { done: [...done.values()], doing, todo, incomplete };
}
export function canStop(task: Task, id: string, today: string) {
  return (
    task.series?.id === id &&
    task.date > today &&
    task.status === "todo" &&
    task.origin === "self" &&
    task.createdAt === task.updatedAt
  );
}
