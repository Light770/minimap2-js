import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("../node_modules/typescript/lib/typescript.js");

const __dirname = dirname(fileURLToPath(import.meta.url));
const jsRoot = resolve(__dirname, "..");
const srcDir = join(jsRoot, "src");
const outDir = join(jsRoot, "dist", "cjs");

function walk(dir, list = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, list);
    else if (full.endsWith(".ts") && !full.endsWith(".d.ts")) list.push(full);
  }
  return list;
}

const files = walk(srcDir);
for (const file of files) {
  let code = readFileSync(file, "utf8");
  // Rewrite ESM import.meta.url for CommonJS
  code = code.replace(
    /import\.meta\.url/g,
    'require("node:url").pathToFileURL(__filename).href'
  );
  const res = ts.transpileModule(code, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      esModuleInterop: true,
      sourceMap: false,
      strict: true,
    },
  });
  const rel = file.slice(srcDir.length + 1).replace(/\.ts$/, ".js");
  const outFile = join(outDir, rel);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, res.outputText, "utf8");
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "package.json"), JSON.stringify({ type: "commonjs" }, null, 2) + "\n");
console.log(`Built ${files.length} CJS modules into dist/cjs/`);

