import { MM_I } from "./options.js";
import type { IndexInfo } from "./types.js";

const MMI_MAGIC = "MMI\x02";

/**
 * Parse a minimap2 .mmi binary index header from a Uint8Array prefix without
 * loading the full hash tables into memory.
 */
export function inspectIndexBytes(bytes: Uint8Array): IndexInfo {
  if (bytes.byteLength < 24) {
    throw new Error(`Invalid .mmi index: expected at least 24 bytes, got ${bytes.byteLength}`);
  }
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== MMI_MAGIC) {
    throw new Error(`Invalid .mmi magic header "${magic}" (expected "MMI\\2")`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = view.getUint32(4, true);
  const k = view.getUint32(8, true);
  const bucketBits = view.getUint32(12, true);
  const contigCount = view.getUint32(16, true);
  const flag = view.getUint32(20, true);

  let offset = 24;
  const decoder = new TextDecoder("utf-8");
  const contigs: Array<{ name: string; length: number }> = [];

  for (let i = 0; i < contigCount; i++) {
    if (offset >= bytes.byteLength) break;
    const nameLen = bytes[offset];
    offset += 1;
    if (offset + nameLen + 4 > bytes.byteLength) break;
    const name = nameLen > 0 ? decoder.decode(bytes.subarray(offset, offset + nameLen)) : "";
    offset += nameLen;
    const length = view.getUint32(offset, true);
    offset += 4;
    contigs.push({ name, length });
  }

  return {
    magic: "MMI\\2",
    w,
    k,
    bucketBits,
    contigCount,
    flag,
    isHpc: (flag & MM_I.HPC) !== 0,
    hasSeq: (flag & MM_I.NO_SEQ) === 0,
    hasNames: (flag & MM_I.NO_NAME) === 0,
    contigs,
  };
}

