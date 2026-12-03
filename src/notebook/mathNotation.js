const GREEK = {
  pi: "π", alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ϵ",
  zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν",
  xi: "ξ", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "ϕ", chi: "χ", psi: "ψ", omega: "ω",
  infinity: "∞", Infinity: "∞", inf: "∞",
};

const FUNCTIONS = new Map([
  ["sqrt", 1], ["abs", 1], ["log10", 1], ["floor", 1], ["ceil", 1], ["factorial", 1], ["sin", 1], ["cos", 1], ["tan", 1],
  ["asin", 1], ["acos", 1], ["atan", 1], ["arcsin", 1], ["arccos", 1], ["arctan", 1],
  ["exp", 1], ["log", 1], ["nthroot", 2], ["transpose", 1], ["piecewise", null],
  ["det", 1], ["inverse", 1], ["trace", 1], ["dot", 2], ["cross", 2],
  ["norm", 1], ["normalize", 1], ["entry", 3], ["sum", 4], ["product", 4],
]);

function tokenize(source) {
  const tokens = [];
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:([eE][+-]?\d+))?|([A-Za-z][A-Za-z0-9_]*|_)|(<=|>=|==|!=|->|\*\*|[+\-*/^!<>=(),\[\];@·]))/gy;
  let position = 0;
  while (position < source.length) {
    pattern.lastIndex = position;
    const match = pattern.exec(source);
    if (!match) return null;
    position = pattern.lastIndex;
    if (match[1]) tokens.push({ type: "number", value: match[1] + (match[2] ?? "") });
    else if (match[3]) {
      const identifier = match[3];
      const followedByCall = /^\s*\(/.test(source.slice(position));
      const suffix = followedByCall && !FUNCTIONS.has(identifier)
        ? [...FUNCTIONS.keys()].sort((a, b) => b.length - a.length).find((name) => identifier.endsWith(name) && identifier.length > name.length)
        : null;
      if (suffix) tokens.push({ type: "name", value: identifier.slice(0, -suffix.length) }, { type: "name", value: suffix });
      else tokens.push({ type: "name", value: identifier });
    }
    else if (match[4] !== " ") tokens.push({ type: "operator", value: match[4] === "**" ? "^" : match[4] === "·" ? "@" : match[4] });
  }
  return tokens;
}

function latexGroup(source, start) {
  if (source[start] !== "{") return null;
  let depth = 1;
  for (let index = start + 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return { value: source.slice(start + 1, index), end: index + 1 };
    }
  }
  return null;
}

function latexScript(source, start) {
  while (/\s/.test(source[start] ?? "")) start += 1;
  if (source[start] === "{") return latexGroup(source, start);
  if (start >= source.length) return null;
  if (source[start] === "\\") {
    const command = /^\\[A-Za-z]+/.exec(source.slice(start));
    return command ? { value: command[0], end: start + command[0].length } : null;
  }
  const token = /^(?:\d+(?:\.\d*)?|\.\d+|[A-Za-z][A-Za-z0-9_]*|[+-]\d+)/.exec(source.slice(start));
  return token ? { value: token[0], end: start + token[0].length } : null;
}

function latexTermEnd(source, start) {
  let parentheses = 0, braces = 0, brackets = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "\\") {
      const command = /^\\[A-Za-z]+|^\\./.exec(source.slice(index));
      if (command) { index += command[0].length - 1; continue; }
    }
    const char = source[index];
    if (char === "{") braces += 1;
    else if (char === "}") {
      if (braces === 0 && parentheses === 0 && brackets === 0) return index;
      braces = Math.max(0, braces - 1);
    }
    else if (char === "(") parentheses += 1;
    else if (char === ")") {
      if (parentheses === 0 && braces === 0 && brackets === 0) return index;
      parentheses = Math.max(0, parentheses - 1);
    }
    else if (char === "[") brackets += 1;
    else if (char === "]") brackets = Math.max(0, brackets - 1);
    else if ((char === "+" || char === "-") && parentheses === 0 && braces === 0 && brackets === 0 && index > start) return index;
  }
  return source.length;
}

function topLevelEquals(source) {
  let parentheses = 0, brackets = 0, braces = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(") parentheses += 1;
    else if (char === ")") parentheses = Math.max(0, parentheses - 1);
    else if (char === "[") brackets += 1;
    else if (char === "]") brackets = Math.max(0, brackets - 1);
    else if (char === "{") braces += 1;
    else if (char === "}") braces = Math.max(0, braces - 1);
    else if (char === "=" && parentheses === 0 && brackets === 0 && braces === 0
      && !"<>!=".includes(source[index - 1] ?? "") && source[index + 1] !== "=") return index;
  }
  return -1;
}

function convertLatex(source) {
  const outerMatrix = /^\\left([\[(])\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\\right[\])]/.exec(source.trim());
  if (outerMatrix) return convertMatrixBody(outerMatrix[2]);
  const commands = new Map([
    ["pi", "pi"], ["alpha", "alpha"], ["beta", "beta"], ["gamma", "gamma"], ["theta", "theta"],
    ...["delta", "epsilon", "varepsilon", "zeta", "eta", "iota", "kappa", "lambda", "mu", "nu", "xi", "rho", "sigma", "tau", "phi", "varphi", "chi", "psi", "omega"].map((name) => [name, name]),
    ["infty", "infinity"], ["cdot", "@"], ["times", "*"], ["div", "/"], ["le", "<="], ["leq", "<="], ["ge", ">="], ["geq", ">="], ["ne", "!="],
    ["log", "log"], ["ln", "log"], ["sin", "sin"], ["cos", "cos"], ["tan", "tan"],
    ["arcsin", "asin"], ["arccos", "acos"], ["arctan", "atan"],
    ["asin", "asin"], ["acos", "acos"], ["atan", "atan"],
    ["exp", "exp"], ["det", "det"], ["transpose", "transpose"],
    ["lbrack", "["], ["rbrack", "]"],
  ]);
  let result = "";
  for (let index = 0; index < source.length;) {
    if (source[index] === "‖") {
      const close = source.indexOf("‖", index + 1);
      if (close < 0) return null;
      const inner = convertLatex(source.slice(index + 1, close));
      if (!inner || !parseExpressionTree(inner)) return null;
      result += `norm(${inner})`;
      index = close + 1;
      continue;
    }
    if (source[index] === "·") {
      result += "@";
      index += 1;
      continue;
    }
    if (source.startsWith("||", index)) {
      let parentheses = 0, braces = 0, brackets = 0, close = -1;
      for (let cursor = index + 2; cursor < source.length; cursor += 1) {
        const char = source[cursor];
        if (char === "(") parentheses += 1;
        else if (char === ")") parentheses = Math.max(0, parentheses - 1);
        else if (char === "{") braces += 1;
        else if (char === "}") braces = Math.max(0, braces - 1);
        else if (char === "[") brackets += 1;
        else if (char === "]") brackets = Math.max(0, brackets - 1);
        else if (source.startsWith("||", cursor) && parentheses === 0 && braces === 0 && brackets === 0) { close = cursor; break; }
      }
      if (close < 0) return null;
      const inner = convertLatex(source.slice(index + 2, close));
      if (!inner || !parseExpressionTree(inner)) return null;
      result += `norm(${inner})`;
      index = close + 2;
      continue;
    }
    if (source[index] === "|") {
      let parentheses = 0, braces = 0, brackets = 0, close = -1;
      for (let cursor = index + 1; cursor < source.length; cursor += 1) {
        const char = source[cursor];
        if (char === "(") parentheses += 1;
        else if (char === ")") parentheses = Math.max(0, parentheses - 1);
        else if (char === "{") braces += 1;
        else if (char === "}") braces = Math.max(0, braces - 1);
        else if (char === "[") brackets += 1;
        else if (char === "]") brackets = Math.max(0, brackets - 1);
        else if (char === "|" && parentheses === 0 && braces === 0 && brackets === 0) { close = cursor; break; }
      }
      if (close < 0) return null;
      const inner = convertLatex(source.slice(index + 1, close));
      if (!inner || !parseExpressionTree(inner)) return null;
      result += `abs(${inner})`;
      index = close + 1;
      continue;
    }
    if (source[index] === "\\") {
      const matrix = convertMatrixEnvironment(source, index);
      if (matrix) {
        result += matrix.value;
        index = matrix.end;
        continue;
      }
      const match = /^\\([A-Za-z]+|.)/.exec(source.slice(index));
      if (!match) return null;
      const command = match[1];
      index += match[0].length;
      if (command === "left" || command === "right" || command === "," || command === ";" || command === "!") continue;
      if (command === "lfloor" || command === "lceil") {
        const closing = command === "lfloor" ? "\\rfloor" : "\\rceil";
        const opening = command === "lfloor" ? "\\lfloor" : "\\lceil";
        const end = latexDelimiterEnd(source, index, opening, closing);
        if (end < 0) return null;
        const inner = convertLatex(source.slice(index, end).trim());
        if (!inner || !parseExpressionTree(inner)) return null;
        result += `${command === "lfloor" ? "floor" : "ceil"}(${inner})`;
        index = end + closing.length;
        continue;
      }
      if (command === "lVert" || command === "|") {
        const opening = command === "lVert" ? "\\lVert" : "\\|";
        const closing = command === "lVert" ? "\\rVert" : "\\|";
        const end = opening === closing ? source.indexOf(closing, index) : latexDelimiterEnd(source, index, opening, closing);
        if (end < 0) return null;
        const inner = convertLatex(source.slice(index, end).trim());
        if (!inner || !parseExpressionTree(inner)) return null;
        result += `norm(${inner})`;
        index = end + closing.length;
        continue;
      }
      if (command === "Vert" || command === "vert") {
        const delimiter = `\\${command}`;
        const doubleBar = command === "Vert" || source.startsWith(delimiter, index);
        const opening = doubleBar ? delimiter + (command === "vert" ? delimiter : "") : delimiter;
        const closing = opening;
        if (doubleBar && command === "vert") index += delimiter.length;
        const end = findCommandDelimiterEnd(source, index, closing, doubleBar);
        if (end < 0) return null;
        const inner = convertLatex(source.slice(index, end).trim());
        if (!inner || !parseExpressionTree(inner)) return null;
        result += `${doubleBar ? "norm" : "abs"}(${inner})`;
        index = end + closing.length;
        continue;
      }
      if (command === "mathbf" || command === "boldsymbol") {
        const bold = latexGroup(source, index);
        if (!bold) return null;
        const inner = convertLatex(bold.value);
        if (!inner || !/^[A-Za-z][A-Za-z0-9_]*$/.test(inner)) return null;
        result += inner;
        index = bold.end;
        continue;
      }
      if (command === "frac") {
        const numerator = latexGroup(source, index);
        const denominator = numerator && latexGroup(source, numerator.end);
        if (!numerator || !denominator) return null;
        const top = convertLatex(numerator.value);
        const bottom = convertLatex(denominator.value);
        if (top === null || bottom === null) return null;
        result += `((${top})/(${bottom}))`;
        index = denominator.end;
        continue;
      }
      if (command === "sqrt") {
        let rootIndex = null;
        if (source[index] === "[") {
          const close = source.indexOf("]", index + 1);
          if (close < 0) return null;
          rootIndex = source.slice(index + 1, close);
          index = close + 1;
        }
        const radicand = latexGroup(source, index);
        if (!radicand) return null;
        const inner = convertLatex(radicand.value);
        if (inner === null) return null;
        result += rootIndex === null ? `sqrt(${inner})` : `nthroot(${inner},${rootIndex})`;
        index = radicand.end;
        continue;
      }
      if (command === "sum" || command === "prod") {
        while (/\s/.test(source[index] ?? "")) index += 1;
        if (source[index] !== "_") return null;
        const lower = latexScript(source, index + 1);
        if (!lower) return null;
        let lowerSource = lower.value;
        let lowerEnd = lower.end;
        if (source[lowerEnd] === "=") {
          const unbracedLowerBound = latexScript(source, lowerEnd + 1);
          if (!unbracedLowerBound) return null;
          lowerSource += `=${unbracedLowerBound.value}`;
          lowerEnd = unbracedLowerBound.end;
        }
        const equals = topLevelEquals(lowerSource);
        if (equals <= 0) return null;
        const variable = lowerSource.slice(0, equals).trim();
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(variable)) return null;
        const lowerBound = convertLatex(lowerSource.slice(equals + 1));
        if (!lowerBound || !parseExpressionTree(lowerBound)) return null;
        index = lowerEnd;
        while (/\s/.test(source[index] ?? "")) index += 1;
        if (source[index] !== "^") return null;
        const upper = latexScript(source, index + 1);
        if (!upper) return null;
        const upperBound = convertLatex(upper.value);
        if (!upperBound || !parseExpressionTree(upperBound)) return null;
        index = upper.end;
        while (/\s/.test(source[index] ?? "")) index += 1;
        const bodyStart = index;
        const bodyEnd = latexTermEnd(source, bodyStart);
        const bodyLatex = source.slice(bodyStart, bodyEnd).trim();
        if (!bodyLatex) return null;
        const body = convertLatex(bodyLatex);
        if (!body || !parseExpressionTree(body)) return null;
        result += `${command === "sum" ? "sum" : "product"}(${body},${variable},${lowerBound},${upperBound})`;
        index = bodyEnd;
        continue;
      }
      const mapped = commands.get(command);
      if (mapped === undefined) return null;
      result += mapped;
      continue;
    }
    if (source[index] === "{") {
      const group = latexGroup(source, index);
      if (!group) return null;
      const inner = convertLatex(group.value);
      if (inner === null) return null;
      result += `(${inner})`;
      index = group.end;
      continue;
    }
    if (source[index] === "_") {
      const subscript = source[index + 1] === "{"
        ? latexGroup(source, index + 1)
        : source[index + 1] ? { value: source[index + 1], end: index + 2 } : null;
      if (!subscript) return null;
      const inner = convertLatex(subscript.value);
      if (inner === null) return null;
      if (result.endsWith("log") && inner === "10") result += "10";
      else if (inner.includes(",")) result += `[${inner}]`;
      else if (/^[A-Za-z0-9]+$/.test(inner)) result += `_${inner}`;
      else return null;
      index = subscript.end;
      continue;
    }
    if (source[index] === "}") return null;
    result += source[index++];
  }
  return result;
}

function latexDelimiterEnd(source, start, opening, closing) {
  let depth = 1;
  for (let index = start; index < source.length;) {
    if (source.startsWith(opening, index)) { depth += 1; index += opening.length; }
    else if (source.startsWith(closing, index)) {
      depth -= 1;
      if (depth === 0) return index;
      index += closing.length;
    } else index += 1;
  }
  return -1;
}

function findCommandDelimiterEnd(source, start, closing, paired) {
  if (paired) {
    let parentheses = 0, braces = 0, brackets = 0;
    for (let index = start; index < source.length;) {
      const char = source[index];
      if (!parentheses && !braces && !brackets && source.startsWith(closing, index)) return index;
      if (char === "\\") {
        const command = /^\\([A-Za-z]+|.)/.exec(source.slice(index));
        if (!command) return -1;
        if (command[1] === "lbrack") brackets += 1;
        else if (command[1] === "rbrack") brackets = Math.max(0, brackets - 1);
        index += command[0].length;
        continue;
      }
      if (char === "(") parentheses += 1;
      else if (char === ")") parentheses = Math.max(0, parentheses - 1);
      else if (char === "{") braces += 1;
      else if (char === "}") braces = Math.max(0, braces - 1);
      else if (char === "[") brackets += 1;
      else if (char === "]") brackets = Math.max(0, brackets - 1);
      index += 1;
    }
    return -1;
  }
  return source.indexOf(closing, start);
}

function convertMatrixEnvironment(source, start) {
  const begin = /^\\begin\{(bmatrix|pmatrix|matrix)\}/.exec(source.slice(start));
  if (!begin) return null;
  const environment = begin[1];
  const bodyStart = start + begin[0].length;
  const endMarker = `\\end{${environment}}`;
  const bodyEnd = source.indexOf(endMarker, bodyStart);
  if (bodyEnd < 0) return null;
  const value = convertMatrixBody(source.slice(bodyStart, bodyEnd));
  return value === null ? null : { value, end: bodyEnd + endMarker.length };
}

function convertMatrixBody(body) {
  const rows = [];
  let row = [];
  let cell = "";
  let depth = 0;
  for (let index = 0; index < body.length;) {
    if (body[index] === "{") depth += 1;
    else if (body[index] === "}") depth -= 1;
    if (depth === 0 && body[index] === "&") { row.push(cell.trim()); cell = ""; index += 1; continue; }
    if (depth === 0 && body.startsWith("\\\\", index)) { row.push(cell.trim()); rows.push(row); row = []; cell = ""; index += 2; continue; }
    cell += body[index++];
  }
  row.push(cell.trim());
  rows.push(row);
  const converted = rows.map((items) => items.map((item) => convertLatex(item)));
  if (!converted.length || converted.some((items) => items.length !== converted[0].length || items.some((item) => item === null))) return null;
  return `[${converted.map((items) => items.join(",")).join(";")}]`;
}

function node(tag, children = []) {
  return { tag, children };
}

function leaf(tag, value) {
  return { tag, children: [String(value)] };
}

function symbolNode(name) {
  if (name === "E") return leaf("mi", "e");
  if (GREEK[name]) return leaf("mi", GREEK[name]);
  const underscore = name.indexOf("_");
  if (underscore > 0 && underscore < name.length - 1) {
    const base = symbolNode(name.slice(0, underscore));
    const subscript = leaf(/^\d+$/.test(name.slice(underscore + 1)) ? "mn" : "mi", name.slice(underscore + 1));
    return node("msub", [base, subscript]);
  }
  return leaf("mi", name);
}

function astToMathML(ast) {
  switch (ast.type) {
    case "number": return leaf("mn", ast.value);
    case "symbol": return symbolNode(ast.name);
    case "group": return node("mrow", [leaf("mo", "("), astToMathML(ast.value), leaf("mo", ")")]);
    case "unary": return node("mrow", [leaf("mo", ast.operator === "-" ? "−" : "+"), astToMathML(ast.value)]);
    case "binary": {
      if (ast.operator === "/") return node("mfrac", [astToMathML(ast.left), astToMathML(ast.right)]);
      if (ast.operator === "^") return node("msup", [astToMathML(ast.left), astToMathML(ast.right)]);
      const operator = ast.operator === "*" ? "×" : ast.operator === "@" ? "·" : ({ "<=" : "≤", ">=" : "≥", "==": "=", "!=": "≠" }[ast.operator] ?? ast.operator);
      return node("mrow", [astToMathML(ast.left), leaf("mo", operator), astToMathML(ast.right)]);
    }
    case "call": {
      if (ast.name === "dot") return node("mrow", [astToMathML(ast.args[0]), leaf("mo", "·"), astToMathML(ast.args[1])]);
      if (ast.name === "norm") return node("mrow", [leaf("mo", "‖"), astToMathML(ast.args[0]), leaf("mo", "‖")]);
      if (ast.name === "factorial") return node("mrow", [astToMathML(ast.args[0]), leaf("mo", "!")]);
      if (ast.name === "floor" || ast.name === "ceil") {
        const delimiter = ast.name === "floor" ? ["⌊", "⌋"] : ["⌈", "⌉"];
        return node("mrow", [leaf("mo", delimiter[0]), astToMathML(ast.args[0]), leaf("mo", delimiter[1])]);
      }
      if (ast.name === "abs") return node("mrow", [leaf("mo", "|"), astToMathML(ast.args[0]), leaf("mo", "|")]);
      if (ast.name === "sqrt") return node("msqrt", [astToMathML(ast.args[0])]);
      if (ast.name === "nthroot") return node("mroot", [astToMathML(ast.args[0]), astToMathML(ast.args[1])]);
      return node("mrow", [leaf("mi", ast.name), node("mfenced", ast.args.flatMap((arg, index) => index ? [leaf("mo", ","), astToMathML(arg)] : [astToMathML(arg)]))]);
    }
    case "sum":
    case "product": return node("mrow", [
      node("munderover", [leaf("mo", ast.type === "sum" ? "∑" : "∏"), node("mrow", [astToMathML(ast.variable), leaf("mo", "="), astToMathML(ast.lower)]), astToMathML(ast.upper)]),
      astToMathML(ast.body),
    ]);
    case "matrix": return node("mrow", [leaf("mo", "["), node("mtable", ast.rows.map((row, r) => node("mtr", row.map((entry, c) => node("mtd", [astToMathML(entry)]))))), leaf("mo", "]")]);
    case "index": return node("msub", [astToMathML(ast.target), node("mrow", ast.indices.flatMap((index, position) => position ? [leaf("mo", ","), astToMathML(index)] : [astToMathML(index)]))]);
    default: return null;
  }
}

export function parseExpressionTree(source) {
  source = source.trim();
  if (!source || source.length > 2_000) return null;
  const tokens = tokenize(source);
  if (!tokens?.length) return null;
  let cursor = 0;
  const peek = (value) => tokens[cursor]?.value === value;
  const consume = (value) => {
    if (!peek(value)) throw new Error("Unexpected token");
    cursor += 1;
  };

  function primary() {
    const token = tokens[cursor];
    if (!token) throw new Error("Missing value");
    if (token.type === "number") {
      cursor += 1;
      return { type: "number", value: token.value };
    }
    if (token.type === "name") {
      cursor += 1;
      if (peek("(")) {
        const arity = FUNCTIONS.get(token.value);
        consume("(");
        if (token.value === "sum" || token.value === "product") {
          if (tokens[cursor]?.type === "name" && tokens[cursor + 1]?.value === "=") {
            const variable = { type: "symbol", name: tokens[cursor++].value };
            consume("=");
            const lower = expression();
            consume("->");
            const upper = expression();
            consume(",");
            const body = expression();
            consume(")");
            if (token.value === "product") throw new Error("Product limits use subscript and superscript notation");
            return { type: "sum", body, variable, lower, upper };
          }
          const args = [expression()];
          while (peek(",")) {
            consume(",");
            args.push(expression());
          }
          consume(")");
          if (arity !== undefined && arity !== null && args.length !== arity) throw new Error("Incorrect number of function arguments");
          if (args[1]?.type !== "symbol") throw new Error("Product or summation index must be a variable");
          return { type: token.value === "sum" ? "sum" : "product", body: args[0], variable: args[1], lower: args[2], upper: args[3] };
        }
        const args = [expression()];
        while (peek(",")) {
          consume(",");
          args.push(expression());
        }
        consume(")");
        if (arity !== undefined && arity !== null && args.length !== arity) throw new Error("Incorrect number of function arguments");
        if (token.value === "piecewise" && (args.length < 3 || args.length % 2 === 0)) throw new Error("Piecewise expressions require alternating values and conditions followed by a default value");
        return { type: "call", name: token.value, args };
      }
      let value = { type: "symbol", name: token.value };
      if (peek("[")) {
        consume("[");
        const indices = [expression()];
        while (peek(",")) { consume(","); indices.push(expression()); }
        consume("]");
        if (indices.length > 2) throw new Error("Matrix access accepts one or two indices");
        value = { type: "index", target: value, indices };
      }
      return value;
    }
    if (peek("[")) {
      consume("[");
      const rows = [];
      while (true) {
        const row = [expression()];
        while (peek(",")) { consume(","); row.push(expression()); }
        rows.push(row);
        if (!peek(";")) break;
        consume(";");
      }
      consume("]");
      if (rows.some((row) => row.length !== rows[0].length)) throw new Error("Matrix rows must have the same number of entries");
      return { type: "matrix", rows };
    }
    if (peek("(")) {
      consume("(");
      const value = expression();
      consume(")");
      return { type: "group", value };
    }
    throw new Error("Expected a value");
  }

  function power() {
    let left = primary();
    if (peek("!")) {
      consume("!");
      left = { type: "call", name: "factorial", args: [left] };
      if (peek("!")) throw new Error("Double factorial is not supported");
    }
    if (peek("^")) {
      consume("^");
      const right = unary();
      const exponent = right.type === "group" ? right.value : right;
      left = exponent.type === "symbol" && exponent.name === "T"
        ? { type: "call", name: "transpose", args: [left] }
        : { type: "binary", operator: "^", left, right };
    }
    return left;
  }

  function unary() {
    if (peek("+") || peek("-")) {
      const operator = tokens[cursor++].value;
      return { type: "unary", operator, value: unary() };
    }
    return power();
  }

  function product() {
    let left = unary();
    while (peek("*") || peek("/") || peek("@") || startsPrimary(tokens[cursor])) {
      const implicit = !peek("*") && !peek("/") && !peek("@");
      const operator = implicit ? "*" : tokens[cursor++].value;
      left = { type: "binary", operator, left, right: unary() };
    }
    return left;
  }

  function expression() {
    let left = product();
    while (peek("+") || peek("-")) {
      const operator = tokens[cursor++].value;
      left = { type: "binary", operator, left, right: product() };
    }
    if (["<", ">", "<=", ">=", "==", "!=", "="].includes(tokens[cursor]?.value)) {
      const operator = tokens[cursor++].value;
      left = { type: "binary", operator: operator === "=" ? "==" : operator, left, right: product() };
      if (["<", ">", "<=", ">=", "==", "!=", "="].includes(tokens[cursor]?.value)) throw new Error("Only one comparison is supported at a time");
    }
    return left;
  }

  try {
    const tree = expression();
    return cursor === tokens.length ? tree : null;
  } catch {
    return null;
  }
}

function startsPrimary(token) {
  return token?.type === "number" || token?.type === "name" || token?.value === "(" || token?.value === "[";
}

export function latexToExpression(latex) {
  if (typeof latex !== "string" || latex.length > 8_000) return null;
  const source = convertLatex(latex.trim());
  if (source === null) return null;
  const equals = topLevelEquals(source);
  if (equals >= 0) {
    const normalized = source.slice(0, equals) + "=" + source.slice(equals + 1);
    const sourceEquals = topLevelEquals(normalized);
    const left = normalized.slice(0, sourceEquals).trim();
    const right = normalized.slice(sourceEquals + 1).trim();
    const parsedRightTree = parseExpressionTree(right);
    const rightTree = parsedRightTree && resolveLegacyScalarDots(parsedRightTree);
    if (!rightTree) return null;
    const implicitProduct = /(?:\d\s*[A-Za-z]|\d\s*\(|\)\s*(?:\(|[A-Za-z])|[A-Za-z][A-Za-z0-9_]*\s*[A-Za-z][A-Za-z0-9_]*\s*\()/.test(right);
    return containsFactorial(rightTree) || implicitProduct || containsDotProduct(rightTree) ? `${left}=${astToEngine(rightTree)}` : source;
  }
  const parsedTree = parseExpressionTree(source);
  const tree = parsedTree && resolveLegacyScalarDots(parsedTree);
  const implicitProduct = /(?:\d\s*[A-Za-z]|\d\s*\(|\)\s*(?:\(|[A-Za-z])|[A-Za-z][A-Za-z0-9_]*\s*[A-Za-z][A-Za-z0-9_]*\s*\()/.test(source);
  return tree ? (containsFactorial(tree) || implicitProduct || containsDotProduct(tree) ? astToEngine(tree) : source) : null;
}

function resolveLegacyScalarDots(ast) {
  if (ast.type === "binary") {
    const left = resolveLegacyScalarDots(ast.left);
    const right = resolveLegacyScalarDots(ast.right);
    const aggregate = (value) => value.type === "sum" || value.type === "product"
      || (value.type === "group" && aggregate(value.value));
    const scalarSide = definitelyScalar(left) || definitelyScalar(right) || aggregate(left) || aggregate(right);
    const twoNumbers = left.type === "number" && right.type === "number";
    // Preserve MathLive's pre-existing scalar-times-scalar notation where an
    // operand is unambiguously scalar; explicit dot(a,b) remains strict.
    return { ...ast, operator: ast.operator === "@" && scalarSide && !twoNumbers ? "*" : ast.operator, left, right };
  }
  if (ast.type === "group" || ast.type === "unary") return { ...ast, value: resolveLegacyScalarDots(ast.value) };
  if (ast.type === "call") return { ...ast, args: ast.args.map(resolveLegacyScalarDots) };
  if (ast.type === "sum" || ast.type === "product") return { ...ast, body: resolveLegacyScalarDots(ast.body) };
  return ast;
}

function definitelyScalar(ast) {
  if (ast.type === "number") return true;
  if (ast.type === "symbol") return ["pi", "E", "i", "I", "infinity", "Infinity", "inf"].includes(ast.name);
  if (ast.type === "group" || ast.type === "unary") return definitelyScalar(ast.value);
  if (ast.type === "binary") return definitelyScalar(ast.left) && definitelyScalar(ast.right);
  if (ast.type === "sum" || ast.type === "product") return true;
  if (ast.type === "call") return !["dot", "cross", "transpose", "inverse", "normalize", "entry"].includes(ast.name);
  return false;
}

function containsDotProduct(ast) {
  if (ast.type === "binary") return ast.operator === "@" || containsDotProduct(ast.left) || containsDotProduct(ast.right);
  if (ast.type === "unary" || ast.type === "group") return containsDotProduct(ast.value);
  if (ast.type === "call") return ast.args.some(containsDotProduct);
  if (ast.type === "sum" || ast.type === "product") return containsDotProduct(ast.body) || containsDotProduct(ast.lower) || containsDotProduct(ast.upper);
  return false;
}

function containsFactorial(ast) {
  if (ast.type === "call" && ast.name === "factorial") return true;
  if (ast.type === "binary") return containsFactorial(ast.left) || containsFactorial(ast.right);
  if (ast.type === "unary" || ast.type === "group") return containsFactorial(ast.value);
  if (ast.type === "call") return ast.args.some(containsFactorial);
  if (ast.type === "sum" || ast.type === "product") return containsFactorial(ast.body) || containsFactorial(ast.lower) || containsFactorial(ast.upper);
  return false;
}

function astToEngine(ast) {
  switch (ast.type) {
    case "number": return ast.value;
    case "symbol": return ast.name;
    case "group": return `(${astToEngine(ast.value)})`;
    case "unary": return `${ast.operator}${astToEngine(ast.value)}`;
    case "binary": return ast.operator === "@"
      ? `dot(${astToEngine(ast.left)},${astToEngine(ast.right)})`
      : `${astToEngine(ast.left)}${ast.operator}${astToEngine(ast.right)}`;
    case "sum":
    case "product": return `${ast.type === "sum" ? "sum" : "product"}(${astToEngine(ast.body)},${ast.variable.name},${astToEngine(ast.lower)},${astToEngine(ast.upper)})`;
    case "call": return `${ast.name}(${ast.args.map(astToEngine).join(",")})`;
    case "matrix": return `[${ast.rows.map((row) => row.map(astToEngine).join(",")).join(";")}]`;
    case "index": return `${astToEngine(ast.target)}[${ast.indices.map(astToEngine).join(",")}]`;
    default: return "";
  }
}

export function expressionToLatex(source) {
  const tree = parseExpressionTree(source);
  if (!tree) return "";
  const greek = Object.fromEntries(Object.keys(GREEK).filter((name) => name !== "Infinity" && name !== "inf")
    .map((name) => [name, `\\${name === "infinity" ? "infty" : name}`]));
  function emit(ast) {
    switch (ast.type) {
      case "number": return ast.value;
      case "symbol": {
        if (greek[ast.name]) return greek[ast.name];
        const match = /^([A-Za-z][A-Za-z0-9]*?)_([A-Za-z0-9]+)$/.exec(ast.name);
        return match ? `${emit({ type: "symbol", name: match[1] })}_{${match[2]}}` : ast.name;
      }
      case "group": return `\\left(${emit(ast.value)}\\right)`;
      case "unary": return `${ast.operator}${emit(ast.value)}`;
      case "binary": {
        if (ast.operator === "/") return `\\frac{${emit(ast.left)}}{${emit(ast.right)}}`;
        if (ast.operator === "^") return `${emit(ast.left)}^{${emit(ast.right)}}`;
        const operator = { "*": "\\times ", "@": "\\cdot ", "==": "=", "!=": "\\ne ", "<=": "\\le ", ">=": "\\ge " }[ast.operator] ?? ast.operator;
        return `${emit(ast.left)}${operator}${emit(ast.right)}`;
      }
      case "call": {
        if (ast.name === "dot") return `${emit(ast.args[0])}\\cdot ${emit(ast.args[1])}`;
        if (ast.name === "norm") return `\\lVert ${emit(ast.args[0])} \\rVert`;
        if (ast.name === "factorial") {
          const argument = ast.args[0];
          const rendered = emit(argument);
          return `${argument.type === "binary" || argument.type === "unary" ? `\\left(${rendered}\\right)` : rendered}!`;
        }
        if (ast.name === "floor") return `\\lfloor ${emit(ast.args[0])} \\rfloor`;
        if (ast.name === "ceil") return `\\lceil ${emit(ast.args[0])} \\rceil`;
      if (ast.name === "abs") return `\\left|${emit(ast.args[0])}\\right|`;
        if (ast.name === "transpose") return `${emit(ast.args[0])}^{T}`;
        if (ast.name === "sqrt") return `\\sqrt{${emit(ast.args[0])}}`;
        if (ast.name === "nthroot") return `\\sqrt[${emit(ast.args[1])}]{${emit(ast.args[0])}}`;
        const aliases = { asin: "arcsin", acos: "arccos", atan: "arctan" };
        const name = FUNCTIONS.has(ast.name) ? `\\${aliases[ast.name] ?? ast.name}` : ast.name;
        return `${name}\\left(${ast.args.map(emit).join(",")}\\right)`;
      }
      case "sum": return `\\sum_{${emit(ast.variable)}=${emit(ast.lower)}}^{${emit(ast.upper)}}${emit(ast.body)}`;
      case "product": return `\\prod_{${emit(ast.variable)}=${emit(ast.lower)}}^{${emit(ast.upper)}}${emit(ast.body)}`;
      case "matrix": return `\\begin{bmatrix}${ast.rows.map((row) => row.map(emit).join(" & ")).join(" \\\\ ")}\\end{bmatrix}`;
      case "index": return `${emit(ast.target)}[${ast.indices.map(emit).join(",")}]`;
      default: return "";
    }
  }
  return emit(tree);
}

export function sourceToMathLiveLatex(source) {
  const definition = topLevelEquals(source);
  if (definition >= 0) {
    const left = source.slice(0, definition).trim().replace(/\\left|\\right/g, "");
    const right = source.slice(definition + 1).trim();
    const validLeft = /^[A-Za-z_]\w*$/.test(left) || /^[A-Za-z_]\w*\s*\(\s*[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*\s*\)$/.test(left);
    const normalizedRight = latexToExpression(right);
    if (validLeft && normalizedRight !== null) return `${expressionToLatex(left)}=${expressionToLatex(normalizedRight)}`;
  }
  const expression = latexToExpression(source);
  return expression === null ? source : expressionToLatex(expression);
}

export function compileMath(source) {
  const equals = topLevelEquals(source);
  const sideTree = (side) => {
    const expression = side.includes("\\") || side.includes("|") || side.includes("‖") ? latexToExpression(side) : side;
    return expression === null ? null : parseExpressionTree(expression);
  };
  if (equals >= 0) {
    const left = sideTree(source.slice(0, equals).trim());
    const right = sideTree(source.slice(equals + 1).trim());
    return left && right ? node("math", [node("mrow", [astToMathML(left), leaf("mo", "="), astToMathML(right)])]) : null;
  }
  const tree = sideTree(source);
  return tree ? node("math", [astToMathML(tree)]) : null;
}
