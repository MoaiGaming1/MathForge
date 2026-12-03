import { existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const localPython = resolve(root, windows ? ".venv/Scripts/python.exe" : ".venv/bin/python");
const python = existsSync(localPython) ? localPython : (windows ? "python" : "python3");
const jsTests = readdirSync(resolve(root, "tests"))
  .filter((file) => file.endsWith(".test.js"))
  .map((file) => resolve(root, "tests", file));

const stages = [
  { name: "JavaScript tests", command: process.execPath, args: ["--test", ...jsTests] },
  { name: "Python tests", command: python, args: ["-m", "pytest", "engine/tests"], env: { PYTHONPATH: resolve(root, "engine") } },
  { name: "Rust tests", command: "cargo", args: ["test", "--manifest-path", "src-tauri/Cargo.toml"] },
  { name: "Production build", command: windows ? "npm.cmd" : "npm", args: ["run", "build"], shell: windows },
];

for (const stage of stages) {
  console.log(`\n=== ${stage.name} ===`);
  const result = spawnSync(stage.command, stage.args, {
    cwd: root,
    env: { ...process.env, ...stage.env },
    stdio: "inherit",
    shell: stage.shell ?? false,
  });
  if (result.error) {
    console.error(`${stage.name} could not start: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`${stage.name} failed${result.status === null ? "" : ` (exit ${result.status})`}.`);
    process.exit(result.status || 1);
  }
  console.log(`${stage.name} passed.`);
}

console.log("\nAll MathForge checks passed.");
