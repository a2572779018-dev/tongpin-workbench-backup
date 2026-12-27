type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
export interface TaskSource { id: string; date: string }
export interface DayCarryoverResponse {
  tasks: (TaskSource & { status: string; sourceTaskId?: string | null })[];
  syncedTaskIds: string[];
  unavailableTaskIds?: string[];
  continuationSources?: Record<string, TaskSource>;
}

export function daySelectionSources(result: DayCarryoverResponse) {
  const synced = new Set(result.syncedTaskIds), unavailable = new Set(result.unavailableTaskIds);
  const sources = new Map<string, TaskSource>();
  for (const task of result.tasks) {
    if (task.status === "done" || synced.has(task.id)) continue;
    const continuation = result.continuationSources?.[task.id];
    if (continuation) sources.set(task.id, continuation);
    else if (!unavailable.has(task.id)) sources.set(task.id, { id: task.id, date: task.date });
  }
  return sources;
}

export type CarryoverReason = "今日已有" | "历史副本" | "状态已变";

// Eligibility comes from the server, never from comparing task titles. A replaced
// card can still be actionable if it points at a newer unfinished copy.
export function dayCarryoverView(cards: { id: string; status: string }[], result?: DayCarryoverResponse) {
  const reasons = new Map<string, CarryoverReason>();
  const sources = new Map<string, TaskSource>();
  const unique = new Map<string, TaskSource>();
  const counts = new Map<CarryoverReason, number>();
  if (result) {
    const selectable = daySelectionSources(result);
    const synced = new Set(result.syncedTaskIds);
    const stale = new Set(result.unavailableTaskIds);
    // A duplicate in the same batch may be skipped because its sibling is
    // selectable. In that case a skip alone does not mean it exists today.
    const parents = new Map(result.tasks.map(t => [t.id, t.sourceTaskId]));
    const root = (id: string) => {
      const seen = new Set<string>();
      while (!seen.has(id)) {
        seen.add(id);
        const parent = parents.get(id);
        if (!parent) break;
        id = parent;
      }
      return id;
    };
    const activeRoots = new Set([...selectable.keys()].map(root));
    for (const card of cards) {
      if (card.status === "done") continue;
      const source = selectable.get(card.id);
      if (source) {
        sources.set(card.id, source);
        unique.set(source.id, source);
      } else {
        const reason = synced.has(card.id) && !activeRoots.has(root(card.id))
          ? "今日已有" : stale.has(card.id) || synced.has(card.id) ? "历史副本" : "状态已变";
        reasons.set(card.id, reason);
        counts.set(reason, (counts.get(reason) ?? 0) + 1);
      }
    }
  }
  const info = unique.size ? [`可结转 ${unique.size} 项`] : [];
  for (const [label, count] of counts) info.push(`${label} ${count} 项`);
  return { sources, reasons, available: [...unique.values()], summary: info.join(" · ") || "当日没有未完成任务" };
}

interface SyncResult {
  targetDate: string;
  created: { sourceTaskId: string | null }[];
  skippedTaskIds: string[];
  rejectedTaskIds: string[];
}

/** Each date is its own idempotent batch. Never claim rejected/unsent ids succeeded. */
export async function syncPastTaskGroups(api: Api, tasks: { id: string; date: string }[], accountId: string) {
  const groups = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (!groups.has(task.date)) groups.set(task.date, new Set());
    groups.get(task.date)!.add(task.id);
  }
  const handledIds: string[] = [], rejectedIds: string[] = [], errors: string[] = [];
  let createdCount = 0, targetDate = "";
  for (const [sourceDate, ids] of groups) {
    const all = [...ids];
    for (let offset = 0; offset < all.length; offset += 100) {
      const taskIds = all.slice(offset, offset + 100), requested = new Set(taskIds);
      try {
        const result = await api<SyncResult>("/api/tasks/sync-to-today", { method: "POST", headers: { "X-Tongpin-Account": accountId }, body: JSON.stringify({ sourceDate, taskIds }) });
        targetDate = result.targetDate;
        const created = new Set(result.created.map(task => task.sourceTaskId).filter((id): id is string => Boolean(id) && requested.has(id!)));
        const handled = new Set([...created, ...result.skippedTaskIds.filter(id => requested.has(id))]);
        handledIds.push(...handled); createdCount += created.size;
        const rejected = new Set(result.rejectedTaskIds.filter(id => requested.has(id) && !handled.has(id)));
        rejectedIds.push(...rejected);
        if (rejected.size) errors.push(`${sourceDate} 有 ${rejected.size} 项状态已变更，已移出选择`);
        if (taskIds.some(id => !handled.has(id) && !rejected.has(id))) errors.push(`${sourceDate}：部分任务未返回结果，请重试`);
      } catch (error) { errors.push(`${sourceDate}：${error instanceof Error ? error.message : "同步失败，请重试"}`); }
    }
  }
  const handled = new Set(handledIds);
  return { handledIds: [...handled], rejectedIds, failedIds: [...new Set(tasks.map(task => task.id))].filter(id => !handled.has(id)), createdCount, errors, targetDate };
}
