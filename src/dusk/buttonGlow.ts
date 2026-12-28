// A single pointer-transparent surface follows nearby controls. The workspace
// menu already owns its own selection and hover layers.
export function bindButtonGlow() {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const glow = document.createElement("i");
  glow.className = "dusk-button-glow";
  glow.setAttribute("aria-hidden", "true");
  const events = new AbortController();
  const { signal } = events;
  let current: HTMLElement | null = null;
  let timer = 0;

  function hide() {
    window.clearTimeout(timer);
    current = null;
    glow.remove();
  }
  function leave() {
    window.clearTimeout(timer);
    if (current)
      timer = window.setTimeout(() => {
        glow.style.opacity = "0";
        timer = window.setTimeout(hide, 130);
      }, 65);
  }
  function enter(event: PointerEvent) {
    if (
      event.pointerType === "touch" ||
      event.buttons ||
      reduced.matches ||
      document.documentElement.dataset.motion === "off"
    )
      return;
    const control = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.matches('button, [role="button"], .lane-task'),
      );
    if (
      !control ||
      control.matches(':disabled, [aria-disabled="true"], [class*="backdrop"]') ||
      control.closest(".dusk-pages, [inert]")
    )
      return;
    const target = control.matches(".lane-task__copy")
      ? (control.closest<HTMLElement>(".lane-task") ?? control)
      : control;
    window.clearTimeout(timer);
    glow.style.opacity = "1";
    if (current === target) return;

    glow.classList.toggle("on-task", target.matches(".lane-task"));
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.height > innerHeight / 2) return hide();
    const dialog = target.closest("dialog[open]");
    const parent = dialog ?? document.body;
    const box = dialog?.getBoundingClientRect();
    const from = glow.parentNode === parent && current?.isConnected ? glow.getBoundingClientRect() : null;
    // The three lanes have independent list parents but share one hover surface.
    // Compare the last target, not the in-flight glow, when crossing two gaps quickly.
    const board = target.matches(".lane-task") && target.closest(".status-lanes");
    const sameBoard = board && current?.matches(".lane-task") && current.closest(".status-lanes") === board;
    const previous = current?.getBoundingClientRect();
    const adjacent =
      from && previous &&
      (sameBoard || current?.parentElement === target.parentElement) &&
      Math.abs(previous.x - rect.x) <= Math.max(previous.width, rect.width) + 48 &&
      Math.abs(previous.y - rect.y) <= Math.max(previous.height, rect.height) + 48;
    current = target;
    if (glow.parentNode !== parent) parent.append(glow);
    for (const animation of glow.getAnimations()) animation.cancel();
    Object.assign(glow.style, {
      position: dialog ? "absolute" : "fixed",
      left: rect.left - (box?.left ?? 0) - (dialog?.clientLeft ?? 0) + (dialog?.scrollLeft ?? 0) + "px",
      top: rect.top - (box?.top ?? 0) - (dialog?.clientTop ?? 0) + (dialog?.scrollTop ?? 0) + "px",
      width: rect.width + "px",
      height: rect.height + "px",
      borderRadius: getComputedStyle(target).borderRadius || "10px",
    });
    const start =
      adjacent && from
        ? {
            transform: `translate(${from.x - rect.x}px,${from.y - rect.y}px) scale(${from.width / rect.width},${from.height / rect.height})`,
          }
        : { opacity: 0, transform: "scale(.97)" };
    glow.animate([start, { opacity: 1, transform: "none" }], {
      duration: adjacent ? 290 : 180,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    });
  }

  function track(event: PointerEvent) {
    if (event.buttons || event.pointerType === "touch" || !(event.target instanceof Element)) return;
    // Scrolling can dismiss the surface without sending a new pointerover.
    if (!current && event.target.closest(".lane-task")) enter(event);
    if (!current?.matches(".lane-task") || !current.contains(event.target)) return;
    const rect = current.getBoundingClientRect();
    glow.style.setProperty("--pointer-x", event.clientX - rect.left + "px");
    glow.style.setProperty("--pointer-y", event.clientY - rect.top + "px");
  }

  document.addEventListener("pointermove", track, { signal, capture: true });
  document.addEventListener("pointerover", enter, { signal, capture: true });
  document.addEventListener("pointerout", leave, { signal, capture: true });
  for (const name of ["pointerdown", "pointercancel", "keydown", "dragstart", "scroll", "click"]) {
    document.addEventListener(name, hide, { signal, capture: true });
  }
  window.addEventListener("blur", hide, { signal });
  window.addEventListener("resize", hide, { signal });
  reduced.addEventListener("change", hide, { signal });
  return () => {
    events.abort();
    hide();
  };
}
