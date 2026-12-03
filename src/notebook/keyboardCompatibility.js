/** Return the OS-produced printable key when it would collide with MathLive's
 * physical slash-to-fraction binding. Null means MathLive should handle it.
 */
export function mismatchedFractionKey(event, keybindings) {
  if (!event || event.isComposing || event.key === "Dead" || event.key === "Process") return null;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;
  const nonPrintingKeys = new Set(["", "Unidentified", "Enter", "Tab", "Escape", "Backspace", "Delete",
    "Home", "End", "PageUp", "PageDown", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
  if (nonPrintingKeys.has(event.key)) return null;
  if (event.key === "/") return null;
  const physicalBinding = keybindings.some((binding) => {
    const command = binding.command;
    return binding.key === `[${event.code}]`
      && binding.ifMode === "math"
      && Array.isArray(command)
      && command[0] === "insert"
      && String(command[1]).includes("\\frac");
  });
  return physicalBinding ? event.key : null;
}
