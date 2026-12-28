import type { Task, TaskPriority, TaskStatus } from "../types";

export const PRIORITY_RANK: Record<TaskPriority, number> = { p0: 0, p1: 1, p2: 2, p3: 3, p4: 4 };

type Card = Pick<Task, "id" | "priority" | "status">;
type Group = `${TaskStatus}:${TaskPriority}`;
export type LaneOrder = Partial<Record<Group, string[]>>;
const group = (card: Card): Group => `${card.status}:${card.priority}`;
export const laneOrderKey = (account: string, date: string) => "dusk.order.v1." + account + "." + date;

export function readLaneOrder(key: string): LaneOrder {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}");
    const order: LaneOrder = {};
    for (const [name, ids] of Object.entries(raw)) {
      if (/^(doing|todo|done):p[0-4]$/.test(name) && Array.isArray(ids) && ids.every(id => typeof id === "string")) {
        order[name as Group] = ids;
      }
    }
    return order;
  } catch {
    return {};
  }
}

// Preserve the server's newest-first order for new cards without disturbing a manual sequence.
export function laneItems<T extends Card>(tasks: T[], status: TaskStatus, order: LaneOrder) {
  const positions = new Map<string, number>();
  for (const priority of Object.keys(PRIORITY_RANK) as TaskPriority[]) {
    order[`${status}:${priority}`]?.forEach((id, i) => positions.set(priority + id, i));
  }
  const index = (task: T) => positions.get(task.priority + task.id) ?? -1;
  return tasks.filter(task => task.status === status).sort((a, b) =>
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || index(a) - index(b));
}

export function clampSlot(items: Card[], source: Card, requested: number) {
  let start = 0, end = 0;
  for (const item of items) {
    if (item.id === source.id) continue;
    if (PRIORITY_RANK[item.priority] < PRIORITY_RANK[source.priority]) start++;
    if (PRIORITY_RANK[item.priority] <= PRIORITY_RANK[source.priority]) end++;
  }
  return Math.max(start, Math.min(requested, end));
}

// Use the slots in the layout, ignoring any in-flight animation, ghost, or vacated card.
export function pointerSlot(lane: HTMLElement, clientY: number, items: Card[], source: Card) {
  const list = lane.querySelector<HTMLElement>(".status-lane__tasks")!;
  const y = clientY - list.getBoundingClientRect().top;
  let index = 0;
  for (const card of list.querySelectorAll<HTMLElement>(".lane-task[data-task-id]")) {
    if (card.dataset.taskId !== source.id && y >= card.offsetTop + card.offsetHeight / 2) index++;
  }
  return clampSlot(items, source, index);
}

export function placeCard(order: LaneOrder, items: Card[], source: Card, status: TaskStatus, requested: number) {
  const slot = clampSlot(items, source, requested);
  if (source.status === status && items[slot]?.id === source.id) return order;
  const target = { ...source, status };
  const rest = items.filter(item => item.id !== source.id);
  rest.splice(slot, 0, target);
  const next = { ...order };
  for (const key of Object.keys(next) as Group[]) {
    if (next[key]?.includes(source.id)) next[key] = next[key]!.filter(id => id !== source.id);
  }
  next[group(target)] = rest.filter(item => item.priority === source.priority).map(item => item.id);
  return next;
}
