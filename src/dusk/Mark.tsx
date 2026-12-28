import { useId } from "react";

export function Mark({accent}: {accent?: number[] | null}) {
  const id = useId();
  return (
    <svg viewBox="0 0 40 40" className="mark" aria-hidden="true">
      {accent && (
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0.45" y2="1">
            <stop stopColor={`rgb(${accent.map(c => Math.round(c * .33)).join(",")})`} />
            <stop offset=".62" stopColor={`rgb(${accent.join(",")})`} />
            <stop offset="1" stopColor={`rgb(${accent.map(c => Math.round(c * .52)).join(",")})`} />
          </linearGradient>
        </defs>
      )}
      <rect width="40" height="40" rx="11" fill={accent ? `url(#${id})` : "#f7f6f2"} />
      <path
        d="M13 11h6L16 29h-6ZM22 11h6l-3 18h-6Z"
        stroke="#161619"
        strokeWidth="2.4"
        fill={accent ? "#fffdf8" : "none"}
        strokeLinejoin="round"
      />
    </svg>
  );
}
