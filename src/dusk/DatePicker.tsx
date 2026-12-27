import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { addDays, fromDateKey, getWeek, startOfWeek, toDateKey } from "../lib/date";
import { useAuth } from "../auth/AuthContext";

const days = ["一", "二", "三", "四", "五", "六", "日"];
type Totals = Record<string, { total: number; done: number }>;
type Props = {
  value: string;
  today: string;
  change: (date: string) => void;
  summary: Totals;
  create: () => void;
};

export function DatePicker({ value, today, change, summary, create }: Props) {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(false);
  const [counts, setCounts] = useState<Totals>({});
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const date = fromDateKey(value);
  const first = startOfWeek(new Date(date.getFullYear(), date.getMonth(), 1));
  const range = month ? Array.from({ length: 42 }, (_, i) => addDays(first, i)) : getWeek(date);
  const from = toDateKey(range[0]),
    to = toDateKey(range[range.length - 1]);
  const position = range.findIndex((d) => toDateKey(d) === value);
  const total = summary[value] ?? counts[value];
  function dismiss() {
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") dismiss();
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  // The board already reads the selected week. Only fetch extra days in month mode.
  useEffect(() => {
    if (!open || !month) return;
    let current = true;
    setCounts({});
    api<{ summary: Totals }>("/api/tasks/summary?from=" + from + "&to=" + to)
      .then((result) => {
        if (current) setCounts(result.summary);
      })
      .catch(() => {
        /* Date selection remains available without extra dots. */
      });
    return () => {
      current = false;
    };
  }, [api, open, month, from, to]);
  function shift(n: number) {
    if (!month) return change(toDateKey(addDays(date, n * 7)));
    const next = new Date(date.getFullYear(), date.getMonth() + n, 1);
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0);
    next.setDate(Math.min(date.getDate(), last.getDate()));
    change(toDateKey(next));
  }
  function navigate(e: KeyboardEvent) {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!Object.hasOwn(offsets, e.key)) return;
    e.preventDefault();
    change(toDateKey(addDays(date, offsets[e.key])));
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLButtonElement>('[aria-current="date"]')?.focus({ preventScroll: true }),
    );
  }
  return (
    <div className="compact-calendar" ref={root}>
      <button className="dusk-step" aria-label="前一天" onClick={() => change(toDateKey(addDays(date, -1)))}>
        <ChevronLeft size={15} />
      </button>
      <button
        className="compact-calendar__trigger"
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="选择任务日期"
        ref={toggle}
        onClick={() => setOpen((v) => !v)}
      >
        {value === today ? "今天" : "选择日期"}
      </button>
      <button className="dusk-step" aria-label="后一天" onClick={() => change(toDateKey(addDays(date, 1)))}>
        <ChevronRight size={15} />
      </button>
      {open && (
        <div
          className="compact-calendar__popover dusk-pick"
          data-month={month}
          role="dialog"
          aria-label="选择任务日期"
        >
          <div className="pick-row">
            <div className="pick-modes">
              <button aria-pressed={!month} onClick={() => setMonth(false)}>
                周
              </button>
              <button aria-pressed={month} onClick={() => setMonth(true)}>
                月
              </button>
            </div>
            <div className="pick-nav">
              <button aria-label={month ? "上个月" : "上一周"} onClick={() => shift(-1)}>
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={() => {
                  change(today);
                  dismiss();
                }}
              >
                回到今天
              </button>
              <button aria-label={month ? "下个月" : "下一周"} onClick={() => shift(1)}>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className="pick-row pick-number" aria-live="polite">
            <strong key={value}>{String(date.getDate()).padStart(2, "0")}</strong>
            <div>
              星期{days[position % 7]}
              <span>
                {date.getFullYear()} 年 {date.getMonth() + 1} 月
              </span>
            </div>
          </div>
          <div className="pick-track" onKeyDown={navigate}>
            {days.map((d, i) => (
              <span key={d} className={i >= 5 ? "weekend" : ""}>
                {d}
              </span>
            ))}
            <i
              className="pick-puck"
              aria-hidden="true"
              style={{
                transform: "translate(" + (position % 7) * 100 + "%," + Math.floor(position / 7) * 100 + "%)",
              }}
            />
            {range.map((d, i) => {
              const day = toDateKey(d);
              const stats = summary[day] ?? counts[day];
              return (
                <button
                  key={i}
                  tabIndex={day === value ? 0 : -1}
                  data-day={day}
                  aria-current={day === value ? "date" : undefined}
                  aria-label={day + (stats ? "，" + stats.total + " 项任务" : "")}
                  className={month && d.getMonth() !== date.getMonth() ? "outside" : ""}
                  onClick={() => change(day)}
                >
                  {d.getDate()}
                  {stats?.total > 0 && <i className={stats.done === stats.total ? "complete" : ""} />}
                </button>
              );
            })}
          </div>
          <div className="pick-row pick-footer">
            <span>
              {total
                ? total.total
                  ? total.total + " 项任务 · " + total.done + " 项已完成"
                  : "暂无任务"
                : value}
            </span>
            {value >= today && (
              <button
                aria-label="在所选日期新建任务"
                onClick={() => {
                  dismiss();
                  create();
                }}
              >
                <Plus size={17} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
