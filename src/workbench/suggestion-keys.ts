type Selection = { key: string | object; index: number };

export function suggestionIndex(current: Selection | undefined, key: Selection["key"] | undefined, size: number) {
  if (!current || !key || current.key !== key || !Number.isInteger(current.index) ||
      current.index < 0 || current.index >= size) return -1;
  return current.index;
}

export function suggestionKeyAction(key: string, size: number, selected: number, composing: boolean, shift: boolean) {
  if (composing || size < 1) return;
  if (key === "Escape") return { kind: "close" } as const;
  if (key === "Enter" && !shift && selected >= 0 && selected < size) return { kind: "choose", index: selected } as const;
  if (key === "ArrowDown") return { kind: "move", index: selected < 0 ? 0 : (selected + 1) % size } as const;
  if (key === "ArrowUp") return { kind: "move", index: selected <= 0 ? size - 1 : selected - 1 } as const;
}
