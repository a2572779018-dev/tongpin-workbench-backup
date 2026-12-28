// macOS can focus the window just before delivering the same Dock reopen.
// Treat that event as a foreground request, not a second click.
const FOCUS_SETTLE_MS = 150;

function shouldMinimizeOnReopen(win, hasVisibleWindows, active, focusedForMs) {
  return Boolean(
    hasVisibleWindows &&
      active &&
      focusedForMs >= FOCUS_SETTLE_MS &&
      win.isVisible() &&
      win.isFocused() &&
      !win.isMinimized() &&
      !win.isFullScreen() &&
      win.isMinimizable() &&
      win.isEnabled(),
  );
}

module.exports = { shouldMinimizeOnReopen };
