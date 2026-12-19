import { openSync, readSync, closeSync } from "node:fs";
import { Aligner, registerBackendResolver } from "./aligner.js";
import { installNodeHooks } from "./backend/node-hooks.js";
import { resolveBackend, getBackendInfo } from "./backend/router.js";
import { inspectIndexBytes } from "./index-inspect.js";
import type { IndexInfo } from "./types.js";

installNodeHooks();
registerBackendResolver(resolveBackend);

export { Aligner };
export { Alignment, formatSamHeader, parseCigarString, formatCigarString } from "./format.js";
export { revcomp, parseFastx, formatFasta } from "./fastx.js";
export { inspectIndexBytes } from "./index-inspect.js";
export {
  normalizeOptions,
  fromCliFlags,
  parseSizeNumber,
  splitUint64,
  MM_F,
  MM_I,
  VALID_PRESETS,
} from "./options.js";
export { resolveBackend, getBackendInfo } from "./backend/router.js";
export {
  align,
  alignFiles,
  buildIndex,
  overlap,
  selfAlign,
  alignSpliceTwoPass,
} from "./workflows.js";
export type * from "./types.js";

/**
 * Inspect a .mmi index file header (Node.js) or Uint8Array/ArrayBuffer without
 * loading the full hash tables into memory.
 */
export async function inspectIndex(source: string | Uint8Array | ArrayBuffer): Promise<IndexInfo> {
  if (typeof source === "string") {
    const fd = openSync(source, "r");
    try {
      // Read up to 4 MB header prefix (covers >200k contigs)
      const buf = Buffer.alloc(4 * 1024 * 1024);
      const n = readSync(fd, buf, 0, buf.length, 0);
      return inspectIndexBytes(buf.subarray(0, n));
    } finally {
      closeSync(fd);
    }
  }
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  return inspectIndexBytes(bytes);
}
