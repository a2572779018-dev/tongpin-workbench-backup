import type { CliBridge } from "../features/tongpin-ai/cliTurn";

// The conversation receives only the two command operations, never the
// desktop session bridge, provider credentials or a generic IPC primitive.
export function getAiCliBridge(): CliBridge | undefined {
  return typeof window === "undefined" ? undefined : window.tongpin?.aiCli;
}
