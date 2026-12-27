import { useState, useRef, type PointerEvent } from "react";
import { Undo2 } from "lucide-react";
import { chartCount, type LoraHourlyPoint } from "../lib/loraDashboardData";

const hour = (n: number) => String(n).padStart(2, "0");
const rows = 16;
const overview: [number, number] = [0, 23];

type Props = {
  title: string;
  points: LoraHourlyPoint[];
  total: string | null;
  date?: string;
  asOf?: string | null;
  coverage?: string | null;
};

function reportedThrough(day?: string, stamp?: string | null) {
  if (!stamp || !day || !Number.isFinite(Date.parse(stamp))) return null;
  // Dashboard reporting uses Shanghai civil hours, independent of device time zone.
  const local = new Date(Date.parse(stamp) + 8 * 3600000).toISOString();
  const date = local.slice(0, 10);
  return date === day ? Number(local.slice(11, 13)) : date > day ? 23 : -1;
}

function sum(points: LoraHourlyPoint[]) {
  if (!points.length || points.some((p) => p.count === null)) return null;
  const exact = points.reduce((s, p) => s + BigInt(p.count!.replace(/\+$/, "")), 0n);
  return String(exact) + (points.some((p) => p.count!.endsWith("+")) ? "+" : "");
}

export function HourlyDots({ title, points, total, date, asOf, coverage }: Props) {
  const [view, zoom] = useState(overview);
  const [start, end] = view;
  const length = end - start + 1;
  const full = length === 24;
  const [cursor, hover] = useState<number | null>(null);
  const [anchor, select] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const cutoff = reportedThrough(date, asOf);
  const completeThrough = reportedThrough(date, coverage);
  const counts = new Map(points.map((p) => [p.hour.slice(0, 2), p.count]));
  const all = Array.from({ length: 24 }, (_, i) => {
    const count = counts.get(hour(i));
    const future = cutoff !== null && i > cutoff;
    // The API marks partial coverage on the daily total, even for plain hourly integers.
    const measured = !future && count && /^\d+\+?$/.test(count) ? count : null;
    const delayed = completeThrough !== null && i > completeThrough;
    const missing = delayed && measured?.replace(/\+$/, "") === "0";
    const partial = measured && (delayed || total?.endsWith("+")) && !measured.endsWith("+");
    return { hour: hour(i), future, count: missing ? null : partial ? measured + "+" : measured };
  });
  const included = all.slice(start, end + 1);
  const measured = included.filter((p) => p.count !== null);
  const peak = measured.reduce<(typeof measured)[number] | undefined>(
    (best, p) => (!best || chartCount(p.count) > chartCount(best.count) ? p : best),
    undefined,
  );
  const max = Math.max(1, chartCount(peak?.count ?? null));
  const value = full ? total : sum(included);
  const formatted = value === null ? "—" : value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const period = hour(start) + ":00 – " + hour(end + 1) + ":00";
  const tip = (i: number) => hour(i) + ":00 · " + (all[i].future ? "未到" : (all[i].count ?? "缺测"));
  const active = cursor !== null && cursor >= start && cursor <= end;
  function pos(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Math.max(
      start,
      Math.min(end, start + Math.floor(((event.clientX - bounds.left) / bounds.width) * length)),
    );
  }
  function open(a: number, b: number) {
    select(null);
    hover(null);
    if (!full) return;
    const left = Math.min(a, b);
    const right = Math.max(a, b);
    const group = Math.floor(left / 6) * 6;
    zoom(left === right ? [group, group + 5] : [left, right]);
  }
  function reset() {
    select(null);
    hover(null);
    zoom(overview);
    plot.current?.focus({ preventScroll: true });
  }
  const described = peak ? title + "，峰值 " + peak.hour + " 时 " + peak.count : title + "，数据采集中";
  const status = active
    ? tip(cursor)
    : period +
      (value !== null
        ? ""
        : included.every((p) => p.future)
          ? " · 未到"
          : full
            ? " · 采集中"
            : " · 数据不全");
  return (
    <div
      className="hourly-dots"
      data-zoom={!full}
      onKeyDown={(e) => {
        if (e.key === "Escape" && (anchor !== null || !full)) reset();
      }}
    >
      <div className="dots-summary">
        <strong key={period} aria-label={value ?? "暂无汇总"}>
          {formatted.split("").map((char, i) => (
            <span key={i} aria-hidden="true" style={{ animationDelay: Math.min(6, i) * 32 + "ms" }}>
              {char}
            </span>
          ))}
        </strong>
        {!full && (
          <button onClick={reset} aria-label="返回全天">
            <Undo2 size={13} />
            全天
          </button>
        )}
      </div>
      <div className="dots-readout" data-active={active}>
        {anchor !== null && active
          ? hour(Math.min(anchor, cursor)) + ":00 – " + hour(Math.max(anchor, cursor) + 1) + ":00"
          : status}
      </div>
      <div
        className="dots-plot"
        role="group"
        ref={plot}
        tabIndex={-1}
        aria-label={described}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || !full) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const i = pos(e);
          select(i);
          hover(i);
        }}
        onPointerMove={(e) => hover(pos(e))}
        onPointerLeave={() => {
          if (anchor === null) hover(null);
        }}
        onPointerUp={(e) => {
          if (anchor !== null && e.isPrimary) open(anchor, pos(e));
        }}
        onLostPointerCapture={() => select(null)}
        onPointerCancel={() => {
          select(null);
          hover(null);
        }}
      >
        {all.map((p, i) => {
          const visible = i >= start && i <= end;
          const highlight =
            active &&
            (i === cursor ||
              (anchor !== null && i >= Math.min(cursor, anchor) && i <= Math.max(cursor, anchor)));
          const count = chartCount(p.count);
          const filled = count === 0 ? 0 : Math.max(1, Math.round((count / max) * rows));
          return (
            <button
              type="button"
              key={p.hour}
              className="dots-hour"
              tabIndex={visible ? 0 : -1}
              aria-hidden={!visible}
              aria-label={tip(i) + (full ? "，放大所在时段" : "")}
              data-hour={i}
              data-lit={highlight}
              data-kind={p.future ? "future" : p.count === null ? "missing" : count ? "measured" : "zero"}
              style={{ left: ((i - start) * 100) / length + "%", width: 100 / length + "%" }}
              onFocus={() => hover(i)}
              onBlur={() => hover(null)}
              onClick={(e) => {
                if (!full) hover(i);
                else if (!e.detail) open(i, i);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  const index = Math.min(end, Math.max(start, i + (e.key === "ArrowRight" ? 1 : -1)));
                  plot.current
                    ?.querySelector<HTMLButtonElement>('[data-hour="' + index + '"]')
                    ?.focus({ preventScroll: true });
                }
              }}
            >
              {Array.from({ length: rows }, (_, r) => (
                <i
                  key={r}
                  style={{
                    bottom: (r * 100) / rows + "%",
                    opacity: r < filled ? 1 : 0,
                    transitionDelay: r * 8 + "ms",
                  }}
                />
              ))}
              {count === 0 && <em />}
            </button>
          );
        })}
      </div>
      <div className="dots-axis">
        {included
          .filter(
            (_, i) =>
              !i ||
              i === length - 1 ||
              (i % Math.ceil(length / 4) === 0 && length - 1 - i >= Math.ceil(length / 7)),
          )
          .map((p) => (
            <span key={p.hour} style={{ left: ((Number(p.hour) - start + 0.5) * 100) / length + "%" }}>
              {p.hour}
            </span>
          ))}
      </div>
    </div>
  );
}
