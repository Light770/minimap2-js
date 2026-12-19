import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const jsRoot = resolve(__dirname, "..");
const repoRoot = jsRoot;
const outDir = join(jsRoot, "dist", "wasm");
mkdirSync(outDir, { recursive: true });

const upstreamSources = [
  "vendor/minimap2/align.c",
  "vendor/minimap2/bseq.c",
  "vendor/minimap2/esterr.c",
  "vendor/minimap2/format.c",
  "vendor/minimap2/hit.c",
  "vendor/minimap2/index.c",
  "vendor/minimap2/jump.c",
  "vendor/minimap2/kalloc.c",
  "vendor/minimap2/lchain.c",
  "vendor/minimap2/map.c",
  "vendor/minimap2/misc.c",
  "vendor/minimap2/options.c",
  "vendor/minimap2/pe.c",
  "vendor/minimap2/sdust.c",
  "vendor/minimap2/seed.c",
  "vendor/minimap2/sketch.c",
  "vendor/minimap2/splitidx.c",
  "vendor/minimap2/ksw2_extd2_sse.c",
  "vendor/minimap2/ksw2_exts2_sse.c",
  "vendor/minimap2/ksw2_extz2_sse.c",
  "vendor/minimap2/ksw2_ll_sse.c",
];

const bridgeSources = [
  "native/compat/kthread_serial.c",
  "native/mm_bridge.c",
  "native/wasm_exports.c",
];

const exportedFunctions = [
  "_malloc",
  "_free",
  "_mmw_last_error",
  "_mmw_version",
  "_mmw_free",
  "_mmw_create_from_seqs_json",
  "_mmw_create_from_file_json",
  "_mmw_destroy",
  "_mmw_get_meta_json",
  "_mmw_get_contigs_json",
  "_mmw_get_seq",
  "_mmw_save_index",
  "_mmw_map_json",
  "_mmw_map_files_to_text",
  "_mmw_build_index_json",
].join(",");

const exportedRuntimeMethods = [
  "ccall",
  "cwrap",
  "FS",
  "NODEFS",
  "WORKERFS",
  "UTF8ToString",
  "stringToUTF8",
  "lengthBytesUTF8",
  "HEAPU8",
].join(",");

const emccArgs = [
  "-O3",
  "-Ivendor/minimap2",
  "-Inative",
  "-DHAVE_KALLOC",
  "-msimd128",
  "-msse4.1",
  "-Wno-unused-result",
  "-sUSE_ZLIB=1",
  "-sSTACK_SIZE=5242880",
  "-sINITIAL_MEMORY=33554432",
  "-sALLOW_MEMORY_GROWTH=1",
  "-sMAXIMUM_MEMORY=2147483648",
  "-sMODULARIZE=1",
  "-sEXPORT_ES6=1",
  "-sEXPORT_NAME=createMinimap2Module",
  "-sENVIRONMENT=web,webview,worker,node",
  "-sFILESYSTEM=1",
  "-lnodefs.js",
  "-lworkerfs.js",
  `-sEXPORTED_FUNCTIONS=${exportedFunctions}`,
  `-sEXPORTED_RUNTIME_METHODS=${exportedRuntimeMethods}`,
  ...upstreamSources,
  ...bridgeSources,
  "-o",
  "dist/wasm/minimap2.mjs",
];

function hasCmd(cmd) {
  const res = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return res.status === 0;
}

if (hasCmd("emcc")) {
  console.log("Building WASM using local emcc...");
  const res = spawnSync("emcc", emccArgs, { cwd: jsRoot, stdio: "inherit" });
  process.exit(res.status ?? 1);
}

// Try WSL ~/emsdk on Windows
if (process.platform === "win32" && hasCmd("wsl")) {
  const wslCheck = spawnSync("wsl", ["-d", "Debian", "bash", "-lc", "test -f ~/emsdk/emsdk_env.sh"], {
    stdio: "ignore",
  });
  if (wslCheck.status === 0) {
    console.log("Building WASM via WSL Debian (~/emsdk)...");
    const wslJsRoot = jsRoot.replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, "/");
    const quotedArgs = emccArgs.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ");
    const cmd = `source ~/emsdk/emsdk_env.sh >/dev/null 2>&1 && cd '${wslJsRoot}' && emcc ${quotedArgs}`;
    const res = spawnSync("wsl", ["-d", "Debian", "bash", "-lc", cmd], { stdio: "inherit" });
    if (res.status !== 0) {
      console.error("WASM build failed.");
      process.exit(res.status ?? 1);
    }
    if (!existsSync(join(outDir, "minimap2.mjs")) || !existsSync(join(outDir, "minimap2.wasm"))) {
      console.error("Expected WASM outputs missing in dist/wasm/");
      process.exit(1);
    }
    console.log("WASM build complete: dist/wasm/minimap2.mjs + minimap2.wasm");
    process.exit(0);
  }
}

console.log("Local emcc not found; building WASM via Docker (emscripten/emsdk:latest)...");
const mountPath = repoRoot.replace(/\\/g, "/");
const dockerArgs = [
  "run",
  "--rm",
  "-v",
  `${mountPath}:/src`,
  "-w",
  "/src",
  "emscripten/emsdk:latest",
  "emcc",
  ...emccArgs,
];

const res = spawnSync("docker", dockerArgs, { cwd: jsRoot, stdio: "inherit" });
if (res.status !== 0) {
  console.error("WASM build failed.");
  process.exit(res.status ?? 1);
}

if (!existsSync(join(outDir, "minimap2.mjs")) || !existsSync(join(outDir, "minimap2.wasm"))) {
  console.error("Expected WASM outputs missing in dist/wasm/");
  process.exit(1);
}
console.log("WASM build complete: dist/wasm/minimap2.mjs + minimap2.wasm");
