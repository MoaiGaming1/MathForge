import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { engineSource } from "../src/notebook/displayModes.js";
import { expressionToLatex, latexToExpression, sourceToMathLiveLatex } from "../src/notebook/mathNotation.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function evaluateThroughEngine(requests) {
  const windows = process.platform === "win32";
  const localPython = resolve(root, windows ? ".venv/Scripts/python.exe" : ".venv/bin/python");
  const python = existsSync(localPython) ? localPython : (windows ? "python" : "python3");
  const processResult = spawnSync(python, ["-m", "mathforge_engine"], {
    cwd: root,
    input: requests.map((request) => JSON.stringify(request)).join("\n") + "\n",
    encoding: "utf8",
    env: { ...process.env, PYTHONPATH: resolve(root, "engine") },
  });
  assert.equal(processResult.error, undefined, processResult.error?.message);
  assert.equal(processResult.status, 0, processResult.stderr);
  return processResult.stdout.trim().split("\n").map((line) => JSON.parse(line));
}

const request = (id, expression, context = []) => ({ id, operation: "symbolic.simplify", expression, context });

test("MathLive factorial definitions and standalone factorial reach the engine intact", () => {
  const definition = latexToExpression(String.raw`f\left(x\right)=x!`);
  const standalone = latexToExpression("5!");
  const tenFactorial = latexToExpression("10!");
  const factorialFunction = latexToExpression("factorial(10)");
  assert.equal(definition, "f(x)=factorial(x)");
  assert.equal(standalone, "factorial(5)");
  assert.equal(tenFactorial, "factorial(10)");
  assert.equal(factorialFunction, "factorial(10)");
  const [saved, fiveFactorial, tenFactorialResult, factorialCall, called, calledTen] = evaluateThroughEngine([
    request("function-definition", definition),
    request("standalone-five-factorial", standalone),
    request("standalone-ten-factorial", tenFactorial),
    request("factorial-function-call", factorialFunction),
    request("function-call", "f(5)", [definition]),
    request("function-call-ten", "f(10)", [definition]),
  ]);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(fiveFactorial.result.exact, "120");
  assert.equal(tenFactorialResult.result.exact, "3628800");
  assert.equal(factorialCall.result.exact, "3628800");
  assert.equal(called.result.exact, "120");
  assert.equal(calledTen.result.exact, "3628800");

  const graph = evaluateThroughEngine([{
    id: "factorial-graph", operation: "visualize.graph2d", expression: definition,
    options: { xRange: [0, 10], yRange: [-10, 10], samples: 401 }, context: [],
  }])[0];
  assert.equal(graph.ok, true, JSON.stringify(graph));
  assert.equal(graph.result.series[0].kind, "discrete");
  assert.equal(graph.result.series[0].points.at(-1)[1], 3628800);
});

test("MathLive adjacent defined variables stay whole in the frontend and resolve in the engine", () => {
  const definition = latexToExpression("f(x)=abx");
  assert.equal(definition, "f(x)=abx");
  const [saved, result] = evaluateThroughEngine([
    request("adjacent-definition", definition, ["a=5", "b=10"]),
    request("adjacent-call", "f(2)", ["a=5", "b=10", definition]),
  ]);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(result.result.exact, "100");
});

test("MathLive and shorthand variable-bound factorial sums evaluate with notebook values", () => {
  const mathLiveSum = latexToExpression(String.raw`\sum_{n=0}^{x}n!`);
  const shorthandSum = latexToExpression("sum(n=0->x,n!)");
  assert.equal(mathLiveSum, "sum(factorial(n),n,0,x)");
  assert.equal(shorthandSum, mathLiveSum);
  const [mathLiveResult, shorthandResult] = evaluateThroughEngine([
    request("mathlive-sum", mathLiveSum, ["x=5"]),
    request("shorthand-sum", shorthandSum, ["x=5"]),
  ]);
  assert.equal(mathLiveResult.result.exact, "154");
  assert.equal(shorthandResult.result.exact, "154");
});

test("MathLive products reach SymPy exactly, symbolically, nested, and inside definitions", () => {
  const inputs = [
    String.raw`\prod_{k=1}^{5}k`,
    String.raw`\prod_{k=1}^{n}(k+1)`,
    String.raw`\prod_{i=1}^{3}\prod_{j=1}^{4}(i+j)`,
    String.raw`\sum_{k=1}^{3}\prod_{j=1}^{k}j`,
    String.raw`f(n)=\prod_{k=1}^{n}k`,
  ];
  const normalized = inputs.map(latexToExpression);
  assert.deepEqual(normalized, [
    "product(k,k,1,5)",
    "product((k+1),k,1,n)",
    "product(product((i+j),j,1,4),i,1,3)",
    "sum(product(j,j,1,k),k,1,3)",
    "f(n)=product(k,k,1,n)",
  ]);
  const responses = evaluateThroughEngine([
    request("finite-product", normalized[0]),
    request("symbolic-product", normalized[1]),
    request("nested-product", normalized[2]),
    request("product-in-sum", normalized[3]),
    request("product-function-definition", normalized[4]),
    request("product-function-call", "f(5)", [normalized[4]]),
  ]);
  assert.deepEqual(responses.map((response) => response.ok), [true, true, true, true, true, true]);
  assert.equal(responses[0].result.exact, "120");
  assert.match(responses[1].result.exact, /RisingFactorial/);
  assert.equal(responses[2].result.exact, "36288000");
  assert.equal(responses[3].result.exact, "9");
  assert.equal(responses[5].result.exact, "120");
});

test("MathLive dot notation and direct dot calls use strict vector evaluation", () => {
  const expression = latexToExpression(String.raw`\left[1;2;3\right]\cdot\left[4;5;6\right]`);
  assert.equal(expression, "dot([1;2;3],[4;5;6])");
  const scalarDot = latexToExpression(String.raw`2\cdot3`);
  assert.equal(scalarDot, "dot(2,3)");
  const [valid, rational, symbolic, direct, scalar, matrices, mismatch] = evaluateThroughEngine([
    request("dot-vectors", expression),
    request("dot-rationals", "dot([1/2;2/3],[2;3])"),
    request("dot-symbolic", "dot([a;b],[c;d])"),
    request("dot-compatibility", "dot([1;2],[3;4])"),
    request("dot-scalars", scalarDot),
    request("dot-matrices", "dot([1,2;3,4],[1,2;3,4])"),
    request("dot-shape", "dot([1;2],[3;4;5])"),
  ]);
  assert.equal(valid.result.exact, "32");
  assert.equal(rational.result.exact, "3");
  assert.equal(symbolic.result.exact, "a*c + b*d");
  assert.equal(direct.result.exact, "11");
  for (const invalid of [scalar, matrices, mismatch]) assert.equal(invalid.ok, false);
});

test("product and dot expressions keep editable notation and saved source stable", () => {
  for (const source of ["product(k,k,1,5)", "dot([1;2],[3;4])"]) {
    const editableLatex = sourceToMathLiveLatex(source);
    assert.ok(editableLatex.includes(source.startsWith("product") ? "\\prod" : "\\cdot"));
    const normalized = latexToExpression(editableLatex);
    assert.equal(normalized, source);
    assert.ok(expressionToLatex(source).length > 0);
  }
  const normLatex = sourceToMathLiveLatex("norm([3;4])");
  assert.ok(normLatex.includes("\\lVert"));
  assert.equal(latexToExpression(normLatex), "norm([3;4])");
});

test("MathLive Euclidean norms evaluate exactly and keep absolute value separate", () => {
  const inputs = [
    String.raw`\lVert[3;4]\rVert`,
    String.raw`\|[1;2;2]\|`,
    "||[1;2;2;4]||",
    String.raw`\lVert[0;0;0]\rVert`,
    String.raw`\lVert[1/3;1/2]\rVert`,
    String.raw`\lVert[a;b]\rVert`,
    String.raw`\lVert\left[\begin{matrix}1 & 2 \\ 3 & 4\end{matrix}\right]\rVert`,
  ];
  const normalized = inputs.map(latexToExpression);
  assert.deepEqual(normalized, [
    "norm([3;4])", "norm([1;2;2])", "norm([1;2;2;4])", "norm([0;0;0])",
    "norm([1/3;1/2])", "norm([a;b])", "norm([1,2;3,4])",
  ]);
  const [two, three, four, zero, rational, symbolic, matrix] = evaluateThroughEngine(normalized.map((expression, index) => request(`norm-${index}`, expression)));
  assert.equal(two.result.exact, "5");
  assert.equal(three.result.exact, "3");
  assert.equal(four.result.exact, "5");
  assert.equal(zero.result.exact, "0");
  assert.equal(rational.result.exact, "sqrt(13)/6");
  assert.equal(symbolic.result.exact, "sqrt(a**2 + b**2)");
  assert.equal(matrix.ok, false);
  const [empty, scalar] = evaluateThroughEngine([request("norm-empty", "norm([])"), request("norm-scalar", "norm(3)")]);
  assert.equal(empty.ok, false);
  assert.equal(scalar.ok, false);
  const absolute = evaluateThroughEngine([request("abs-still-works", latexToExpression("|x|") ?? "abs(x)", ["x=-3"])])[0];
  assert.equal(absolute.result.exact, "3");
});

test("typed and MathLive-serialized double bars evaluate through the notebook engine", () => {
  const inputs = [
    ["||[3;4]||", "5"],
    // Captured from MathInput while typing ||[3;4]|| in MathLive 0.111.4.
    [String.raw`\Vert\left\lbrack3;4\right\rbrack\Vert`, "5"],
    [String.raw`\Vert\left\lbrack1;2;2\right\rbrack\Vert`, "3"],
    [String.raw`\Vert\left\lbrack0;0\right\rbrack\Vert`, "0"],
    [String.raw`\Vert\left\lbrack1;1\right\rbrack\Vert`, "sqrt(2)"],
    [String.raw`\Vert\left\lbrack a;b\right\rbrack\Vert`, "sqrt(a**2 + b**2)"],
    [String.raw`\vert\vert[3;4]\vert\vert`, "5"],
    [String.raw`\left\Vert [3;4] \right\Vert`, "5"],
    [String.raw`\Vert\left\lbrack3;+14\right\rbrack\Vert`, "sqrt(205)"],
    [String.raw`\Vert\left\lbrack\left(3+\sqrt{4}\right);5\right\rbrack\Vert`, "5*sqrt(2)"],
    [String.raw`\left|-5\right|`, "5"],
    [String.raw`\left|x-3\right|`, "5"],
    ["|x-3|+||[3;4]||", "10"],
  ];
  const normalized = inputs.map(([input]) => engineSource(input));
  assert.deepEqual(normalized.slice(0, 6), [
    "norm([3;4])", "norm([3;4])", "norm([1;2;2])", "norm([0;0])", "norm([1;1])", "norm([a;b])",
  ]);
  const results = evaluateThroughEngine(normalized.map((expression, index) => request(
    `typed-double-bar-${index}`, expression, inputs[index][0].includes("x-3") ? ["x=-2"] : [],
  )));
  assert.deepEqual(results.map((result) => result.result.exact), inputs.map(([, expected]) => expected));
  const persistedSource = latexToExpression("||[3;4]||");
  assert.equal(persistedSource, "norm([3;4])");
  const persisted = JSON.stringify({ version: 1, cells: [{ type: "math", source: persistedSource }] });
  const reopened = JSON.parse(persisted).cells[0].source;
  const roundTrip = latexToExpression(reopened);
  assert.equal(evaluateThroughEngine([request("typed-double-bar-reopen", roundTrip)])[0].result.exact, "5");
});

test("MathLive graph-bound sums are marked discrete through the visualization protocol", () => {
  const first = latexToExpression(String.raw`\sum_{n=0}^{x}n`);
  const second = latexToExpression("sum(n=1->x,n^2)");
  assert.equal(first, "sum(n,n,0,x)");
  assert.equal(second, "sum(n^2,n,1,x)");
  const [linear, squares, fixed] = evaluateThroughEngine([
    { id: "sum-graph", operation: "visualize.graph2d", expression: first,
      options: { xRange: [-3, 3], yRange: [-10, 20], samples: 41 } },
    { id: "sum-square-graph", operation: "visualize.graph2d", expression: second,
      options: { xRange: [0, 4], yRange: [-1, 35], samples: 41 } },
    { id: "fixed-sum-graph", operation: "visualize.graph2d", expression: "sum(n,n,1,3)",
      options: { xRange: [-2, 2], yRange: [-10, 10], samples: 41 } },
  ]);
  assert.equal(linear.result.series[0].kind, "discrete");
  assert.deepEqual(linear.result.series[0].points, [[-3, -6], [-2, -3], [-1, -1], [0, 0], [1, 1], [2, 3], [3, 6]]);
  assert.equal(squares.result.series[0].kind, "discrete");
  assert.deepEqual(squares.result.series[0].points, [[0, 1], [1, 1], [2, 5], [3, 14], [4, 30]]);
  assert.equal(fixed.result.series[0].kind, "function");
  assert.equal(fixed.result.series[0].points.length, 41);
});
