# Backends, Smart Switching & Performance

`minimap2-js` ships two complementary execution engines behind a single TypeScript API:

| Backend | Runtime | Speed & Threading | Memory Model |
| :--- | :--- | :--- | :--- |
| **`native`** | Node.js (N-API) | Full C speed, SSE4.1 / ARM NEON SIMD, multi-threaded (`threads: N`) | Full 64-bit host RAM (handles multi-GB human `.mmi` indexes) |
| **`wasm`** | Browser / Node.js / Edge | Emscripten WASM with `-msimd128` SIMD, single-threaded (no COOP/COEP headers needed) | 32-bit WASM linear memory (up to 2 GB) with auto-chunking |
| **`wasm-worker`** | Browser main thread | Same SIMD WASM engine running off-thread in a Web Worker | Same 32-bit WASM heap, non-blocking UI |

---

## Smart Switching (`backend: "auto"`)

When `backend` is `"auto"` (the default):
1. **Browser / Web Worker / Edge (`"browser"` export):**
   - Resolves to `minimap2-js/browser` with zero `node:*` imports.
   - Picks `"wasm-worker"` if `Worker` + `window` + `document` exist, otherwise `"wasm"`.
2. **Node.js (`"node"` export):**
   - Probes in order: `@minimap2-js/native-<platform>-<arch>` → `prebuilds/<platform>-<arch>/minimap2_napi.node` → `build/Release/minimap2_napi.node`.
   - If loadable, runs on `"native"`.
   - If no native binary is available for the host OS/arch, falls back automatically to `"wasm"`.

You can override this anytime with `backend: "native"`, `backend: "wasm"`, or `backend: "wasm-worker"`, and inspect the active backend with `getBackendInfo()`.

---

## Large-Genome Guardrails in WASM

32-bit WebAssembly has a 2 GB linear memory ceiling. To keep large references working reliably in WASM:
1. **Automatic `batchSize` chunking:** In WASM, `batchSize` is automatically capped at `250_000_000` (250M bp) unless you specify a smaller value, so large FASTA files split into multi-part chunks cleanly.
2. **Oversized `.mmi` protection:** Prebuilt `.mmi` files larger than `1200 MB` are rejected upfront with an actionable error telling you to use `backend: "native"` in Node.js or pass the FASTA file so WASM can chunk it.

---

## Native Prebuilds & CI

The package currently includes prebuilt `win32-x64` native bindings plus the universal WASM binary. Additional platform binaries (`linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`, `win32-x64`) can be built and published as `@minimap2-js/native-<os>-<arch>` optional packages using [ci/release-prebuilds.yml](../ci/release-prebuilds.yml) and `node scripts/stage-prebuild.mjs`.

