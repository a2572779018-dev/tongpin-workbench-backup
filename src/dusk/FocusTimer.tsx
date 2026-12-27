import { getShiftClock } from "../lib/workday";
import { useOfficeClock } from "./OfficeClock";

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
    <svg aria-hidden="true" className="shift-digits" viewBox="0 0 119 21" width="114" height="18">
      {time.split("").map((c, i) => (
        <g key={i} transform={"translate(" + [0, 18, 36, 43, 61, 79, 86, 104][i] + " 0)"}>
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

export function FocusTimer() {
  const { time, status, fraction, label } = useOfficeClock(getShiftClock);
  const running = status !== "off-work";
  return (
    <div className="focus-widget" data-running={running} role="timer"
      aria-label={running ? label + " " + time : label}
      title="北京时间 · 10:00–12:30 / 13:30–19:00">
      <Glass key={label} fraction={fraction} running={running} />
      <span>{label}{running && <DotClock time={time} />}</span>
    </div>
  );
}
