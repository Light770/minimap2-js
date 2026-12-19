import type { BackendInfo, BackendPreference } from "../types.js";
import type { BackendEngine } from "./interface.js";
import { getNativeBackend } from "./native.js";
import { getWasmBackend } from "./wasm.js";
import { getWasmWorkerBackend } from "./wasm-worker.js";

function isBrowserLike(): boolean {
  return typeof process === "undefined" || !process.versions?.node;
}

function canUseWebWorker(): boolean {
  return (
    typeof Worker !== "undefined" &&
    typeof window !== "undefined" &&
    typeof document !== "undefined"
  );
}

/**
 * Smart backend router:
 * - Browser: prefers "wasm-worker" (non-blocking UI) if Worker is available, else "wasm".
 * - Node.js: prefers "native" (64-bit RAM, pthreads, SSE4.1/NEON), falls back to "wasm".
 */
export function resolveBackend(preference: BackendPreference = "auto"): BackendEngine {
  if (preference === "native") {
    const nat = getNativeBackend();
    if (!nat) {
      throw new Error(
        `Native backend requested (backend: "native"), but minimap2_napi.node could not be loaded for ${
          typeof process !== "undefined" ? `${process.platform}-${process.arch}` : "this runtime"
        }.`
      );
    }
    return nat;
  }

  if (preference === "wasm") {
    return getWasmBackend();
  }

  if (preference === "wasm-worker") {
    if (!canUseWebWorker()) {
      return getWasmBackend();
    }
    return getWasmWorkerBackend();
  }

  // "auto"
  if (!isBrowserLike()) {
    const nat = getNativeBackend();
    if (nat) return nat;
    return getWasmBackend();
  }

  if (canUseWebWorker()) {
    return getWasmWorkerBackend();
  }
  return getWasmBackend();
}

export async function getBackendInfo(
  preference: BackendPreference = "auto"
): Promise<BackendInfo> {
  const engine = resolveBackend(preference);
  const info = await engine.getInfo();
  return {
    backend: engine.name,
    ...info,
  };
}

