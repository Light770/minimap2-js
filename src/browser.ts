import { Aligner, registerBackendResolver } from "./aligner.js";
import { getWasmBackend } from "./backend/wasm.js";
import { getWasmWorkerBackend } from "./backend/wasm-worker.js";
import { inspectIndexBytes } from "./index-inspect.js";
import { align, buildIndex } from "./workflows.js";
import type {
  AlignerOptions,
  BackendInfo,
  BackendPreference,
  IndexInfo,
  QueryInput,
  ReferenceInput,
} from "./types.js";

function canUseWebWorker(): boolean {
  return (
    typeof Worker !== "undefined" &&
    typeof window !== "undefined" &&
    typeof document !== "undefined"
  );
}

export function resolveBrowserBackend(preference: BackendPreference = "auto") {
  if (preference === "native") {
    throw new Error("Native N-API backend is not available in browser environments.");
  }
  if (preference === "wasm") return getWasmBackend();
  if (preference === "wasm-worker" || (preference === "auto" && canUseWebWorker())) {
    return getWasmWorkerBackend();
  }
  return getWasmBackend();
}

registerBackendResolver(resolveBrowserBackend);

export async function getBackendInfo(
  preference: BackendPreference = "auto"
): Promise<BackendInfo> {
  const engine = resolveBrowserBackend(preference);
  const info = await engine.getInfo();
  return {
    backend: engine.name,
    ...info,
  };
}

export async function inspectIndex(source: Uint8Array | ArrayBuffer | Blob): Promise<IndexInfo> {
  if (typeof Blob !== "undefined" && source instanceof Blob) {
    const slice = source.slice(0, 4 * 1024 * 1024);
    const bytes = new Uint8Array(await slice.arrayBuffer());
    return inspectIndexBytes(bytes);
  }
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source as ArrayBuffer);
  return inspectIndexBytes(bytes);
}

export { Aligner };
export { Alignment, formatSamHeader, parseCigarString } from "./format.js";
export { revcomp, parseFastx, formatFasta } from "./fastx.js";
export { inspectIndexBytes } from "./index-inspect.js";
export { normalizeOptions, fromCliFlags, MM_F, MM_I, VALID_PRESETS } from "./options.js";

export async function alignInBrowser(
  reference: ReferenceInput,
  query: QueryInput,
  options: AlignerOptions = {}
) {
  return align(reference, query, options, resolveBrowserBackend);
}

export { alignInBrowser as align };
export async function buildIndexBytes(
  reference: ReferenceInput,
  options: AlignerOptions = {}
): Promise<Uint8Array> {
  const res = await buildIndex(reference, null, options, resolveBrowserBackend);
  if (!(res instanceof Uint8Array)) {
    throw new Error("Expected Uint8Array from buildIndexBytes");
  }
  return res;
}

export type * from "./types.js";
