const WORK_START = 10 * 3600;
const BREAK_START = 12 * 3600 + 30 * 60;
export const WORK_RESUME = 13 * 3600 + 30 * 60;
const WORK_END = 19 * 3600;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

export function beijingSeconds(now: Date) {
  const local = new Date(now.getTime() + BEIJING_OFFSET_MS);
  return local.getUTCHours() * 3600 + local.getUTCMinutes() * 60 + local.getUTCSeconds();
}

function period(now: Date) {
  const second = beijingSeconds(now);
  if (second < WORK_START) return { second, start: 0, end: WORK_START, label: "距上班", status: "before-work" } as const;
  if (second < BREAK_START) return { second, start: WORK_START, end: BREAK_START, label: "距午休", status: "working" } as const;
  if (second < WORK_RESUME) return { second, start: BREAK_START, end: WORK_RESUME, label: "午休剩余", status: "lunch" } as const;
  if (second < WORK_END) return { second, start: WORK_RESUME, end: WORK_END, label: "距下班", status: "working" } as const;
  return { second, start: WORK_END, end: WORK_END, label: "已下班", status: "off-work" } as const;
}

function splitSeconds(remaining: number) {
  return {
    hours: Math.floor(remaining / 3600),
    minutes: Math.floor((remaining % 3600) / 60),
    seconds: remaining % 60,
  };
}

export function getShiftClock(now: Date) {
  const { second, start, end, label, status } = period(now);
  const remaining = Math.max(end - second, 0);
  const { hours, minutes, seconds } = splitSeconds(remaining);
  return {
    status, label, time: [hours, minutes, seconds].map(formatCountdownUnit).join(":"),
    fraction: remaining ? remaining / (end - start) : 0,
  };
}

export function getWorkdayCountdown(now: Date) {
  const { status, second } = period(now);
  return { status, ...splitSeconds(Math.max(0, WORK_END - second)) };
}

export type WorkdayCountdown = ReturnType<typeof getWorkdayCountdown>;

export function formatCountdownUnit(value: number): string {
  return String(value).padStart(2, "0");
}

const PAYDAY = 15;

export function formatPaydayCountdown(now: Date): string {
  const beijing = new Date(now.getTime() + BEIJING_OFFSET_MS);
  const day = beijing.getUTCDate();
  if (day === PAYDAY) return "今天";

  const month = beijing.getUTCMonth() + (day > PAYDAY ? 1 : 0);
  const payday = Date.UTC(beijing.getUTCFullYear(), month, PAYDAY) - BEIJING_OFFSET_MS;
  const remainingMinutes = Math.floor((payday - now.getTime()) / 60_000);
  const days = Math.floor(remainingMinutes / 1440);
  const hours = Math.floor(remainingMinutes / 60) % 24;
  const minutes = remainingMinutes % 60;
  return [
    days && `${days} 天`,
    hours && `${hours} 小时`,
    minutes && `${minutes} 分钟`,
  ].filter(Boolean).join(" ") || "不足 1 分钟";
}
