import { describe, expect, it } from "vitest";

import { formatPaydayCountdown, getWorkdayCountdown, getShiftClock } from "./workday";
import { greetingByHour } from "./date";

describe("Shanghai office clock", () => {
  it.each([
    ["00:00:00", "距上班", "10:00:00", "夜深了"],
    ["09:59:59.999", "距上班", "00:00:01", "早上好"],
    ["10:00:00", "距午休", "02:00:00", "早上好"],
    ["11:22:40", "距午休", "00:37:20", "中午好"],
    ["11:59:59.999", "距午休", "00:00:01", "中午好"],
    ["12:00:00", "午休剩余", "01:30:00", "中午好"],
    ["13:00:00", "午休剩余", "00:30:00", "中午好"],
    ["12:30:00", "午休剩余", "01:00:00", "中午好"],
    ["13:29:59.999", "午休剩余", "00:00:01", "中午好"],
    ["13:30:00", "距下班", "05:30:00", "下午好"],
    ["15:00:00", "距下班", "04:00:00", "下午好"],
    ["18:59:59.999", "距下班", "00:00:01", "晚上好"],
    ["19:00:00", "已下班", "00:00:00", "晚上好"],
    ["23:59:59", "已下班", "00:00:00", "晚上好"],
  ])("changes period automatically at %s", (at, label, time, greeting) => {
    const now = new Date("2026-12-27T" + at + "+08:00");
    const clock = getShiftClock(now);
    expect(clock).toMatchObject({ label, time });
    expect(clock.fraction).toBeGreaterThanOrEqual(0);
    expect(clock.fraction).toBeLessThanOrEqual(1);
    expect(greetingByHour(now)).toBe(greeting);
  });
  it("keeps the sidebar counting to 19:00 Beijing even on a device in another time zone", () => {
    for (const [hour, status] of [[9, "before-work"], [10, "working"], [13, "lunch"], [19, "off-work"]] as const) {
      expect(getWorkdayCountdown(new Date(Date.UTC(2026, 11, 27, hour - 8)))).toEqual({
        status, hours: 19 - hour, minutes: 0, seconds: 0,
      });
    }
  });
});

describe("monthly payday in Beijing time", () => {
  it.each([
    ["2026-11-01T00:00:00+08:00", "14 天"],
    ["2026-11-14T19:18:30+08:00", "4 小时 41 分钟"],
    ["2026-11-14T15:59:59.999Z", "不足 1 分钟"],
    ["2026-11-14T16:00:00Z", "今天"],
    ["2026-11-15T15:59:59.999Z", "今天"],
    ["2026-11-15T16:00:00Z", "29 天"],
    ["2026-12-31T23:00:00+08:00", "14 天 1 小时"],
    ["2028-02-29T00:00:00+08:00", "15 天"],
  ])("displays the remaining interval at %s", (instant, expected) => {
    expect(formatPaydayCountdown(new Date(instant))).toBe(expected);
  });
});
