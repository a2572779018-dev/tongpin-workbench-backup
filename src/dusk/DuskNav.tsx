import { Mark } from "./Mark";
import { bindButtonGlow } from "./buttonGlow";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  LayoutDashboard,
  Folder,
  MessageCircle,
  CalendarDays,
  Layers,
  ChartPie,
  ChevronsUpDown,
  Settings,
  Bell,
  Check,
  ChevronRight,
  Columns2,
  ImagePlus,
  LogOut,
  RotateCcw,
  Search,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import type { AppView } from "../components/AppShell";
import type { User } from "../types";
import { getWallpaper, setWallpaper } from "./wallpaper";

type Item = { label: string; icon: LucideIcon; view: AppView };
export type HomePanel = "home" | "overview" | "calendar";
export type AssignmentLink = { taskId: string; date: string; accountId: string };
export const DuskContext = createContext<{
  panel: HomePanel;
  select: (p: HomePanel) => void;
  assignment?: AssignmentLink;
  clearAssignment: () => void;
}>({ panel: "home", select: () => {}, clearAssignment: () => {} });
type Destination = AppView | HomePanel;
type Props = {
  contacts: () => void;
  reports: () => void;

  user: User;
  role: string;
  items: Item[];
  view: AppView;
  go: (v: AppView, onAccepted?: () => void) => void;
  realtime: boolean;
  unread: number;
  notify: () => void;
  profile: () => void;
  logout: () => void;
};
const defaults = { rail: true, menu: true, glass: 68, motion: true };
function stored(key: string) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "{}");
    return {
      rail: v.rail !== false,
      menu: v.menu !== false,
      motion: v.motion !== false,
      glass: Number.isFinite(v.glass) ? Math.min(90, Math.max(0, v.glass)) : 68,
    };
  } catch {
    return defaults;
  }
}
export function Sheet({
  title,
  children,
  close,
  kind = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  kind?: string;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return createPortal(
    <dialog
      ref={modal}
      aria-label={title}
      className={"dusk-dialog " + kind}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === modal.current) close();
      }}
    >
      <article>
        <header>
          <strong>{title}</strong>
          <button type="button" aria-label="关闭" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {children}
      </article>
    </dialog>,
    document.body,
  );
}
function field(query: string, update: (s: string) => void, hint: string) {
  return (
    <label className="dusk-search">
      <Search size={19} />
      <input
        autoFocus
        placeholder={hint}
        aria-label={hint}
        value={query}
        onChange={(e) => update(e.currentTarget.value)}
      />
    </label>
  );
}
export function DuskNav({
  contacts,
  reports,
  role,
  items: source,
  user,
  view,
  go,
  realtime,
  unread,
  notify,
  profile,
  logout,
}: Props) {
  const key = "dusk.v1." + user.id;
  const [prefs, set] = useState(() => stored(key));
  const [panel, setPanel] = useState<"settings" | "find" | "graph" | null>(null);
  const [search, setSearch] = useState("");
  const [hover, highlight] = useState(-1);
  const [photo, setPhoto] = useState<Blob>();
  const [busy, wait] = useState(false);
  const [issue, warn] = useState("");
  const upload = useRef<HTMLInputElement>(null);
  const loadId = useRef(0);
  const { panel: current, select } = useContext(DuskContext);
  const navView = view === "home" ? current : view;
  const items: { label: string; view: Destination; icon: LucideIcon }[] =
    user.role === "admin"
      ? source
      : [
          { view: "overview", label: "工作概览", icon: LayoutDashboard },
          ...source.map((i) =>
            i.view === "home" ? { ...i, icon: Folder } : i.view === "ai" ? { ...i, icon: MessageCircle } : i,
          ),
          { view: "calendar", label: "工作日历", icon: CalendarDays },
        ];
  const active = items.findIndex((item) => item.view === navView);
  const first = useRef(true);
  useEffect(bindButtonGlow, [navView]);
  useEffect(() => {
    const seq = ++loadId.current;
    getWallpaper(user.id)
      .then((blob) => {
        if (seq === loadId.current) setPhoto(blob);
      })
      .catch(() => warn("无法读取本机背景"));
    return () => {
      loadId.current++;
    };
  }, [user.id]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const url = photo ? URL.createObjectURL(photo) : null;
    if (url) {
      root.style.setProperty("--dusk-photo", 'url("' + url + '")');
      root.dataset.photo = "yes";
    }
    return () => {
      if (url) {
        URL.revokeObjectURL(url);
        root.style.removeProperty("--dusk-photo");
        delete root.dataset.photo;
      }
    };
  }, [photo]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--dusk-opacity", String(1 - prefs.glass / 100));
    root.dataset.motion = prefs.motion ? "on" : "off";
    if (!first.current)
      try {
        localStorage.setItem(key, JSON.stringify(prefs));
      } catch {
        warn("本机设置未保存");
      }
    first.current = false;
    return () => {
      delete root.dataset.motion;
      root.style.removeProperty("--dusk-opacity");
    };
  }, [key, prefs]);
  function find() {
    setSearch("");
    setPanel("find");
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !e.defaultPrevented &&
        !document.querySelector(
          "dialog[open],[aria-modal=true],.modal-layer,.task-history-drawer,.drawer-backdrop",
        )
      ) {
        e.preventDefault();
        find();
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  async function choose(file: File | null) {
    if (busy) return;
    const seq = ++loadId.current;
    warn("");
    wait(true);
    try {
      const img = await setWallpaper(user.id, file);
      if (seq === loadId.current) setPhoto(img);
    } catch (err) {
      warn(err instanceof Error && err.name === "Error" ? err.message : "无法保存背景，请检查本机可用空间");
    } finally {
      wait(false);
    }
  }
  const graphAcknowledged = useRef(false);
  function navigate(target: Destination) {
    if (target === "calendar" || target === "overview" || target === "home") {
      setPanel(null);
      go("home", () => select(target));
      return;
    }
    if (target === "relations" && view !== target && !graphAcknowledged.current) {
      setPanel("graph");
      return;
    }
    setPanel(null);
    go(target);
  }
  const results = items.filter((i) => i.label.toLowerCase().includes(search.trim().toLowerCase()));
  const focus = !prefs.rail && !prefs.menu;
  return (
    <>
      <div className="dusk-drag" />
      {createPortal(
        <div className="dusk-toggles" role="group" aria-label="侧栏显示">
          {(
            [
              ["rail", "图标栏", Columns2],
              ["menu", "工作区菜单", Layers],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={prefs[id]}
              title={(prefs[id] ? "收起" : "展开") + label}
              aria-label={label}
              onClick={() => set((p) => ({ ...p, [id]: !p[id] }))}
            >
              <Icon />
            </button>
          ))}
        </div>,
        document.body,
      )}
      <aside className="dusk-nav" data-rail={prefs.rail} data-menu={prefs.menu}>
        <div className="dusk-strip" inert={!prefs.rail}>
          <nav aria-label="常用工具">
            <div className="dusk-mark">
              <Mark />
            </div>
            {user.role !== "admin" && (
              <button title="通讯录" aria-label="通讯录" onClick={contacts}>
                <MessageCircle />
              </button>
            )}
            {user.role === "boss" && (
              <button title="工作汇报" aria-label="工作汇报" onClick={reports}>
                <ChartPie />
              </button>
            )}
            {user.role !== "admin" && view !== "relations" && view !== "ai" && (
              <button
                className="dusk-bell"
                title="通知"
                aria-label={unread ? "通知，" + unread + " 条未读" : "通知"}
                onClick={notify}
              >
                <Bell />
                {unread > 0 && <em>{unread > 9 ? "9+" : unread}</em>}
              </button>
            )}
            <button className="dusk-gear" title="设置" aria-label="设置" onClick={() => setPanel("settings")}>
              <Settings />
            </button>
          </nav>
        </div>
        <div className="dusk-menu" inert={!prefs.menu}>
          <div className="dusk-menu-inner">
            <div className="dusk-searchbar">
              <button title="搜索功能 ⌘K" aria-label="搜索功能" onClick={find}>
                <Search />
                搜索<kbd>⌘K</kbd>
              </button>
            </div>
            <button
              className="dusk-brand"
              title={user.name + " · " + role}
              aria-label={user.role === "admin" ? "账号设置" : "查看我的资料"}
              onClick={user.role === "admin" ? () => setPanel("settings") : profile}
            >
              同频
              <ChevronsUpDown />
            </button>
            <div className="dusk-scrollside">
              <div className="dusk-subtitle">工作区</div>
              <nav
                className="dusk-pages"
                aria-label="工作区"
                style={{ "--active": active, "--hover": hover } as CSSProperties}
                onMouseLeave={() => highlight(-1)}
              >
                <i className="dusk-glow" style={{ opacity: hover < 0 || hover === active ? 0 : 1 }} />
                <i className="dusk-selected" />
                {items.map(({ view: target, label, icon: Icon }, i) => (
                  <button
                    key={target}
                    data-view={target}
                    aria-current={target === navView ? "page" : undefined}
                    onMouseEnter={() => highlight(i)}
                    onClick={() => navigate(target)}
                  >
                    <Icon />
                    {label}
                    {target === "home" && <ChevronRight />}
                  </button>
                ))}
              </nav>
            </div>
            <div id="dusk-tasks" />
            {!realtime && user.role !== "admin" && (
              <div className="dusk-offline" role="status">
                <WifiOff />
                通知重连中
              </div>
            )}
          </div>
        </div>
      </aside>
      {panel === "graph" && (
        <Sheet title="客户脉络图" close={() => setPanel(null)}>
          <p>
            预览版使用独立的本机资料。正式版的客户图不会自动复制过来，在这里保存可能覆盖老板端的同步视图。
          </p>
          <div className="dusk-options">
            <button onClick={() => setPanel(null)}>取消</button>
            <button
              className="dusk-positive"
              onClick={() => {
                graphAcknowledged.current = true;
                navigate("relations");
              }}
            >
              继续打开
            </button>
          </div>
        </Sheet>
      )}
      {panel === "find" && (
        <Sheet title="前往" close={() => setPanel(null)}>
          <div
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                results.length &&
                e.target instanceof HTMLInputElement
              )
                navigate(results[0].view);
            }}
          >
            {field(search, setSearch, "搜索功能")}
            <div className="dusk-results">
              {results.map(({ label, view: dest, icon: Icon }) => (
                <button key={dest} onClick={() => navigate(dest)}>
                  <Icon />
                  {label}
                  {dest === navView && <Check />}
                </button>
              ))}
              {!results.length && <p>未找到匹配的功能</p>}
            </div>
          </div>
        </Sheet>
      )}
      {panel === "settings" && (
        <Sheet title="设置" kind="dusk-settings" close={() => setPanel(null)}>
          <div className="dusk-info">
            <div>
              <b>{user.name}</b>
              <small>{role}</small>
            </div>
            <button
              onClick={() => {
                setPanel(null);
                logout();
              }}
            >
              <LogOut size={15} />
              退出登录
            </button>
          </div>
          <div className="dusk-sample">
            <button disabled={busy} onClick={() => upload.current?.click()}>
              <ImagePlus size={16} />
              {busy ? "处理中" : "选择背景"}
            </button>
            {photo && (
              <button
                disabled={busy}
                title="恢复默认背景"
                aria-label="恢复默认背景"
                onClick={() => void choose(null)}
              >
                <RotateCcw size={16} />
              </button>
            )}
            <input
              ref={upload}
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void choose(file);
              }}
            />
          </div>
          {issue && <p role="alert">{issue}</p>}
          <label className="dusk-range">
            <span>
              玻璃透明度<output>{prefs.glass}%</output>
            </span>
            <input
              type="range"
              min={0}
              max={90}
              value={prefs.glass}
              onChange={(e) => set({ ...prefs, glass: e.currentTarget.valueAsNumber })}
            />
          </label>
          <button
            className="dusk-switch"
            role="switch"
            aria-checked={focus}
            onClick={() => set({ ...prefs, rail: focus, menu: focus })}
          >
            专注模式
            <i />
          </button>
          <button
            className="dusk-switch"
            role="switch"
            aria-checked={prefs.motion}
            onClick={() => set({ ...prefs, motion: !prefs.motion })}
          >
            界面动效
            <i />
          </button>
        </Sheet>
      )}
    </>
  );
}
