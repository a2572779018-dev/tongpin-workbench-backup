import { WorkReport } from "./WorkReport";
import { Greeting } from "./OfficeClock";
import { useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  LayoutDashboard,
  Folder,
  CalendarDays, CalendarRange, FileText,
  Plus,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
  CircleCheck,
} from "lucide-react";
import { addDays, fromDateKey, toDateKey } from "../lib/date";
import type { Task, TaskStatus, User } from "../types";
import { DuskContext, Sheet } from "./DuskNav";

type Daily = { total: number; done: number; doing: number };
const groups = [
  ["todo", "接下来", Circle],
  ["doing", "正在做", Clock3],
  ["done", "已完成", CircleCheck],
] as const;
type Props = {
  date: string;
  today: string;
  tasks: Task[];
  week: Date[];
  summary: Record<string, Daily>;
  onEdit: (t: Task) => void;
  ready: boolean;
  user: User;
  change: (date: string) => void;
  countdown: ReactNode;
  create: () => void;
  backlog: ReactNode;
};
function Trend({
  status,
  week,
  summary,
  date,
  total,
}: { status: TaskStatus; total: number } & Pick<Props, "week" | "summary" | "date">) {
  const values = week.map((day) => {
    const key = toDateKey(day),
      s = summary[key];
    if (key === date) return total;
    return !s ? undefined : status === "todo" ? Math.max(0, s.total - s.doing - s.done) : s[status];
  });
  const high = Math.max(1, ...values.map((v) => v ?? 0));
  return (
    <svg className="spark" viewBox="0 0 168 20" preserveAspectRatio="none" aria-label="本周趋势">
      <path
        stroke="currentColor"
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        d={values
          .map((v, i) =>
            v === undefined
              ? ""
              : (values[i - 1] === undefined ? "M" : "L") + (2 + i * 27.3) + " " + (17 - (v / high) * 14),
          )
          .join(" ")}
      />
      {values.map(
        (v, i) =>
          v !== undefined && (
            <circle
              key={i}
              cx={2 + i * 27.3}
              cy={17 - (v / high) * 14}
              r={values[i - 1] === undefined && values[i + 1] === undefined ? 2 : 0}
              fill="currentColor"
            />
          ),
      )}
    </svg>
  );
}
export function DuskTasks({
  date,
  today,
  tasks,
  week,
  summary,
  onEdit,
  ready,
  user,
  change,
  countdown,
  create,
  backlog,
}: Props) {
  const { panel, select } = useContext(DuskContext);
  const [report, showReport] = useState(false);
  const [header, head] = useState<HTMLElement | null>(null);
  const [side, mount] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    mount(document.getElementById("dusk-tasks"));
    head(document.getElementById("dusk-header"));
  }, []);
  const [group, pick] = useState<TaskStatus>();
  const [query, filter] = useState("");
  const matching = tasks.filter(
    (t) =>
      t.status === group && (t.title + " " + t.details).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const overview = panel === "overview",
    calendar = panel === "calendar";
  const Icon = panel==="planner"?CalendarRange:overview ? LayoutDashboard : calendar ? CalendarDays : Folder;
  const current = fromDateKey(date);
  const entries = overview
    ? [...tasks].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 6)
    : tasks;
  const left = tasks.filter((t) => t.status !== "done").length;
  const shift = (n: number) => change(toDateKey(addDays(current, n)));
  const when = current.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
  const caption = panel==="planner"?"同频周计划":overview ? "工作概览" : calendar ? "工作日历" : "我的任务";
  return (
    <>
      {header &&
        createPortal(
          <>
            <div className="heading">
              <Icon />
              {caption}
            </div>
            {user.role==="member"&&<button type="button" className="tp-report-open" aria-label="工作汇报" title="日报与周报" onClick={()=>showReport(true)}><FileText size={17}/><span>工作汇报</span></button>}
            <button type="button" className="new" onClick={()=>create()}>
              <Plus />
              新建任务
            </button>
          </>,
          header,
        )}
      {report&&<WorkReport user={user} today={today} close={()=>showReport(false)}/>}
      {side && countdown && createPortal(countdown, side)}
      {(overview || calendar) && (
        <article className="dusk-overview" key={panel}>
          {overview ? (
            <>
              <h1>
                <Greeting />，{user.name}
              </h1>
              <div className="dusk-subline">
                <div className="subtitle">
                  {ready
                    ? left
                      ? "今天还有 " + left + " 项任务待完成"
                      : tasks.length
                        ? "今天的任务已全部完成"
                        : "今天暂无任务"
                    : "正在读取任务…"}
                </div>
                {backlog}
              </div>
              <section className="stats dusk-metrics">
                {groups.map(([id, title]) => {
                  const count = tasks.filter((t) => t.status === id).length;
                  return (
                    <button
                      key={id}
                      className="metric"
                      disabled={!ready}
                      onClick={() => {
                        pick(id);
                        filter("");
                      }}
                    >
                      {title}
                      <b className="number">
                        {ready ? count : "–"}
                        <small>项</small>
                      </b>
                      {ready && <Trend status={id} week={week} date={date} total={count} summary={summary} />}
                    </button>
                  );
                })}
              </section>
            </>
          ) : (
            <>
              <div className="dusk-date">
                <h1>{when}</h1>
                <div>
                  <button onClick={() => shift(-1)} aria-label="前一天">
                    <ChevronLeft />
                  </button>
                  <button onClick={() => change(today)}>今天</button>
                  <button onClick={() => shift(1)} aria-label="后一天">
                    <ChevronRight />
                  </button>
                </div>
              </div>
              <div className="dusk-week">
                {week.map((d, i) => {
                  const key = toDateKey(d);
                  return (
                    <button
                      key={key}
                      aria-current={key === date ? "date" : undefined}
                      onClick={() => change(key)}
                    >
                      {"一二三四五六日"[i]}
                      <b>{d.getDate()}</b>
                      <i data-has={!!(summary[key]?.total || (key === date && tasks.length))} />
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <h2>{overview ? "最近动态" : "当天安排"}</h2>
          <div className="feed">
            {entries.map((t) => {
              const [, label, State] = groups.find(([id]) => id === t.status)!;
              return (
                <button key={t.id} className="activity" onClick={() => onEdit(t)}>
                  <i data-state={t.status}>
                    <State size={21} />
                  </i>
                  <b>{t.title}</b>
                  <span>{label}</span>
                  <time>
                    {new Date(t.updatedAt).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })}
                  </time>
                </button>
              );
            })}
            {ready && !entries.length && (
              <button className="dusk-empty" onClick={() => select("home")}>
                {overview ? "查看我的任务" : "查看当日任务"}
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        </article>
      )}
      {group && (
        <Sheet
          title={date + " · " + groups.find(([id]) => id === group)?.[1]}
          close={() => pick(undefined)}
          kind="dusk-tasks-sheet"
        >
          <input
            className="dusk-search"
            value={query}
            autoFocus
            aria-label="搜索任务"
            placeholder="搜索任务"
            onChange={(e) => filter(e.target.value)}
          />
          <div className="dusk-results">
            {matching.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  pick(undefined);
                  onEdit(t);
                }}
              >
                <small>{t.priority.toUpperCase()}</small>
                <span>{t.title}</span>
                <ChevronRight />
              </button>
            ))}
            {!matching.length && <p>{query ? "未找到匹配的任务" : "暂无任务"}</p>}
          </div>
        </Sheet>
      )}
    </>
  );
}
