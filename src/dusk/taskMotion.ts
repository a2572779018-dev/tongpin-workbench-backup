import { useLayoutEffect, useRef, type DragEvent } from "react";
import type { Task, TaskStatus } from "../types";

export function motionEnabled() {
  return (
    document.documentElement.dataset.motion !== "off" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// Let the OS keep ownership of dragging, autoscroll, Escape and the pointer hotspot.
export function liftCard(event: DragEvent<HTMLElement>) {
  const card = event.currentTarget;
  const box = card.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.classList.add("task-lift");
  ghost.removeAttribute("data-task-id");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.width = box.width + "px";
  ghost.style.top = card.offsetTop + "px";
  card.parentElement!.append(ghost);
  event.dataTransfer.setDragImage(ghost, event.clientX - box.left, event.clientY - box.top);
  requestAnimationFrame(() => ghost.remove());
}

// Measure the final grid slots, not a card's in-flight transform or the scrolled viewport.
export function useLaneMotion(date: string, tasks: Task[], target: TaskStatus | null, source: string, slot: number) {
  const board = useRef<HTMLDivElement>(null);
  const last = useRef(new Map<string, number>());
  const previous = useRef({ date, source });
  useLayoutEffect(() => {
    const animate = previous.current.date === date && (source || previous.current.source) && motionEnabled();
    const next = new Map<string, number>();
    board.current?.querySelectorAll<HTMLElement>(".lane-task[data-task-id]").forEach((el) => {
      const id = el.dataset.taskId!;
      if (target && id === source) return;
      const y = el.offsetTop;
      const old = last.current.get(id);
      next.set(id, y);
      if (!animate || old === undefined || old === y || Math.abs(old - y) > el.offsetHeight * 1.5) return;
      const active = el.getAnimations().find((a) => a.id === "lane-slide");
      const offset = active ? new DOMMatrix(getComputedStyle(el).transform).m42 : 0;
      active?.cancel();
      el.animate([{ transform: "translateY(" + (old - y + offset) + "px)" }, { transform: "none" }], {
        id: "lane-slide",
        duration: 300,
        easing: "cubic-bezier(.2,.85,.22,1)",
      });
    });
    last.current = next;
    previous.current = { date, source };
  }, [date, tasks, target, source, slot]);
  return board;
}
