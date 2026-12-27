import { useState, useEffect } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

const duration = 25 * 60;
type Clock = { until: number; remaining: number };
const idle = { until: 0, remaining: duration };
function readClock(key: string): Clock {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      saved &&
      Number.isFinite(saved.until) &&
      saved.until >= 0 &&
      Number.isInteger(saved.remaining) &&
      saved.remaining >= 0 &&
      saved.remaining <= duration
    )
      return saved;
  } catch {
    /* Local timer still works if storage is disabled. */
  }
  return idle;
}

const digits = [
  ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  ["0", "0", "1", "0", "1", "0", "0"],
];
function DotClock({ time }: { time: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 81 21" width="81" height="21">
      {time.split("").map((c, i) => (
        <g key={i} transform={"translate(" + [0, 19, 39, 47, 66][i] + " 0)"}>
          {digits[c === ":" ? 10 : Number(c)].map((row, y) =>
            row
              .split("")
              .map((bit, x) => (
                <circle
                  key={x}
                  cx={1.5 + 3 * x}
                  cy={1.5 + 3 * y}
                  r="1.15"
                  fill="currentColor"
                  opacity={bit === "1" ? 1 : 0.085}
                />
              )),
          )}
        </g>
      ))}
    </svg>
  );
}

const sand = [7, 7, 7, 5, 3, 1].flatMap((width, y) =>
  Array.from({ length: width }, (_, i) => ({ x: 13 + (i - (width - 1) / 2) * 2.35, y: 6 + 2.1 * y })),
);
function Glass({ fraction, running }: { fraction: number; running: boolean }) {
  const top = Math.round(sand.length * fraction);
  return (
    <svg width="24" height="36" viewBox="0 0 26 38" className="focus-glass" aria-hidden="true">
      <path d="M4 3Q1 11 12 19Q1 27 4 35H22Q25 27 14 19Q25 11 22 3Z" fill="#ffffff06" stroke="#ffffff66" />
      <path d="M1.5 3V35 M24.5 3V35" stroke="#99999f" />
      <path d="M1.5 2H24.5 M1.5 36H24.5" stroke="#b8b8c0" strokeWidth="3" strokeLinecap="round" />
      {sand.map(({ x, y }, i) => (
        <circle key={i} cx={x} cy={i < sand.length - top ? 38 - y : y} r=".92" fill="#ffbf92" />
      ))}
      {running && <circle className="focus-grain" cx="13" cy="18" r=".94" fill="#ffbd83" />}
    </svg>
  );
}

export function FocusTimer({ account }: { account: string }) {
  const key = "dusk.focus.v1." + account;
  const [clock, setClock] = useState(() => readClock(key));
  const [now, setNow] = useState(() => Date.now());
  const remaining = clock.until
    ? Math.min(duration, Math.max(0, Math.ceil((clock.until - now) / 1000)))
    : clock.remaining;
  const running = clock.until > 0 && remaining > 0;
  const time =
    String(Math.floor(remaining / 60)).padStart(2, "0") + ":" + String(remaining % 60).padStart(2, "0");
  const action = running ? "暂停" : remaining === 0 ? "重新开始" : remaining === duration ? "开始" : "继续";
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running]);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key) {
        setClock(readClock(key));
        setNow(Date.now());
      }
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  function save(value: Clock) {
    setClock(value);
    setNow(Date.now());
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* In-memory fallback. */
    }
  }
  return (
    <div className="focus-widget" data-running={running} data-finished={!remaining}>
      <button
        className="focus-start"
        aria-label={action + "专注计时 " + time}
        title={action + "专注计时 · " + time}
        onClick={() =>
          save(
            running
              ? { until: 0, remaining }
              : { until: Date.now() + (remaining || duration) * 1000, remaining: remaining || duration },
          )
        }
      >
        <Glass running={running} fraction={remaining / duration} />
        <DotClock time={time} />
        {running ? <Pause size={13} /> : <Play size={13} />}
      </button>
      {(running || remaining !== duration) && (
        <button
          className="focus-reset"
          title="重置专注计时"
          aria-label="重置专注计时"
          onClick={() => save(idle)}
        >
          <RotateCcw size={13} />
        </button>
      )}
      <span role="status">{!remaining ? "专注结束" : ""}</span>
    </div>
  );
}
