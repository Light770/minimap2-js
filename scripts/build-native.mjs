import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const jsRoot = resolve(__dirname, "..");

function findNodeGypJs() {
  const candidates = [
    join(jsRoot, "node_modules", "node-gyp", "bin", "node-gyp.js"),
    join(dirname(process.execPath), "node_modules", "npm", "node_modules", "node-gyp", "bin", "node-gyp.js"),
    "/usr/local/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js",
    "/usr/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js",
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

const nodeGypJs = findNodeGypJs();
if (!nodeGypJs) {
  console.error("Could not locate node-gyp.js. Install node-gyp or ensure npm's bundled node-gyp is available.");
  process.exit(1);
}

const nativeDir = join(jsRoot, "native");
console.log(`Building native N-API addon using: ${nodeGypJs}`);
const res = spawnSync(process.execPath, [nodeGypJs, "rebuild"], {
  cwd: nativeDir,
  stdio: "inherit",
});

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

const built = join(nativeDir, "build", "Release", "minimap2_napi.node");
if (!existsSync(built)) {
  console.error(`Expected build output missing: ${built}`);
  process.exit(1);
}

const prebuildDir = join(jsRoot, "prebuilds", `${process.platform}-${process.arch}`);
mkdirSync(prebuildDir, { recursive: true });
const staged = join(prebuildDir, "minimap2_napi.node");
copyFileSync(built, staged);
console.log(`Staged native binary: ${staged}`);

