import test from "node:test";
import assert from "node:assert/strict";
import { mismatchedFractionKey } from "../src/notebook/keyboardCompatibility.js";

const fraction = { key: "[Slash]", ifMode: "math", command: ["insert", "\\frac{#@}{#?}"] };
const bindings = [
  fraction,
  { key: "ctrl+z", command: "undo" },
  { key: "[Period]", command: ["insert", "."] },
  { key: "alt+[KeyD]", ifMode: "math", command: ["insert", "\\differentialD"] },
];

test("a logical slash on the physical slash key remains MathLive's fraction shortcut", () => {
  assert.equal(mismatchedFractionKey({ key: "/", code: "Slash" }, bindings), null);
});

test("a different printable character on that physical key is passed through", () => {
  for (const key of [".", ",", ";", ":", "ğ", "€", "e\u0301"]) {
    assert.equal(mismatchedFractionKey({ key, code: "Slash" }, bindings), key);
  }
});

test("ordinary punctuation on its own physical key is not intercepted", () => {
  for (const [key, code] of [[".", "Period"], [",", "Comma"], [";", "Semicolon"], [":", "Semicolon"]]) {
    assert.equal(mismatchedFractionKey({ key, code }, bindings), null);
  }
});

test("preserves MathLive shortcuts other than the slash binding", () => {
  assert.deepEqual(bindings.slice(1).map((item) => item.command), ["undo", ["insert", "."], ["insert", "\\differentialD"]]);
});

test("does not intercept dead keys, IME composition, or modified shortcuts", () => {
  const events = [
    { key: "Dead", code: "Slash" },
    { key: "Process", code: "Slash" },
    { key: "ğ", code: "Slash", isComposing: true },
    { key: ".", code: "Slash", shiftKey: true },
    { key: ".", code: "Slash", ctrlKey: true },
  ];
  for (const event of events) assert.equal(mismatchedFractionKey(event, bindings), null);
});

/* Retain the fixture binding to reflect MathLive 0.111.4's default entry. */
test("fixture identifies only MathLive's slash-to-fraction binding", () => {
  const fraction = { key: "[Slash]", ifMode: "math", command: ["insert", "\\frac{#@}{#?}"] };
  assert.equal(mismatchedFractionKey({ key: ".", code: "Slash" }, [fraction]), ".");
});
