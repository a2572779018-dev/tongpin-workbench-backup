export type Review = { incomplete?: boolean; done: string[]; doing: string[]; todo: string[] };

export function reportDraft(data: Review, header: string) {
  const groups = (
    [
      ["已完成", data.done],
      ["进行中", data.doing],
      ["待处理", data.todo],
    ] as const
  ).filter(([, items]) => items.length);
  function render(limit: number) {
    return groups
      .map(([name, items]) => {
        const titles = items.slice(0, limit).map((title) => "· " + title);
        if (items.length > limit) titles.push("另 " + (items.length - limit) + " 项");
        return name + "（" + items.length + "）\n" + titles.join("\n");
      })
      .join("\n\n");
  }
  const full = render(Infinity);
  if (full.length + header.length <= 500) return { full, summary: full };
  // Never cut a title in half. Count every omitted task in its own section.
  let summary = render(0);
  for (let limit = 1; limit <= 170; limit++) {
    const next = render(limit);
    if (next.length + header.length > 500) break;
    summary = next;
  }
  return { full, summary };
}
