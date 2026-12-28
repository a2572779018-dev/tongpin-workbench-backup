export type Plan = { minutes: number; start: number | null };
export const frequencies = {
  daily: "每天",
  weekdays: "周一至周五",
  weekly: "每周",
  monthly: "每月",
  end: "每月末",
};
export type Frequency = keyof typeof frequencies;
export type Repeat = { kind: Frequency; until: string };
export type Series = Repeat & { id: string; anchor: string };
export const workMinutes = (12 - 10) * 60 + (19 - 13.5) * 60;

export function dayKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function shiftDay(date: string, n: number) {
  return new Date(Date.parse(date) + 86400000 * n).toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string) {
  return (Date.parse(b) - Date.parse(a)) / 86400000;
}
export function monday(date: string) {
  return shiftDay(date, -(new Date(date).getUTCDay() + 6) % 7);
}
export function monthDay(date: string, offset: number, last = false) {
  const d = new Date(date);
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 0));
  if (!last) end.setUTCDate(Math.min(d.getUTCDate(), end.getUTCDate()));
  return end.toISOString().slice(0, 10);
}
export function timeText(n: number) {
  return String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
}
export function durationText(n: number) {
  return n >= 60 ? Math.floor(n / 60) + "小时" + (n % 60 ? (n % 60) + "分" : "") : n + "分钟";
}
export function describePlan(plan?: Plan | null) {
  return plan ? (plan.start === null ? "" : timeText(plan.start) + " · ") + durationText(plan.minutes) : null;
}
export function planIssue(plan?: Plan | null) {
  if (plan === undefined || plan === null) return "";
  if (!Number.isInteger(plan.minutes) || plan.minutes < 1 || plan.minutes > 1440)
    return "预计用时需为 1–1440 分钟";
  if (
    plan.start !== null &&
    (!Number.isInteger(plan.start) || plan.start < 0 || plan.start + plan.minutes > 1440)
  )
    return "请将时段安排在同一天内";
  return "";
}
export function parsePlan(value: unknown, fail: (s: string) => never): Plan | null | undefined {
  if (value === undefined || value === null) return value;
  const plan = value as Plan;
  const issue = planIssue(plan);
  if (issue) fail(issue);
  return { minutes: plan.minutes, start: plan.start };
}
export function recurringDates(anchor: string, repeat: Repeat): string[] {
  if (
    !dayKey(anchor) ||
    !repeat ||
    !Object.hasOwn(frequencies, repeat.kind) ||
    !dayKey(repeat.until) ||
    daysBetween(anchor, repeat.until) > 365 ||
    repeat.until < anchor
  )
    return [];
  const result: string[] = [];
  for (let i = 0; i <= daysBetween(anchor, repeat.until); i++) {
    const date = shiftDay(anchor, i),
      weekday = new Date(date).getUTCDay();
    switch (repeat.kind) {
      case "weekdays":
        if (!weekday || weekday === 6) continue;
        break;
      case "weekly":
        if (i % 7) continue;
        break;
      case "monthly":
        if (
          date.slice(-2) !== anchor.slice(-2) &&
          !(date.slice(-2) < anchor.slice(-2) && date === monthDay(date, 0, true))
        )
          continue;
        break;
      case "end":
        if (date !== monthDay(date, 0, true)) continue;
        break;
      case "daily":
        break;
      default:
        return [];
    }
    result.push(date);
  }
  return result;
}
export function createSchedule(
  body: { date: string; status: string; scope: string },
  rule: unknown,
  fail: (s: string) => never,
) {
  if (!dayKey(body.date)) return fail("任务日期无效");
  if (rule === undefined) return;
  const repeat = rule as Repeat;
  const dates = recurringDates(body.date, repeat);
  if (body.status !== "todo" || body.scope !== "day" || !dates.length)
    return fail("请在一年内选择包含重复日期的范围");
  const key = (rule as { requestId?: unknown }).requestId;
  if (
    key !== undefined &&
    (typeof key !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))
  )
    return fail("周期任务标识无效");
  return { dates, key, repeat: { kind: repeat.kind, until: repeat.until, anchor: body.date } };
}
export function workload(tasks: { plan?: Plan | null; status: string }[]) {
  let total = 0,
    unknown = 0,
    remaining = 0;
  for (const task of tasks) {
    if (!task.plan) {
      unknown++;
      continue;
    }
    total += task.plan.minutes;
    if (task.status !== "done") remaining += task.plan.minutes;
  }
  return { total, unknown, remaining, excess: Math.max(0, total - workMinutes) };
}
export function conflicts(plan: Plan, peers: { plan?: Plan | null }[]) {
  const s = plan.start;
  if (s === null) return "";
  const end = s + plan.minutes;
  if (
    peers.some(
      (t) => t.plan && t.plan.start !== null && t.plan.start < end && t.plan.start + t.plan.minutes > s,
    )
  )
    return "时段重叠";
  if (s < 810 && end > 720) return "与午休重叠";
  return s < 600 || end > 1140 ? "工作时间外" : "";
}
export function queryRange(from: unknown, to: unknown) {
  return dayKey(from) && dayKey(to) && from <= to && daysBetween(from, to) < 42 ? { from, to } : null;
}
export function searchParams(q: unknown, offset: unknown) {
  const term = typeof q === "string" ? q.trim() : "";
  return term && term.length <= 120 && /^\d{1,7}$/.test(String(offset)) ? { term, skip: Number(offset) } : null;
}
export function searchPage<T>(rows: T[], skip: number) {
  return { tasks: rows.slice(0, 25), next: rows.length > 25 ? skip + 25 : null };
}
