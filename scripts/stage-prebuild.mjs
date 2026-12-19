import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const jsRoot = resolve(__dirname, "..");

const platform = process.argv[2] || process.platform;
const arch = process.argv[3] || process.arch;

const rootPkg = JSON.parse(readFileSync(join(jsRoot, "package.json"), "utf8"));
const binaryPath = join(jsRoot, "prebuilds", `${platform}-${arch}`, "minimap2_napi.node");

if (!existsSync(binaryPath)) {
  console.error(`Prebuilt binary not found: ${binaryPath}`);
  process.exit(1);
}

const pkgName = `@minimap2-js/native-${platform}-${arch}`;
const outDir = join(jsRoot, "dist", "native-pkg", `${platform}-${arch}`);
mkdirSync(outDir, { recursive: true });
copyFileSync(binaryPath, join(outDir, "minimap2_napi.node"));

const pkgJson = {
  name: pkgName,
  version: rootPkg.version,
  description: `Prebuilt native minimap2-js N-API binary for ${platform}-${arch}`,
  license: rootPkg.license,
  main: "minimap2_napi.node",
  files: ["minimap2_napi.node"],
  os: [platform],
  cpu: [arch],
};

writeFileSync(join(outDir, "package.json"), JSON.stringify(pkgJson, null, 2) + "\n");
console.log(`Staged optional platform package ${pkgName} at ${outDir}`);

