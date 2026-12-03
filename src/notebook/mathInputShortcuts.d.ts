import type { MathfieldElement } from "mathlive";

export type PendingMathShortcut = {
  position: number;
  restoreSuffix: string;
  restoreWord: string;
} | null;

export function applyMathInputShortcut(
  field: MathfieldElement,
  pending?: PendingMathShortcut,
): PendingMathShortcut;
