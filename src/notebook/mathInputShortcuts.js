const SHORTCUTS = {
  dot: { latex: "\\cdot", symbol: "·", restoreSuffix: "Product", restoreWord: "dot" },
  prod: { latex: "\\prod", symbol: "∏", restoreSuffix: "uct", restoreWord: "prod" },
};

/** Convert short math words at the caret without rebuilding the MathLive field. */
export function applyMathInputShortcut(field, pending = null) {
  const position = field.position;
  const suffix = field.getValue(position, field.lastOffset, "latex");

  if (pending && position >= pending.position) {
    const typedAfter = field.getValue(pending.position, position, "latex");
    if (typedAfter === pending.restoreSuffix && !/[A-Za-z0-9_]/.test(suffix[0] ?? "")) {
      const caret = position + pending.restoreWord.length - 1;
      field.selection = { ranges: [[pending.position - 1, pending.position]], direction: "forward" };
      field.insert(pending.restoreWord, { format: "latex", selectionMode: "after" });
      field.position = caret;
      return null;
    }
    if (typedAfter.length > 0 && pending.restoreSuffix.startsWith(typedAfter)) return pending;
  }

  const prefix = field.getValue(0, position, "latex");
  const match = /([A-Za-z]+)$/.exec(prefix);
  if (!match) return pending;
  const word = match[1];
  const shortcut = SHORTCUTS[word];
  const beforeWord = prefix.slice(0, -word.length);
  if (!shortcut || /[A-Za-z0-9_]$/.test(beforeWord) || /[A-Za-z0-9_]/.test(suffix[0] ?? "")) return pending;

  const start = position - word.length;
  field.selection = { ranges: [[start, position]], direction: "forward" };
  field.insert(shortcut.latex, { format: "latex", selectionMode: "after" });
  return { position: field.position, restoreSuffix: shortcut.restoreSuffix, restoreWord: shortcut.restoreWord };
}
