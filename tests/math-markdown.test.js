import test from "node:test";
import assert from "node:assert/strict";
import { compileMath, expressionToLatex, latexToExpression, parseExpressionTree, sourceToMathLiveLatex } from "../src/notebook/mathNotation.js";
import { parseMarkdown } from "../src/notebook/markdown.js";
import { applyMathInputShortcut } from "../src/notebook/mathInputShortcuts.js";

function collect(node, tag) {
  if (typeof node === "string" || !node) return [];
  return [...(node.tag === tag ? [node] : []), ...node.children.flatMap((child) => collect(child, tag))];
}

function collectText(node) {
  if (typeof node === "string") return node;
  return (node.children ?? []).map(collectText).join("");
}

test("renders nested roots and source expressions into MathML", () => {
  const tree = compileMath("sqrt(nthroot((a+b)/(c+d), 3))");
  assert.ok(tree);
  assert.equal(collect(tree, "msqrt").length, 1);
  assert.equal(collect(tree, "mroot").length, 1);
  assert.equal(collect(tree, "mfrac").length, 1);
});

test("keeps division precedence and grouping in fractions", () => {
  const simple = compileMath("1/2*x");
  const grouped = compileMath("1/(2*x)");
  assert.equal(simple.children[0].tag, "mrow");
  assert.equal(simple.children[0].children[0].tag, "mfrac");
  assert.equal(grouped.children[0].tag, "mfrac");
  assert.ok(collect(grouped.children[0].children[1], "mrow").length > 0);
});

test("renders Greek symbols, subscripts, LaTeX fractions, and roots", () => {
  const tree = compileMath("\\frac{alpha_1}{2} + \\sqrt[3]{theta}");
  assert.ok(tree);
  const rendered = collectText(tree);
  assert.match(rendered, /α/);
  assert.match(rendered, /θ/);
  assert.equal(collect(tree, "mfrac").length, 1);
  assert.equal(collect(tree, "msub").length, 1);
  assert.equal(collect(tree, "mroot").length, 1);
  const greek = compileMath("pi + beta + gamma + infinity");
  assert.match(collectText(greek), /π/);
  assert.match(collectText(greek), /β/);
  assert.match(collectText(greek), /γ/);
  assert.match(collectText(greek), /∞/);
});

test("formats exact symbolic results without changing their source", () => {
  const exact = "sqrt(2)/2";
  const tree = compileMath(exact);
  assert.equal(collect(tree, "msqrt").length, 1);
  assert.equal(collect(tree, "mfrac").length, 1);
  assert.equal(exact, "sqrt(2)/2");
});

test("converts editable LaTeX to the restricted engine syntax and back", () => {
  const expressions = ["x^2", "(a+b)/(c+d)", "sqrt(x^2+1)", "nthroot(x+1,3)", "alpha_1+pi", "sin(theta)+log(x)", "x*y+2"];
  for (const source of expressions) {
    const latex = expressionToLatex(source);
    const converted = latexToExpression(latex);
    assert.ok(converted, `${latex} should convert`);
    assert.ok(compileMath(converted), `${converted} should remain renderable`);
  }
});

test("accepts fractions and roots but rejects unsupported LaTeX commands", () => {
  assert.equal(latexToExpression("\\frac{x+1}{2}"), "((x+1)/(2))");
  assert.equal(latexToExpression("\\sqrt[3]{x}"), "nthroot(x,3)");
  assert.equal(latexToExpression("\\href{https://example.com}{x}"), null);
  assert.equal(latexToExpression("\\placeholder{}"), null);
});

test("normalizes MathLive determinant delimiters and inverse trigonometric commands", () => {
  const determinant = "\\det\\left(\\left\\lbrack5,5;5,5\\right\\rbrack\\right)";
  assert.equal(latexToExpression(determinant), "det([5,5;5,5])");
  assert.ok(compileMath(determinant));
  assert.equal(latexToExpression("\\arcsin\\left(1\\right)"), "asin(1)");
  assert.equal(latexToExpression("\\arccos\\left(0\\right)+\\arctan\\left(1\\right)"), "acos(0)+atan(1)");
  assert.match(expressionToLatex("asin(1)+delta"), /\\arcsin/);
});

test("parses, renders, and restores braced and unbraced MathLive summations", () => {
  const samples = [
    ["\\sum_{k=1}^{5} k^2", "sum(k^2,k,1,5)"],
    ["\\sum_{k=1}^5k^2", "sum(k^2,k,1,5)"],
    ["\\sum_k=1^5 k^2", "sum(k^2,k,1,5)"],
    ["\\sum_{k=1}^{3} 2k", "sum(2*k,k,1,3)"],
    ["\\sum_{k=1}^{5} (k+1)^2", "sum((k+1)^2,k,1,5)"],
    ["\\sum_{k=1}^{5} \\frac{k+1}{2}", "sum(((k+1)/(2)),k,1,5)"],
    ["\\sum_{k=1}^{3}\\sum_{j=1}^{k}j", "sum(sum(j,j,1,k),k,1,3)"],
    ["\\sum_{n=0}^{x}n!", "sum(factorial(n),n,0,x)"],
    ["sum(n=0->x,n!)", "sum(factorial(n),n,0,x)"],
  ];
  for (const [latex, expected] of samples) {
    const expression = latexToExpression(latex);
    assert.equal(expression, expected);
    const tree = compileMath(expression);
    assert.ok(tree, `${expression} should render`);
    assert.equal(collect(tree, "munderover").length, expected.includes("sum(sum(") ? 2 : 1);
    const restored = latexToExpression(expressionToLatex(expression));
    assert.ok(restored && compileMath(restored));
    assert.equal(parseExpressionTree(restored).type, "sum");
  }
  assert.equal(latexToExpression("\\sum_{k=1}^{5}"), null);
  assert.equal(latexToExpression("\\sum_{k}^{5}k"), null);
  assert.equal(latexToExpression("\\sum_{k=1}^{5}k"), "sum(k,k,1,5)");
});

test("parses, evaluates, renders, and round-trips finite product notation", () => {
  const cases = [
    [String.raw`\prod_{k=1}^{5}k`, "product(k,k,1,5)"],
    [String.raw`\prod_{k=1}^{n}(k+1)`, "product((k+1),k,1,n)"],
    [String.raw`\prod_{i=1}^{3}\prod_{j=1}^{4}(i+j)`, "product(product((i+j),j,1,4),i,1,3)"],
    [String.raw`\sum_{k=1}^{3}\prod_{j=1}^{k}j`, "sum(product(j,j,1,k),k,1,3)"],
    [String.raw`f(n)=\prod_{k=1}^{n}k`, "f(n)=product(k,k,1,n)"],
  ];
  for (const [latex, expected] of cases) {
    assert.equal(latexToExpression(latex), expected);
    const tree = compileMath(expected);
    assert.ok(tree);
    assert.ok(collectText(tree).includes("∏"));
    assert.equal(latexToExpression(expressionToLatex(expected)), expected);
  }
  assert.equal(collect(compileMath("product(k,k,1,5)"), "munderover").length, 1);
  assert.equal(latexToExpression(String.raw`\prod_{k=1}^{5}`), null);
  assert.equal(latexToExpression(String.raw`\prod_{k}^{5}k`), null);
});

test("normalizes vector dot notation consistently and keeps scalar multiplication distinct", () => {
  const expressions = [
    [String.raw`\left[1;2;3\right]\cdot\left[4;5;6\right]`, "dot([1;2;3],[4;5;6])"],
    ["[1;2]·[3;4]", "dot([1;2],[3;4])"],
    [String.raw`(A+B)\cdot C`, "dot((A+B),C)"],
    [String.raw`2\times\left(A\cdot B\right)`, "2*(dot(A,B))"],
  ];
  for (const [latex, expected] of expressions) assert.equal(latexToExpression(latex), expected);
  assert.equal(latexToExpression(String.raw`2\cdot3`), "dot(2,3)");
  assert.equal(latexToExpression("A·"), null);
  assert.equal(latexToExpression("·B"), null);
  for (const identifier of ["dotProduct", "mydot", "adotb"]) assert.equal(latexToExpression(identifier), identifier);
  const rendered = compileMath(String.raw`[1;2]\cdot[3;4]`);
  assert.ok(collectText(rendered).includes("·"));
  assert.ok(expressionToLatex("dot([1;2],[3;4])").includes("\\cdot"));
  assert.equal(latexToExpression(expressionToLatex("dot([1;2],[3;4])")), "dot([1;2],[3;4])");
});

test("converts standalone dot and prod as soon as the final letter is typed", () => {
  class MockMathField {
    value = "";
    position = 0;
    selection = { ranges: [[0, 0]] };
    get lastOffset() { return this.value.length; }
    getValue(start, end) { return this.value.slice(start, end); }
    insert(text) {
      const [start, end] = this.selection.ranges[0];
      const replacement = text === "\\cdot" ? "·" : text === "\\prod" ? "∏" : text;
      this.value = this.value.slice(0, start) + replacement + this.value.slice(end);
      this.position = start + replacement.length;
    }
    type(text) { this.value = this.value.slice(0, this.position) + text + this.value.slice(this.position); this.position += text.length; }
  }
  for (const [word, symbol] of [["dot", "·"], ["prod", "∏"]]) {
    const field = new MockMathField();
    let pending = null;
    for (const letter of word) {
      field.type(letter);
      pending = applyMathInputShortcut(field, pending);
    }
    assert.equal(field.value, symbol);
    assert.equal(field.position, 1);
  }
  for (const name of ["mydot", "adotb", "dotProduct"]) {
    const field = new MockMathField();
    let pending = null;
    for (const letter of name) { field.type(letter); pending = applyMathInputShortcut(field, pending); }
    assert.equal(field.value, name);
  }
  const field = new MockMathField();
  let pending = null;
  for (const letter of "dotProduct") { field.type(letter); pending = applyMathInputShortcut(field, pending); }
  assert.equal(field.value, "dotProduct");
  assert.equal(field.position, "dotProduct".length);
  assert.ok(expressionToLatex("product(k,k,1,5)").includes("\\prod"));
});

test("supports implicit multiplication and postfix factorials in the frontend grammar", () => {
  const cases = [
    ["2x", "2*x"], ["3(x+1)", "3*(x+1)"], ["(x+1)(x-1)", "(x+1)*(x-1)"],
    ["2sin(x)", "2*sin(x)"], ["xsin(x)", "x*sin(x)"],
    ["ab", "ab"], ["speed", "speed"], ["asin(x)", "asin(x)"], ["speed(x)", "speed(x)"], ["f(x)", "f(x)"],
    ["5!", "factorial(5)"], ["0!", "factorial(0)"], ["3!+4!", "factorial(3)+factorial(4)"],
    ["(n+1)!", "factorial((n+1))"], ["2*n!", "2*factorial(n)"],
    ["sum(n!,n,1,5)", "sum(factorial(n),n,1,5)"],
  ];
  for (const [input, expected] of cases) assert.equal(latexToExpression(input), expected, input);
  assert.ok(compileMath("5!"));
  const factorialMathML = compileMath("(n+1)!");
  assert.ok(JSON.stringify(factorialMathML).includes("!"));
  assert.ok(expressionToLatex("factorial(n+1)").includes("\\left(n+1\\right)!"));
  const factorialRoundTrip = latexToExpression(expressionToLatex("factorial(n+1)"));
  assert.equal(factorialRoundTrip, "factorial((n+1))");
  assert.ok(compileMath(factorialRoundTrip));
  assert.equal(latexToExpression("n!^2"), "factorial(n)^2");
  assert.equal(latexToExpression("(n^2)!"), "factorial((n^2))");
  assert.equal(latexToExpression("f(n)=2n!"), "f(n)=2*factorial(n)");
  assert.equal(latexToExpression("f(x)=x!"), "f(x)=factorial(x)");
  assert.equal(latexToExpression("f(x)=abx"), "f(x)=abx");
  assert.equal(latexToExpression("5!!"), null);
});

test("normalizes absolute-value bars into restricted abs calls", () => {
  const cases = [
    ["|x|", "abs(x)"],
    ["|x+1|", "abs(x+1)"],
    ["|log_{10}(x)|", "abs(log10(x))"],
    ["\\left|log_{10}(x)\\right|", "abs(log10(x))"],
    ["\\sum_{n=0}^{c-1}10^{(|\\log_{10}(x)|n+1)}", "sum(10^((abs(log10(x))*n+1)),n,0,c-1)"],
    ["|((x+1))|", "abs(((x+1)))"],
  ];
  for (const [latex, expected] of cases) assert.equal(latexToExpression(latex), expected, latex);
  assert.equal(latexToExpression("|x"), null);
  assert.equal(latexToExpression("x|"), null);
  assert.equal(latexToExpression("||"), null);
});

test("parses Euclidean norm delimiters separately from absolute value", () => {
  const cases = [
    // Captured from MathInput after typing ||[3;4]|| into MathLive 0.111.4.
    [String.raw`\Vert\left\lbrack3;4\right\rbrack\Vert`, "norm([3;4])"],
    [String.raw`\Vert\left\lbrack a;b\right\rbrack\Vert`, "norm([a;b])"],
    [String.raw`\left|-5\right|`, "abs(-5)"],
    [String.raw`\left|x-3\right|`, "abs(x-3)"],
    // Captured after editing the second vector entry while the norm bars remain.
    [String.raw`\Vert\left\lbrack3;+14\right\rbrack\Vert`, "norm([3;+14])"],
    [String.raw`\Vert\left\lbrack\left(3+\sqrt{4}\right);5\right\rbrack\Vert`, "norm([(3+sqrt(4));5])"],
    [String.raw`\lVert[3;4]\rVert`, "norm([3;4])"],
    [String.raw`\left\lVert [3;4] \right\rVert`, "norm([3;4])"],
    [String.raw`\left\| [3;4] \right\|`, "norm([3;4])"],
    [String.raw`\|[1;2;2]\|`, "norm([1;2;2])"],
    [String.raw`\Vert[3;4]\Vert`, "norm([3;4])"],
    [String.raw`\left\Vert [3;4] \right\Vert`, "norm([3;4])"],
    [String.raw`\vert\vert[3;4]\vert\vert`, "norm([3;4])"],
    [String.raw`\vert\vert[1;2;2]\vert\vert`, "norm([1;2;2])"],
    [String.raw`\vert\vert[0;0]\vert\vert`, "norm([0;0])"],
    [String.raw`\vert\vert[1;1]\vert\vert`, "norm([1;1])"],
    [String.raw`\vert\vert[a;b]\vert\vert`, "norm([a;b])"],
    [String.raw`\vert -5 \vert`, "abs(-5)"],
    [String.raw`\vert x-3 \vert`, "abs(x-3)"],
    [String.raw`\vert x-3 \vert+\vert\vert[a;b]\vert\vert`, "abs(x-3)+norm([a;b])"],
    ["||[1;2;2;4]||", "norm([1;2;2;4])"],
    ["‖[3;4]‖", "norm([3;4])"],
    [String.raw`\lVert ([a;|b|]) \rVert`, "norm(([a;abs(b)]))"],
    [String.raw`\lVert[3;4]\rVert+|x|`, "norm([3;4])+abs(x)"],
  ];
  for (const [latex, expected] of cases) {
    assert.equal(latexToExpression(latex), expected, latex);
    assert.ok(compileMath(latex));
  }
  const normMathML = compileMath(String.raw`\lVert[3;4]\rVert`);
  assert.equal(collectText(normMathML).split("‖").length - 1, 2);
  assert.ok(expressionToLatex("norm([3;4])").includes("\\lVert"));
  assert.equal(latexToExpression(expressionToLatex("norm([3;4])")), "norm([3;4])");
  assert.equal(expressionToLatex("abs(x)"), String.raw`\left|x\right|`);
  assert.equal(latexToExpression(String.raw`\lVert[3;4]`), null);
  assert.equal(latexToExpression(String.raw`\|[3;4]`), null);
  assert.equal(latexToExpression("||[3;4]|"), null);
});

test("normalizes the supplied function-with-summation TeX to engine syntax", () => {
  const latex = String.raw`f(x)=x\cdot\left(\sum_{n=0}^{c-1}10^{(|\log_{10}(x)|n+1)}\right)`;
  assert.equal(latexToExpression(latex), "f(x)=x*(sum(10^((abs(log10(x))*n+1)),n,0,c-1))");
});

test("parses floor and ceiling notation, renders MathML, and preserves LaTeX", () => {
  const cases = [
    ["\\lfloor x \\rfloor", "floor(x)", "⌊", "\\lfloor"],
    ["\\lceil x \\rceil", "ceil(x)", "⌈", "\\lceil"],
    ["floor(x+1)", "floor(x+1)", "⌊", "\\lfloor"],
    ["ceil((x+1)/2)", "ceil((x+1)/2)", "⌈", "\\lceil"],
    ["\\sum_{n=1}^{3}\\lfloor n/2 \\rfloor", "sum(floor(n/2),n,1,3)", "⌊", "\\lfloor"],
    ["\\lceil (\\lfloor x \\rfloor+1) \\rceil", "ceil((floor(x)+1))", "⌈", "\\lceil"],
  ];
  for (const [latex, expected, rendered, restoredNotation] of cases) {
    assert.equal(latexToExpression(latex), expected, latex);
    const tree = compileMath(expected);
    assert.ok(tree);
    assert.ok(JSON.stringify(tree).includes(rendered));
    assert.ok(expressionToLatex(expected).includes(restoredNotation));
  }
  assert.equal(latexToExpression("\\lfloor x\\rceil"), null);
});

test("validates and renders restricted piecewise conditions and multiple arguments", () => {
  const expression = "piecewise(-x,x<0,x,x>=0,0)";
  assert.ok(parseExpressionTree(expression));
  assert.ok(compileMath(expression));
  assert.ok(compileMath("combine(a,b,c)"));
});

test("parses and renders row, column, and rectangular matrices from MathLive", () => {
  assert.equal(latexToExpression("[1,2;3,4]"), "[1,2;3,4]");
  assert.equal(latexToExpression("\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}"), "[1,2;3,4]");
  assert.equal(latexToExpression("\\left[\\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix}\\right]"), "[1,2;3,4]");
  assert.match(expressionToLatex("[1,2,3;4,5,6]"), /\\begin\{bmatrix\}1 & 2 & 3 \\\\ 4 & 5 & 6\\end\{bmatrix\}/);
  assert.ok(compileMath("[1,2;3,4]"));
  assert.equal(parseExpressionTree("3x+2(x+1)").type, "binary");
  assert.equal(expressionToLatex("f(x,y)"), "f\\left(x,y\\right)");
  assert.equal(expressionToLatex("[1,2;3,4]^T"), "\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}^{T}");
  assert.equal(latexToExpression(expressionToLatex("[1,2;3,4]^T")), "[1,2;3,4]^(T)");
  assert.ok(compileMath("\\left[\\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix}\\right]"));
  assert.equal(latexToExpression("A_{2,1}"), "A[2,1]");
  assert.equal(expressionToLatex("A[2,1]"), "A[2,1]");
  assert.ok(compileMath("A[2,1]"));
});

test("restores definitions as editable MathLive source instead of blanking them", () => {
  assert.equal(sourceToMathLiveLatex("x = 5"), "x=5");
  assert.equal(sourceToMathLiveLatex("f(x,y)=x^2+3y"), "f\\left(x,y\\right)=x^{2}+3\\times y");
  assert.equal(sourceToMathLiveLatex("A=[1,2;3,4]"), "A=\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}");
  assert.ok(compileMath("x=5"));
  assert.ok(compileMath("f(x,y)=x+y"));
  assert.equal(sourceToMathLiveLatex("x^2+1"), "x^{2}+1");
});

test("renders requested Markdown blocks and inline formatting", () => {
  const nodes = parseMarkdown([
    "# Heading",
    "**bold** *italic* ~~removed~~ and `code`",
    "- one",
    "- two",
    "1. first",
    "2. second",
    "> quoted",
    "| A | B |",
    "| --- | --- |",
    "| x | y |",
    "---",
    "```js",
    "const x = 1;",
    "```",
    "Link [site](https://example.com) and $x^2$.",
    "$$",
    "\\frac{1}{2}",
    "$$",
  ].join("\n"));
  const tags = nodes.filter((node) => node.type === "element").map((node) => node.tag);
  assert.deepEqual(tags, ["h1", "p", "ul", "ol", "blockquote", "table", "hr", "pre", "p"]);
  assert.ok(collectMarkdown(nodes, "strong"));
  assert.ok(collectMarkdown(nodes, "em"));
  assert.ok(collectMarkdown(nodes, "del"));
  assert.ok(collectMarkdown(nodes, "code"));
  assert.ok(collectMarkdown(nodes, "a"));
  const math = nodes.flatMap((node) => flatten(node)).filter((node) => node.type === "math");
  assert.deepEqual(math.map((item) => item.display), [false, true]);
  assert.equal(math[1].source, "\\frac{1}{2}");
});

test("keeps raw HTML inert and rejects unsafe link protocols", () => {
  const nodes = parseMarkdown("<script>alert(1)</script> [unsafe](javascript:alert(1))");
  assert.equal(collectMarkdown(nodes, "script"), false);
  assert.equal(collectMarkdown(nodes, "a"), false);
  assert.match(JSON.stringify(nodes), /<script>/);
});

function flatten(node) {
  if (!node || typeof node === "string") return [];
  return [node, ...(node.children ?? []).flatMap(flatten)];
}

function collectMarkdown(nodes, tag) {
  return nodes.some((node) => flatten(node).some((child) => child.type === "element" && child.tag === tag));
}
