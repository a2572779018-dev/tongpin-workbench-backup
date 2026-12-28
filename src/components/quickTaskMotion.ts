import { useLayoutEffect, useRef, type PointerEvent } from "react";
import { motionEnabled } from "../dusk/taskMotion";
import type { Task } from "../types";

// The same BrowserWindow is hidden and reused between visits.
export function revealQuickPanel(panel: HTMLElement | null) {
  if (!panel || !motionEnabled()) return;
  panel.animate(
    [
      { opacity: 0, transform: "translateY(-5px) scale(.974)" },
      { opacity: 1, transform: "none" },
    ],
    { duration: 230, easing: "cubic-bezier(.16,1,.3,1)" },
  );
}

// Keep the highlight inside the scrollport, even over a partially visible row.
export function trackQuickRow(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType === "touch" || event.buttons) return;
  const list = event.currentTarget;
  const row = (event.target as Element).closest<HTMLElement>(".quick-task-item");
  if (!row) return;
  const rect = row.getBoundingClientRect();
  list.style.setProperty("--row-top", row.offsetTop + "px");
  list.style.setProperty("--row-height", row.offsetHeight + "px");
  list.style.setProperty("--pointer-x", event.clientX - rect.left + "px");
  list.style.setProperty("--pointer-y", event.clientY - rect.top + "px");
  list.dataset.hovering = "true";
}

export function useQuickRows(tasks: Task[]) {
  const list = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const parent = list.current;
    if (!parent) return;
    delete parent.dataset.hovering;
    const enabled = motionEnabled();
    const next = new Map<string, number>();
    for (const row of parent.querySelectorAll<HTMLElement>("[data-task-id]")) {
      const id = row.dataset.taskId!;
      const from = positions.current.get(id);
      const y = row.offsetTop;
      next.set(id, y);
      if (!enabled || !positions.current.size || from === y) continue;
      const shift = from === undefined ? 0 : from - y;
      const nearby = shift && Math.abs(shift) <= row.offsetHeight * 1.5;
      // Never fly a completed item across the whole list.
      row.animate(
        [
          { opacity: nearby ? 1 : 0, transform: nearby ? "translateY(" + shift + "px)" : "scale(.975)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 270, easing: "cubic-bezier(.2,.85,.22,1)" },
      );
    }
    positions.current = next;
  }, [tasks]);
  return list;
}
