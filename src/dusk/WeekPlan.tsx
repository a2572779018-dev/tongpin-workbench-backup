import { useEffect, useState, useRef, type DragEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Plus, Repeat2 } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import type { Task } from "../types";
import {
  conflicts,
  durationText,
  monday,
  monthDay,
  shiftDay,
  timeText,
  workload,
  workMinutes,
  type Plan,
} from "../../shared/planning";

type Props = {
  anchor: { current: string };
  date: string;
  today: string;
  userId: string;
  revision: number;
  edit: (t: Task) => void;
  create: (date: string, start?: number) => void;
  open: (date: string) => void;
  update: (id: string, patch: { date?: string; plan?: Plan | null }) => Promise<Task | null>;
};
const labels = ["一", "二", "三", "四", "五", "六", "日"];
const start = 600,
  end = 1140,
  span = end - start;
const asPercent = (n: number) => (100 * n) / span + "%";
const snap = (n: number) => Math.round(n / 15) * 15;
function minuteAt(element: HTMLElement, y: number) {
  const r = element.getBoundingClientRect();
  return Math.max(start, Math.min(end - 15, start + snap(((y - r.top) * span) / r.height)));
}
function timed(t: Task) {
  return t.plan?.start != null && t.plan.start >= start && t.plan.start + t.plan.minutes <= end;
}
function overlaps(a: Plan, b: Plan) {
  return a.start! < b.start! + Math.max(b.minutes, 30) && b.start! < a.start! + Math.max(a.minutes, 30);
}
// Assign separate tracks to overlapping blocks. Keep non-overlapping times full width.
function tracks(tasks: Task[]) {
  const groups: Task[][] = [];
  for (const t of [...tasks].sort((a, b) => a.plan!.start! - b.plan!.start!)) {
    const last = groups.at(-1);
    if (last?.some((x) => overlaps(x.plan!, t.plan!))) last.push(t);
    else groups.push([t]);
  }
  return groups.flatMap((group) => {
    const columns: Task[] = [];
    const items = group.map((task) => {
      let column = columns.findIndex((prev) => !overlaps(prev.plan!, task.plan!));
      if (column < 0) column = columns.length;
      columns[column] = task;
      return { task, column };
    });
    return items.map((item) => ({ ...item, count: columns.length }));
  });
}
export function WeekPlan({ anchor, date, today, userId, revision, edit, create, open, update }: Props) {
  const { api } = useAuth();
  const [cursor, move] = useState(date),
    [monthly, switchMode] = useState(false);
  useEffect(() => {
    move(date);
  }, [date]);
  const [data, set] = useState<{ from: string; to: string; tasks: Task[] }>();
  const [error, warn] = useState(""),
    [notice, hint] = useState(""),
    [busy, lock] = useState(false);
  const [retry, reload] = useState(0);
  const drag = useRef<Task | null>(null);
  const [target, aim] = useState<{ date: string; time?: number }>();
  const [resizing, resize] = useState<{ id: string; minutes: number }>();
  const from = monday(monthly ? cursor.slice(0, 8) + "01" : cursor);
  const to = monthly ? shiftDay(monday(monthDay(cursor, 0, true)), 6) : shiftDay(from, 6);
  const ready = data?.from === from && data.to === to;
  const dates = Array.from({ length: 1 + (Date.parse(to) - Date.parse(from)) / 86400000 }, (_, i) =>
    shiftDay(from, i),
  );
  const days = dates.map((day) =>
    (ready ? data.tasks : [])
      .filter((t) => t.date === day)
      .sort(
        (a, b) =>
          Number(a.status === "done") - Number(b.status === "done") ||
          (a.plan?.start ?? 1500) - (b.plan?.start ?? 1500) ||
          a.priority.localeCompare(b.priority) ||
          a.title.localeCompare(b.title),
      ),
  );
  useEffect(() => {
    anchor.current = cursor;
  }, [anchor, cursor]);
  const step = (n: number) => move(monthly ? monthDay(cursor, n) : shiftDay(cursor, n * 7));
  useEffect(() => {
    let live = true;
    warn("");
    hint("");
    api<{ tasks: Task[] }>("/api/tasks/plan?from=" + from + "&to=" + to, {
      headers: { "X-Tongpin-Account": userId },
    })
      .then((r) => {
        if (live) set({ from, to, tasks: r.tasks });
      })
      .catch((e) => {
        if (live) warn(e instanceof Error ? e.message : "无法读取计划");
      });
    return () => {
      live = false;
    };
  }, [userId, api, from, to, retry, revision]);
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => reload((n) => n + 1), 180);
    }
    window.addEventListener("tongpin:task-sync", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("tongpin:task-sync", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  async function save(t: Task, day: string, plan?: Plan | null) {
    if (busy) return;
    if (t.date < today || day < today || t.status === "done") return hint("仅可调整今天及以后的未完成任务");
    if (day !== t.date && t.assignedBy) return hint("指派任务只能调整当天时段");
    if (plan?.start != null && plan.start + plan.minutes > end)
      return hint("时段超过 19:00，请调整开始时间或预计用时");
    lock(true);
    hint("");
    try {
      const next = await update(t.id, {
        ...(day === t.date ? {} : { date: day }),
        ...(plan === undefined ? {} : { plan }),
      });
      if (next) set((prev) => prev && { ...prev, tasks: prev.tasks.map((x) => (x.id === t.id ? next : x)) });
      else reload((n) => n + 1);
    } finally {
      lock(false);
    }
  }
  function dropZone(day: string, zone: "time" | "day" | "month") {
    function time(e: DragEvent<HTMLElement>) {
      return zone === "time" ? minuteAt(e.currentTarget, e.clientY) : undefined;
    }
    return {
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!drag.current) return;
        e.preventDefault();
        const minute = time(e);
        if (target?.date !== day || target.time !== minute) aim({ date: day, time: minute });
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        const t = drag.current;
        if (!t) return;
        e.preventDefault();
        drag.current = null;
        aim(undefined);
        if (zone === "month") {
          if (day !== t.date) void save(t, day);
          return;
        }
        const minute = time(e);
        if (minute === undefined && !t.plan && day === t.date) return;
        const plan =
          minute === undefined
            ? t.plan
              ? { minutes: t.plan.minutes, start: null }
              : null
            : { minutes: t.plan?.minutes ?? 30, start: minute };
        void save(t, day, plan);
      },
    };
  }
  function grab(t: Task) {
    return {
      draggable: !busy && t.status !== "done" && t.date >= today,
      onDragStart: (e: DragEvent) => {
        drag.current = t;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.id);
      },
      onDragEnd: () => {
        drag.current = null;
        aim(undefined);
      },
    };
  }
  function handleResize(e: PointerEvent<HTMLSpanElement>, t: Task) {
    const node = e.currentTarget,
      grid = node.closest<HTMLElement>(".tp-time-grid")!;
    e.preventDefault();
    e.stopPropagation();
    node.setPointerCapture(e.pointerId);
    const initial = e.clientY;
    let minutes = t.plan!.minutes;
    node.onpointermove = (event) => {
      minutes = Math.min(
        end - t.plan!.start!,
        Math.max(15, snap(t.plan!.minutes + ((event.clientY - initial) * span) / grid.clientHeight)),
      );
      resize({ id: t.id, minutes });
    };
    node.onlostpointercapture = () => {
      node.onpointermove = null;
      node.onpointerup = null;
      resize(undefined);
    };
    node.onpointerup = () => {
      if (minutes !== t.plan!.minutes) void save(t, t.date, { ...t.plan!, minutes });
    };
  }
  function load(i: number) {
    const stats = workload(days[i]);
    const label =
      (stats.excess ? "超出 " + durationText(stats.excess) : "已排 " + durationText(stats.total)) +
      (stats.unknown ? " · " + stats.unknown + " 项未估时" : "");
    return (
      <div
        className="tp-load"
        data-over={!!stats.excess}
        title={label + "，未完成预估 " + durationText(stats.remaining)}
      >
        <i>
          <i style={{ width: Math.min(100, (stats.total / workMinutes) * 100) + "%" }} />
        </i>
        <small>
          {stats.excess ? "超 " + durationText(stats.excess) : stats.total ? durationText(stats.total) : "—"}
          {stats.unknown > 0 && <span>未估 {stats.unknown}</span>}
        </small>
      </div>
    );
  }
  function chip(t: Task, i: number) {
    const note = t.plan
      ? conflicts(
          t.plan,
          days[i].filter((x) => x.id !== t.id),
        )
      : "";
    return (
      <button
        type="button"
        key={t.id}
        className="tp-chip"
        data-p={t.priority}
        data-done={t.status === "done"}
        {...grab(t)}
        title={[t.title, t.plan && durationText(t.plan.minutes), note].filter(Boolean).join(" · ")}
        onClick={() => edit(t)}
      >
        {t.series && <Repeat2 size={12} />}
        {t.plan?.start != null && timeText(t.plan.start) + " "}
        {t.title}
      </button>
    );
  }
  return (
    <article className="tp-planner">
      <div className="tp-toolbar">
        <h2>
          {monthly
            ? Number(cursor.slice(0, 4)) + "年" + Number(cursor.slice(5, 7)) + "月"
            : from.slice(5).replace("-", " / ") + " – " + to.slice(5).replace("-", " / ")}
        </h2>
        <button aria-label="上一页" onClick={() => step(-1)}>
          <ChevronLeft size={15} />
        </button>
        <button onClick={() => move(today)}>{monthly ? "本月" : "本周"}</button>
        <button aria-label="下一页" onClick={() => step(1)}>
          <ChevronRight size={15} />
        </button>
        <div className="tp-switch">
          {["周", "月"].map((title, i) => (
            <button key={title} aria-pressed={monthly === !!i} onClick={() => switchMode(!!i)}>
              {title}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert">
          {error} <button onClick={() => reload((n) => n + 1)}>重试</button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!ready ? (
        error ? null : (
          <p>读取中…</p>
        )
      ) : (
        <div className="tp-scroll">
          {monthly ? (
            <div className="tp-month">
              {labels.map((l) => (
                <b key={l}>周{l}</b>
              ))}
              {dates.map((day, i) => (
                <div
                  key={day}
                  data-dim={day.slice(0, 7) !== cursor.slice(0, 7)}
                  data-target={target?.date === day}
                  {...dropZone(day, "month")}
                >
                  <button
                    data-today={day === today}
                    aria-label={day + " 周计划"}
                    onClick={() => {
                      move(day);
                      switchMode(false);
                    }}
                  >
                    {Number(day.slice(-2))}
                  </button>
                  {days[i].length > 0 && load(i)}
                  {days[i].slice(0, 2).map((t) => chip(t, i))}
                  {days[i].length > 2 && <button onClick={() => open(day)}>另 {days[i].length - 2} 项</button>}
                </div>
              ))}
            </div>
          ) : (
            <div className="tp-week">
              <aside>
                每日
                <br />
                7.5h
              </aside>
              {dates.map((day, i) => (
                <header key={day}>
                  <button data-today={day === today} aria-label={day + " 任务"} onClick={() => open(day)}>
                    周{labels[i]}  {Number(day.slice(-2))}
                  </button>
                  {load(i)}
                </header>
              ))}
              <aside>未排期</aside>
              {dates.map((day, i) => (
                <section
                  key={day}
                  className="tp-pool"
                  data-target={target?.date === day && target.time === undefined}
                  {...dropZone(day, "day")}
                >
                  {days[i].filter((t) => !timed(t)).map((t) => chip(t, i))}
                  {day >= today && (
                    <button className="tp-add" aria-label={day + " 新建任务"} onClick={() => create(day)}>
                      <Plus size={13} />
                    </button>
                  )}
                </section>
              ))}
              <aside className="tp-hours">
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} style={{ top: asPercent(i * 60) }}>
                    {10 + i}:00
                  </span>
                ))}
              </aside>
              {dates.map((day, i) => (
                <section
                  key={day}
                  className="tp-time-grid"
                  {...dropZone(day, "time")}
                  onDoubleClick={(e) => {
                    if (e.target === e.currentTarget && day >= today)
                      create(day, minuteAt(e.currentTarget, e.clientY));
                  }}
                >
                  <i className="tp-lunch" title="午休 12:00–13:30">
                    {i === 3 ? "午休" : ""}
                  </i>
                  {tracks(days[i].filter(timed)).map(({ task: t, column, count }) => {
                    const plan = t.plan!,
                      minute = plan.start!,
                      minutes = resizing?.id === t.id ? resizing.minutes : plan.minutes;
                    const note = conflicts(
                      plan,
                      days[i].filter((x) => x.id !== t.id),
                    );
                    const caption = timeText(minute) + "–" + timeText(minute + minutes);
                    return (
                      <div
                        key={t.id}
                        className="tp-block"
                        data-p={t.priority}
                        data-done={t.status === "done"}
                        data-warn={Boolean(note)}
                        style={{
                          left: (column / count) * 100 + "%",
                          width: 100 / count + "%",
                          top: asPercent(minute - start),
                          height: asPercent(minutes),
                        }}
                      >
                        <button
                          {...grab(t)}
                          title={[t.title, caption, note].filter(Boolean).join(" · ")}
                          onClick={() => edit(t)}
                        >
                          <strong>
                            {note ? "! " : ""}
                            {t.title}
                          </strong>
                          <small>{resizing?.id === t.id ? durationText(minutes) : note || caption}</small>
                        </button>
                        {day >= today && t.status !== "done" && (
                          <span title="拖动调整用时" onPointerDown={(e) => handleResize(e, t)} />
                        )}
                      </div>
                    );
                  })}
                  {target?.date === day && target.time != null && (
                    <div className="tp-aim" style={{ top: asPercent(target.time - start) }}>
                      {timeText(target.time)} · {durationText(drag.current?.plan?.minutes ?? 30)}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
