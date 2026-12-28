import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowUpRight,
  Check,
  Circle,
  CircleCheck,
  RefreshCw,
  LoaderCircle,
  Plus,
  X,
} from "lucide-react";
import {
  formatQuickTaskDate,
  normalizeQuickTaskTitle,
  QUICK_TASK_PRIORITIES,
  shanghaiDateKey,
  sortQuickTasks,
} from "../lib/quickTaskPanel";
import { bindButtonGlow } from "../dusk/buttonGlow";
import { Mark } from "../dusk/Mark";
import { motionEnabled } from "../dusk/taskMotion";
import { revealQuickPanel, trackQuickRow, useQuickRows } from "./quickTaskMotion";
import { TASK_PRIORITY_META } from "../lib/taskPriority";
import type { Task, TaskPriority, TaskStatus } from "../types";

type QuickTaskCommand =
  | { type: "list-today" }
  | { type: "create"; title: string; priority: TaskPriority }
  | { type: "update-status"; taskId: string; status: TaskStatus };

interface QuickTaskBridge {
  request(command: QuickTaskCommand): Promise<unknown>;
  closePanel(): Promise<unknown>;
  openMain(): Promise<unknown>;
  onPanelVisibility?(callback: (visible: boolean) => void): () => void;
  onTasksChanged?(callback: () => void): () => void;
}

const SYNC_FAILURE = "同步失败";
const PREVIEW_USER_ID = "preview-member";

function getBridge(): QuickTaskBridge | undefined {
  return (
    window as unknown as {
      tongpinQuick?: QuickTaskBridge;
    }
  ).tongpinQuick;
}

function fixtureTask(
  id: string,
  title: string,
  priority: TaskPriority,
  status: TaskStatus,
  createdOffsetMinutes: number,
): Task {
  const date = shanghaiDateKey();
  const createdAt = new Date(Date.now() - createdOffsetMinutes * 60_000).toISOString();
  return {
    id,
    userId: PREVIEW_USER_ID,
    date,
    title,
    details: "",
    status,
    priority,
    origin: "self",
    assignedBy: null,
    assignmentId: null,
    sourceTaskId: null,
    assignmentDeliveredAt: null,
    assignmentViewedAt: null,
    completedAt: status === "done" ? createdAt : null,
    createdAt,
    updatedAt: createdAt,
  };
}

function createPreviewTasks(): Task[] {
  return [
    fixtureTask("preview-1", "确认新版即时通知到达情况", "p0", "doing", 74),
    fixtureTask("preview-2", "整理今日客户沟通重点", "p1", "todo", 48),
    fixtureTask("preview-3", "复核 LORA 链数据驾驶舱", "p2", "todo", 35),
    fixtureTask("preview-4", "跟进 Windows 安装反馈", "p2", "todo", 26),
    fixtureTask("preview-5", "更新本周素材清单", "p3", "todo", 19),
    fixtureTask("preview-6", "归档已完成文档", "p4", "done", 9),
  ];
}

function readTasks(value: unknown): Task[] | null {
  if (Array.isArray(value)) {
    return value as Task[];
  }
  if (value && typeof value === "object" && "tasks" in value) {
    const tasks = (value as { tasks?: unknown }).tasks;
    return Array.isArray(tasks) ? (tasks as Task[]) : null;
  }
  return null;
}

function readTask(value: unknown): Task | null {
  if (value && typeof value === "object" && "task" in value) {
    const task = (value as { task?: unknown }).task;
    return task && typeof task === "object" ? (task as Task) : null;
  }
  return null;
}

export function QuickTaskPanel() {
  const isPreview = new URLSearchParams(window.location.search).get("preview") === "1";
  const [tasks, setTasks] = useState<Task[]>(() => (isPreview ? createPreviewTasks() : []));
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("p2");
  const [loading, setLoading] = useState(!isPreview);
  const [submitting, setSubmitting] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const panelRef = useRef<HTMLElement>(null);
  const [hold, setHold] = useState<{ id: string; index: number } | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const refreshGenerationRef = useRef(0);
  const dateKey = shanghaiDateKey();

  useLayoutEffect(() => {
    document.documentElement.dataset.surface = "quick-panel";
    document.body.classList.add("quick-panel-surface");
    return () => {
      delete document.documentElement.dataset.surface;
      document.body.classList.remove("quick-panel-surface");
    };
  }, []);

  useEffect(bindButtonGlow, []);

  const refreshTasks = useCallback(async () => {
    if (isPreview) {
      return;
    }

    const bridge = getBridge();
    if (!bridge) {
      setError("快捷待办暂不可用");
      setLoading(false);
      return;
    }

    const generation = ++refreshGenerationRef.current;
    setLoading(true);
    setError("");
    try {
      const result = await bridge.request({ type: "list-today" });
      const nextTasks = readTasks(result);
      if (!nextTasks) {
        throw new Error("Invalid quick-task response");
      }
      if (generation === refreshGenerationRef.current) {
        setTasks(nextTasks);
      }
    } catch {
      if (generation === refreshGenerationRef.current) {
        setError(SYNC_FAILURE);
      }
    } finally {
      if (generation === refreshGenerationRef.current) {
        setLoading(false);
      }
    }
  }, [isPreview]);

  useEffect(() => {
    void refreshTasks();
  }, [refreshTasks]);

  useEffect(() => {
    const bridge = getBridge();
    let focusTimer = 0;
    const reveal = () => {
      window.clearTimeout(focusTimer);
      revealQuickPanel(panelRef.current);
      focusTimer = window.setTimeout(() => titleInputRef.current?.focus({ preventScroll: true }), 70);
    };
    const removers: Array<() => void> = [];

    if (bridge?.onPanelVisibility) {
      removers.push(
        bridge.onPanelVisibility((visible) => {
          if (!visible) {
            window.clearTimeout(focusTimer);
            return;
          }
          reveal();
          void refreshTasks();
        }),
      );
    }
    if (bridge?.onTasksChanged) {
      removers.push(bridge.onTasksChanged(() => void refreshTasks()));
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        void bridge?.closePanel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    reveal();

    return () => {
      window.clearTimeout(focusTimer);
      removers.forEach((remove) => remove());
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [refreshTasks]);

  // Keep the checkmark under the pointer briefly, then settle into priority order.
  const sortedTasks = useMemo(() => {
    const ordered = sortQuickTasks(tasks);
    if (hold) {
      const index = ordered.findIndex((task) => task.id === hold.id);
      if (index >= 0 && index !== hold.index) {
        const [checked] = ordered.splice(index, 1);
        ordered.splice(hold.index, 0, checked);
      }
    }
    return ordered;
  }, [tasks, hold]);
  const listRef = useQuickRows(sortedTasks);
  useEffect(() => {
    if (!hold || updatingTaskId) return;
    const timer = window.setTimeout(() => setHold(null), 260);
    return () => window.clearTimeout(timer);
  }, [hold, updatingTaskId]);

  useLayoutEffect(() => {
    if (!createdId) return;
    const row = listRef.current?.querySelector<HTMLElement>(
      '[data-task-id="' + CSS.escape(createdId) + '"]',
    );
    row?.scrollIntoView({ block: "nearest", behavior: motionEnabled() ? "smooth" : "instant" });
    if (motionEnabled()) row?.animate(
      [{ borderColor: "var(--priority)" }, { borderColor: "var(--stroke)" }],
      { duration: 850 },
    );
    setCreatedId(null);
  }, [createdId, listRef]);

  function navigatePriority(event: ReactKeyboardEvent<HTMLButtonElement>, option: TaskPriority) {
    const actions: Record<string, number> = {
      ArrowLeft: Math.max(0, QUICK_TASK_PRIORITIES.indexOf(option) - 1),
      ArrowRight: Math.min(QUICK_TASK_PRIORITIES.length - 1, QUICK_TASK_PRIORITIES.indexOf(option) + 1),
      Home: 0,
      End: QUICK_TASK_PRIORITIES.length - 1,
    };
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    const index = actions[event.key];
    setPriority(QUICK_TASK_PRIORITIES[index]);
    event.currentTarget.parentElement?.querySelectorAll("button")[index]?.focus();
  }

  const pendingCount = tasks.filter((task) => task.status !== "done").length;

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedTitle = normalizeQuickTaskTitle(title);
    if (!normalizedTitle || submitting) {
      titleInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    refreshGenerationRef.current += 1;
    setLoading(false);
    setError("");
    try {
      if (isPreview) {
        const createdAt = new Date().toISOString();
        const task = fixtureTask(
          `preview-${Date.now()}`,
          normalizedTitle,
          priority,
          "todo",
          0,
        );
        task.createdAt = createdAt;
        task.updatedAt = createdAt;
        setTasks((current) => [task, ...current]);
        setCreatedId(task.id);
      } else {
        const bridge = getBridge();
        if (!bridge) throw new Error("Missing bridge");
        const result = await bridge.request({
          type: "create",
          title: normalizedTitle,
          priority,
        });
        const resultTasks = readTasks(result);
        const task = readTask(result);
        if (task) setCreatedId(task.id);
        if (resultTasks) {
          setTasks(resultTasks);
        } else if (task) {
          setTasks((current) => [task, ...current.filter((item) => item.id !== task.id)]);
        } else {
          await refreshTasks();
        }
      }
      // The user may have started typing the next item while the request was in flight.
      setTitle((current) => current === title ? "" : current);
      titleInputRef.current?.focus({ preventScroll: true });
    } catch {
      setError("添加失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleTask(task: Task) {
    if (updatingTaskId) return;
    const nextStatus: TaskStatus = task.status === "done" ? "todo" : "done";
    if (motionEnabled()) {
      setHold({ id: task.id, index: sortedTasks.findIndex((t) => t.id === task.id) });
    }
    setUpdatingTaskId(task.id);
    refreshGenerationRef.current += 1;
    setLoading(false);
    setError("");

    try {
      if (isPreview) {
        setTasks((current) =>
          current.map((item) =>
            item.id === task.id
              ? {
                  ...item,
                  status: nextStatus,
                  completedAt: nextStatus === "done" ? new Date().toISOString() : null,
                  updatedAt: new Date().toISOString(),
                }
              : item,
          ),
        );
      } else {
        const bridge = getBridge();
        if (!bridge) throw new Error("Missing bridge");
        const result = await bridge.request({
          type: "update-status",
          taskId: task.id,
          status: nextStatus,
        });
        const updatedTask = readTask(result);
        if (updatedTask) {
          setTasks((current) =>
            current.map((item) => (item.id === updatedTask.id ? updatedTask : item)),
          );
        } else {
          await refreshTasks();
        }
      }
    } catch {
      setHold(null);
      setError("任务状态更新失败");
    } finally {
      setUpdatingTaskId(null);
    }
  }

  return (
    <main className="quick-task-stage">
      <section ref={panelRef} className="quick-task-panel" aria-label="快捷待办">
        <header className="quick-task-header">
          <div className="quick-task-heading">
            <Mark />
            <div>
              <h1>今日待办</h1>
              <p>{formatQuickTaskDate(dateKey)}</p>
            </div>
          </div>
          <button
            type="button"
            className="quick-task-icon-button"
            aria-label="关闭快捷待办"
            title="关闭"
            onClick={() => void getBridge()?.closePanel()}
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <form className="quick-task-create" onSubmit={createTask}>
          <label className="sr-only" htmlFor="quick-task-title">
            新建待办
          </label>
          <div className="quick-task-input-row">
            <input
              ref={titleInputRef}
              id="quick-task-title"
              value={title}
              maxLength={120}
              placeholder="新建待办…"
              autoComplete="off"
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
              }}
            />
            <button
              className="quick-task-add-button"
              type="submit"
              disabled={!normalizeQuickTaskTitle(title) || submitting}
              aria-label="添加待办"
            >
              {submitting ? (
                <LoaderCircle className="is-spinning" aria-hidden="true" />
              ) : (
                <Plus aria-hidden="true" />
              )}
            </button>
          </div>
          <fieldset
            className="quick-task-priorities"
            aria-label="任务优先级"
            data-quick-priority={priority}
            style={{ "--selected": QUICK_TASK_PRIORITIES.indexOf(priority) } as CSSProperties}
          >
            <legend className="sr-only">任务优先级</legend>
            {QUICK_TASK_PRIORITIES.map((option) => (
              <button
                key={option}
                data-quick-priority={option}
                aria-label={TASK_PRIORITY_META[option].label}
                onKeyDown={(event) => navigatePriority(event, option)}
                type="button"
                aria-pressed={priority === option}
                title={TASK_PRIORITY_META[option].label}
                onClick={(event) => {
                  setPriority(option);
                  if (event.detail) titleInputRef.current?.focus({ preventScroll: true });
                }}
              >
                {option.toUpperCase()}
              </button>
            ))}
          </fieldset>
        </form>

        <div className="quick-task-list-heading" aria-live="polite" aria-atomic="true">
          {tasks.length > 0 && <>
            <span>待完成 {pendingCount}</span>
            <span className="quick-task-meter" aria-hidden="true">
              <i style={{ transform: "scaleX(" + (1 - pendingCount / tasks.length) + ")" }} />
            </span>
            <span>已完成 {tasks.length - pendingCount}</span>
          </>}
        </div>

        <div
          className="quick-task-list"
          role="list"
          ref={listRef}
          aria-busy={loading}
          onPointerMove={trackQuickRow}
          onPointerLeave={(event) => delete event.currentTarget.dataset.hovering}
          onScroll={(event) => delete event.currentTarget.dataset.hovering}
        >
          {loading && !tasks.length ? (
            <div className="quick-task-state">
              <LoaderCircle className="is-spinning" aria-hidden="true" />
              <span>正在同步</span>
            </div>
          ) : !tasks.length && !error ? (
            <div className="quick-task-state">
              <Check aria-hidden="true" />
              <strong>今日暂无待办</strong>
            </div>
          ) : (
            sortedTasks.map((task) => {
              const done = task.status === "done";
              const updating = updatingTaskId === task.id;
              return (
                <article
                  key={task.id}
                  data-task-id={task.id}
                  data-quick-priority={task.priority}
                  className={done ? "quick-task-item is-done" : "quick-task-item"}
                  role="listitem"
                >
                  <button
                    type="button"
                    className="quick-task-toggle"
                    aria-label={done ? `恢复待办：${task.title}` : `完成待办：${task.title}`}
                    disabled={updatingTaskId !== null}
                    aria-busy={updating}
                    onClick={() => void toggleTask(task)}
                  >
                    {updating ? (
                      <LoaderCircle className="is-spinning" aria-hidden="true" />
                    ) : done ? (
                      <CircleCheck className="quick-task-checked" aria-hidden="true" />
                    ) : (
                      <Circle aria-hidden="true" />
                    )}
                  </button>
                  <div className="quick-task-item-copy">
                    <span className="quick-task-priority-label">
                      {task.priority.toUpperCase()}
                    </span>
                    <strong title={task.title}>{task.title}</strong>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className="quick-task-error" aria-live="polite">
          {error && <>
            <span>{error}</span>
            {error === SYNC_FAILURE && (
              <button type="button" onClick={() => void refreshTasks()}>
                <RefreshCw aria-hidden="true" />重试
              </button>
            )}
          </>}
        </div>

        <footer className="quick-task-footer">
          <span>Esc 关闭</span>
          <button type="button" onClick={() => void getBridge()?.openMain()}>
            打开完整同频
            <ArrowUpRight aria-hidden="true" />
          </button>
        </footer>
      </section>
    </main>
  );
}
