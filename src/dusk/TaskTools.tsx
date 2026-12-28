import { useEffect, useState } from "react";
import { ChevronDown, Repeat2, RotateCw, Search } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import type { Task, TaskAuditEvent } from "../types";
import { conflicts, frequencies, timeText, type Plan } from "../../shared/planning";

export function PlanFields({
  value,
  change,
  peers = [],
}: {
  value: Plan | null;
  change: (p: Plan | null) => void;
  peers?: Task[];
}) {
  const hint = value ? conflicts(value, peers) : "";
  return (
    <div className="tp-fields">
      <label>
        预计用时（分钟）
        <input
          type="number"
          placeholder="未估时"
          min={1}
          max={1440}
          step={1}
          value={value?.minutes ?? ""}
          onChange={(e) =>
            change(e.target.value ? { minutes: e.target.valueAsNumber, start: value?.start ?? null } : null)
          }
        />
      </label>
      <label>
        开始时间
        <input
          type="time"
          value={value?.start == null ? "" : timeText(value.start)}
          onChange={(e) => {
            const [h, m] = e.target.value.split(":").map(Number);
            if (e.target.value) change({ minutes: value?.minutes ?? 30, start: 60 * h + m });
            else if (value) change({ ...value, start: null });
          }}
        />
      </label>
      {hint && <small>{hint}</small>}
    </div>
  );
}

export const statusNames = { doing: "正在做", todo: "接下来", done: "已完成" };
const actions = {
  created: "创建任务",
  updated: "修改任务",
  assigned: "收到指派",
  deleted: "删除任务",
  completed: "完成任务",
  reopened: "重新打开",
  carried_over: "结转任务",
};
const fields = {
  title: "标题",
  details: "说明",
  status: "状态",
  priority: "优先级",
  date: "日期",
  plan: "排期",
};
type RecordList = {
  days: number | null;
  incomplete: boolean;
  history: (Pick<TaskAuditEvent, "id" | "action" | "changes" | "createdAt"> & {
    date: string;
    title: string;
  })[];
};
function display(field: string, v: string | null) {
  if (!v) return "无";
  if (field === "status") return statusNames[v as Task["status"]] ?? v;
  return field === "priority" ? v.toUpperCase() : v;
}
export function History({ task, onStop }: { task: Task; onStop: () => void }) {
  const { api } = useAuth();
  const [data, setData] = useState<RecordList>();
  const [error, fail] = useState("");
  const [retry, reload] = useState(0);
  const [confirm, ask] = useState(false);
  const [busy, wait] = useState(false);
  const [stopError, warn] = useState("");
  const series = task.series;
  useEffect(() => {
    let live = true;
    fail("");
    api<RecordList>("/api/tasks/" + encodeURIComponent(task.id) + "/history", {
      headers: { "X-Tongpin-Account": task.userId },
    })
      .then((value) => {
        if (live) setData(value);
      })
      .catch(() => {
        if (live) fail("任务记录暂时无法读取");
      });
    return () => {
      live = false;
    };
  }, [api, task.id, task.userId, retry]);
  async function stop() {
    if (!series || busy) return;
    wait(true);
    try {
      await api("/api/tasks/series/" + series.id + "/stop", {
        method: "POST",
        headers: { "X-Tongpin-Account": task.userId },
      });
      onStop();
    } catch (e) {
      warn(e instanceof Error ? e.message : "停止重复失败");
      wait(false);
    }
  }
  const days = data?.days;
  return (
    <section className="tp-history">
      {series && (
        <div className="tp-series">
          <span>
            <Repeat2 size={15} /> {frequencies[series.kind]} · 至 {series.until}
          </span>
          <button type="button" disabled={busy} onClick={() => ask(!confirm)}>
            {confirm ? "取消" : "停止重复"}
          </button>
          {confirm && (
            <div>
              将移除明天起未修改的待办，保留今天及已变更的任务。
              <button type="button" disabled={busy} onClick={stop}>
                确认停止
              </button>
            </div>
          )}
          {stopError && <div role="alert">{stopError}</div>}
        </div>
      )}
      <details>
        <summary>
          任务记录
          {days != null && days > 0 && (
            <span title={"滞留 " + days + " 天"} aria-label={"滞留 " + days + " 天"}>
              <RotateCw size={14} />
              {days}
            </span>
          )}
          <ChevronDown size={15} />
        </summary>
        {error ? (
          <p role="alert">
            {error}{" "}
            <button type="button" onClick={() => reload((n) => n + 1)}>
              重试
            </button>
          </p>
        ) : !data ? (
          <small>读取中…</small>
        ) : (
          <>
            {data.incomplete && <small>早期记录不完整</small>}
            {data.history.map((item) => (
              <article key={item.id}>
                <time>
                  {new Date(item.createdAt).toLocaleString("zh-CN", {
                    timeZone: "Asia/Shanghai",
                    hour12: false,
                  })}
                </time>
                <b>{actions[item.action]}</b>
                {item.changes.length === 0 && (
                  <small>
                    {item.date} · {item.title}
                  </small>
                )}
                {item.changes.map((c, i) => (
                  <small key={i}>
                    {fields[c.field]}　{display(c.field, c.before)} → {display(c.field, c.after)}
                  </small>
                ))}
              </article>
            ))}
          </>
        )}
      </details>
    </section>
  );
}

export function TaskSearch({
  term,
  account,
  open,
}: {
  term: string;
  account: string;
  open: (task: Task) => void;
}) {
  const { api } = useAuth();
  const [rows, show] = useState<Task[]>([]),
    [offset, page] = useState(0);
  const [next, more] = useState<number | null>(null),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  const [retry, reload] = useState(0);
  useEffect(() => {
    let active = true;
    wait(true);
    fail("");
    const timer = setTimeout(
      () => {
        api<{ tasks: Task[]; next: number | null }>(
          "/api/tasks/search?q=" + encodeURIComponent(term) + "&offset=" + offset,
          { headers: { "X-Tongpin-Account": account } },
        )
          .then((result) => {
            if (!active) return;
            show((prev) =>
              offset
                ? [...prev, ...result.tasks.filter((t) => !prev.some((x) => x.id === t.id))]
                : result.tasks,
            );
            more(result.next);
          })
          .catch((e) => {
            if (active) fail(e instanceof Error ? e.message : "搜索失败");
          })
          .finally(() => {
            if (active) wait(false);
          });
      },
      offset ? 0 : 230,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [account, term, offset, api, retry]);
  return (
    <section className="tp-search">
      <small>
        <Search size={13} /> 我的任务 · 全部日期
      </small>
      {rows.map((t) => (
        <button key={t.id} type="button" onClick={() => open(t)}>
          <b>{t.title}</b>
          <time>
            {t.date} · {statusNames[t.status]}
          </time>
          {t.details && <span>{t.details}</span>}
        </button>
      ))}
      {busy ? (
        <p>搜索中…</p>
      ) : error ? (
        <p role="alert">
          {error} <button onClick={() => reload((n) => n + 1)}>重试</button>
        </p>
      ) : !rows.length ? (
        <p>未找到相关任务</p>
      ) : next !== null ? (
        <button onClick={() => page(next)}>加载更多</button>
      ) : null}
    </section>
  );
}
