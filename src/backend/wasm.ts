import type {
  AlignmentData,
  ContigInfo,
  NormalizedBridgeOptions,
  OutputFormat,
  SequenceRecord,
} from "../types.js";
import type {
  AlignerMeta,
  BackendAlignerHandle,
  BackendEngine,
  MapCallParams,
} from "./interface.js";

/** Default 32-bit WASM batch cap (~250M bases) to keep large genomes inside 2 GB heap. */
export const DEFAULT_WASM_BATCH_SIZE = 250_000_000;
/** Default max single-file .mmi size (~1.2 GB) allowed in 32-bit WASM. */
export const DEFAULT_MAX_WASM_MMI_BYTES = 1_200 * 1024 * 1024;

export interface EmscriptenFS {
  mkdirTree(path: string): void;
  writeFile(path: string, data: Uint8Array | string): void;
  readFile(path: string, opts?: { encoding: "binary" }): Uint8Array;
  unlink(path: string): void;
  mount(type: unknown, opts: Record<string, unknown>, mountpoint: string): void;
  unmount(mountpoint: string): void;
  NODEFS?: unknown;
  WORKERFS?: unknown;
}

export interface MountedPath {
  virtualPath: string;
  cleanup: () => void;
}

export interface WasmNodeHooks {
  mountHostFile(mod: { FS: EmscriptenFS; NODEFS?: unknown }, hostPath: string, writable: boolean): MountedPath;
  checkMmiMemoryBudget(filePath: string, maxBytes: number): void;
}

let wasmNodeHooks: WasmNodeHooks | null = null;

export function registerWasmNodeHooks(hooks: WasmNodeHooks): void {
  wasmNodeHooks = hooks;
}

interface Minimap2WasmModule {
  FS: EmscriptenFS;
  NODEFS?: unknown;
  WORKERFS?: unknown;
  ccall(
    ident: string,
    returnType: string | null,
    argTypes: string[],
    args: unknown[]
  ): unknown;
  UTF8ToString(ptr: number): string;
  _mmw_free(ptr: number): void;
  _mmw_last_error(): number;
  _mmw_version(): number;
  _mmw_destroy(ptr: number): void;
}

let modulePromise: Promise<Minimap2WasmModule> | null = null;
let mountCounter = 0;

function isNodeRuntime(): boolean {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

const dynamicImport = new Function("u", "return import(u)") as (url: string) => Promise<unknown>;

async function loadWasmModule(): Promise<Minimap2WasmModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      const wasmJsUrl = new URL("../../wasm/minimap2.mjs", import.meta.url);
      const imported = (await dynamicImport(wasmJsUrl.href)) as {
        default: (opts?: Record<string, unknown>) => Promise<Minimap2WasmModule>;
      };
      return imported.default();
    })();
  }
  return modulePromise;
}

function readPtrStringAndFree(mod: Minimap2WasmModule, ptr: number): string {
  if (!ptr) return "";
  const str = mod.UTF8ToString(ptr);
  mod._mmw_free(ptr);
  return str;
}

function getLastError(mod: Minimap2WasmModule): string {
  const ptr = mod._mmw_last_error();
  return ptr ? mod.UTF8ToString(ptr) : "Unknown WASM error";
}

function applyWasmBatchGuardrail(opts: NormalizedBridgeOptions): NormalizedBridgeOptions {
  if (opts.batchSize > 0 && opts.batchSize <= DEFAULT_WASM_BATCH_SIZE) {
    return opts;
  }
  return {
    ...opts,
    batchSize:
      opts.batchSize > DEFAULT_WASM_BATCH_SIZE || opts.batchSize <= 0
        ? DEFAULT_WASM_BATCH_SIZE
        : opts.batchSize,
  };
}

function mountOptionFiles(
  mod: Minimap2WasmModule,
  opts: NormalizedBridgeOptions,
  mounts: MountedPath[]
): NormalizedBridgeOptions {
  const cloned = { ...opts };
  const keys = ["juncBed", "jumpBed", "pass1Bed", "spscFile", "altFile"] as const;
  for (const k of keys) {
    if (cloned[k]) {
      const m = mountHostFile(mod, cloned[k]);
      mounts.push(m);
      cloned[k] = m.virtualPath;
    }
  }
  if (cloned.splitPrefix) {
    const m = mountHostFile(mod, cloned.splitPrefix, true);
    mounts.push(m);
    cloned.splitPrefix = m.virtualPath;
  }
  return cloned;
}

function mountHostFile(
  mod: Minimap2WasmModule,
  hostPath: string,
  writable = false
): MountedPath {
  if (!wasmNodeHooks) {
    throw new Error(`File path "${hostPath}" cannot be mounted without Node.js host hooks`);
  }
  return wasmNodeHooks.mountHostFile(mod, hostPath, writable);
}

function checkMmiMemoryBudget(
  filePath: string,
  maxBytes = DEFAULT_MAX_WASM_MMI_BYTES
): void {
  if (wasmNodeHooks) {
    wasmNodeHooks.checkMmiMemoryBudget(filePath, maxBytes);
  }
}

class WasmHandle implements BackendAlignerHandle {
  readonly backend = "wasm" as const;
  private mod: Minimap2WasmModule;
  private ptr: number;
  private closed = false;
  private tempFiles: string[] = [];

  constructor(mod: Minimap2WasmModule, ptr: number, tempFiles: string[] = []) {
    this.mod = mod;
    this.ptr = ptr;
    this.tempFiles = tempFiles;
  }

  private ensureOpen(): void {
    if (this.closed || !this.ptr) {
      throw new Error("Aligner has been closed");
    }
  }

  getMeta(): AlignerMeta {
    this.ensureOpen();
    const ptr = this.mod.ccall("mmw_get_meta_json", "number", ["number"], [this.ptr]) as number;
    const json = readPtrStringAndFree(this.mod, ptr);
    return JSON.parse(json) as AlignerMeta;
  }

  getContigs(): ContigInfo[] {
    this.ensureOpen();
    const ptr = this.mod.ccall("mmw_get_contigs_json", "number", ["number"], [this.ptr]) as number;
    const json = readPtrStringAndFree(this.mod, ptr);
    return JSON.parse(json) as ContigInfo[];
  }

  getSequence(contig: string, start = 0, end = 0x7fffffff): string | null {
    this.ensureOpen();
    const ptr = this.mod.ccall(
      "mmw_get_seq",
      "number",
      ["number", "string", "number", "number"],
      [this.ptr, contig, start, end]
    ) as number;
    if (!ptr) return null;
    return readPtrStringAndFree(this.mod, ptr);
  }

  async map(params: MapCallParams): Promise<AlignmentData[]> {
    return this.mapSync(params);
  }

  mapSync(params: MapCallParams): AlignmentData[] {
    this.ensureOpen();
    const ptr = this.mod.ccall(
      "mmw_map_json",
      "number",
      [
        "number",
        "string",
        "string",
        "string",
        "string",
        "string",
        "number",
        "number",
        "number",
        "number",
        "number",
        "number",
        "number",
        "number",
      ],
      [
        this.ptr,
        params.qname,
        params.seq1,
        params.qual1 ?? "",
        params.seq2 ?? "",
        params.qual2 ?? "",
        params.csMode,
        params.dsMode,
        params.mdMode,
        params.pafLine,
        params.samLine,
        params.extraFlagsLo,
        params.extraFlagsHi,
        params.maxFragLen,
      ]
    ) as number;
    if (!ptr) {
      throw new Error(getLastError(this.mod));
    }
    const json = readPtrStringAndFree(this.mod, ptr);
    const parsed = JSON.parse(json) as AlignmentData[];
    for (const h of parsed) {
      h.cigarRaw = Uint32Array.from(h.cigarRaw);
    }
    return parsed;
  }

  async saveIndex(outPath: string): Promise<void> {
    this.ensureOpen();
    const mounted = await mountHostFile(this.mod, outPath, true);
    try {
      const rc = this.mod.ccall(
        "mmw_save_index",
        "number",
        ["number", "string"],
        [this.ptr, mounted.virtualPath]
      ) as number;
      if (rc < 0) throw new Error(getLastError(this.mod));
    } finally {
      mounted.cleanup();
    }
  }

  async exportIndexBytes(): Promise<Uint8Array> {
    this.ensureOpen();
    const tmp = `/mm2_export_${++mountCounter}.mmi`;
    try {
      const rc = this.mod.ccall(
        "mmw_save_index",
        "number",
        ["number", "string"],
        [this.ptr, tmp]
      ) as number;
      if (rc < 0) throw new Error(getLastError(this.mod));
      return new Uint8Array(this.mod.FS.readFile(tmp, { encoding: "binary" }));
    } finally {
      try {
        this.mod.FS.unlink(tmp);
      } catch {
        // ignore
      }
    }
  }

  async mapFiles(
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions | undefined,
    onLines?: (lines: string[]) => void
  ): Promise<void> {
    this.ensureOpen();
    const mounts: MountedPath[] = [];
    try {
      const q1 = queryPaths[0] ? await mountHostFile(this.mod, queryPaths[0]) : null;
      if (q1) mounts.push(q1);
      const q2 = queryPaths[1] ? await mountHostFile(this.mod, queryPaths[1]) : null;
      if (q2) mounts.push(q2);
      const outM = outputPath ? await mountHostFile(this.mod, outputPath, true) : null;
      if (outM) mounts.push(outM);

      const fmtCode = format === "sam" ? 1 : format === "junc" ? 2 : 0;
      const ptr = this.mod.ccall(
        "mmw_map_files_to_text",
        "number",
        ["number", "string", "string", "string", "number", "string", "string"],
        [
          this.ptr,
          "",
          q1 ? q1.virtualPath : "",
          q2 ? q2.virtualPath : "",
          fmtCode,
          outM ? outM.virtualPath : "",
          opts ? JSON.stringify(opts) : "",
        ]
      ) as number;
      if (!ptr) throw new Error(getLastError(this.mod));
      const text = readPtrStringAndFree(this.mod, ptr);
      if (onLines && text.length > 0) {
        const lines = text.split("\n");
        if (lines[lines.length - 1] === "") lines.pop();
        if (lines.length > 0) onLines(lines);
      }
    } finally {
      for (const m of mounts) m.cleanup();
    }
  }

  close(): void {
    if (!this.closed && this.ptr) {
      this.mod._mmw_destroy(this.ptr);
      this.ptr = 0;
    }
    this.closed = true;
    for (const f of this.tempFiles) {
      try {
        this.mod.FS.unlink(f);
      } catch {
        // ignore
      }
    }
    this.tempFiles = [];
  }
}

export class WasmBackendEngine implements BackendEngine {
  readonly name = "wasm" as const;

  async getInfo() {
    const mod = await loadWasmModule();
    const verPtr = mod._mmw_version();
    return {
      minimap2Version: verPtr ? mod.UTF8ToString(verPtr) : "2.31",
      simd: "wasm-simd128",
      threads: 1,
      memory64: false,
      platform: isNodeRuntime() ? process.platform : "browser",
      arch: "wasm32",
    };
  }

  async createFromSeqs(
    records: SequenceRecord[],
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    const mod = await loadWasmModule();
    const mounts: MountedPath[] = [];
    try {
      const guarded = mountOptionFiles(mod, applyWasmBatchGuardrail(opts), mounts);
      const minimal = records.map((r) => ({ name: r.name, seq: r.seq }));
      const ptr = mod.ccall(
        "mmw_create_from_seqs_json",
        "number",
        ["string", "string"],
        [JSON.stringify(minimal), JSON.stringify(guarded)]
      ) as number;
      if (!ptr) throw new Error(getLastError(mod));
      return new WasmHandle(mod, ptr);
    } finally {
      for (const m of mounts) m.cleanup();
    }
  }

  async createFromFile(
    refPath: string,
    idxOutPath: string | undefined,
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    checkMmiMemoryBudget(refPath);
    const mod = await loadWasmModule();
    const mounts: MountedPath[] = [];
    try {
      const guarded = mountOptionFiles(mod, applyWasmBatchGuardrail(opts), mounts);
      const refM = mountHostFile(mod, refPath);
      mounts.push(refM);
      const outM = idxOutPath ? mountHostFile(mod, idxOutPath, true) : null;
      if (outM) mounts.push(outM);
      const ptr = mod.ccall(
        "mmw_create_from_file_json",
        "number",
        ["string", "string", "string"],
        [refM.virtualPath, outM ? outM.virtualPath : "", JSON.stringify(guarded)]
      ) as number;
      if (!ptr) throw new Error(getLastError(mod));
      return new WasmHandle(mod, ptr);
    } finally {
      for (const m of mounts) m.cleanup();
    }
  }

  async createFromBytes(
    bytes: Uint8Array,
    filenameHint: string,
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    if (
      bytes.byteLength > DEFAULT_MAX_WASM_MMI_BYTES &&
      bytes[0] === 0x4d &&
      bytes[1] === 0x4d &&
      bytes[2] === 0x49 &&
      bytes[3] === 0x02
    ) {
      throw new Error(
        `Prebuilt .mmi buffer (${Math.round(bytes.byteLength / (1024 * 1024))} MB) exceeds 32-bit WASM safe heap limit.`
      );
    }
    const mod = await loadWasmModule();
    const guarded = applyWasmBatchGuardrail(opts);
    const vpath = `/mm2_mem_${++mountCounter}_${filenameHint.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    mod.FS.writeFile(vpath, bytes);
    const ptr = mod.ccall(
      "mmw_create_from_file_json",
      "number",
      ["string", "string", "string"],
      [vpath, "", JSON.stringify(guarded)]
    ) as number;
    if (!ptr) {
      try {
        mod.FS.unlink(vpath);
      } catch {
        // ignore
      }
      throw new Error(getLastError(mod));
    }
    return new WasmHandle(mod, ptr, [vpath]);
  }

  async mapFilesStandalone(
    refPath: string,
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions,
    onLines?: (lines: string[]) => void
  ): Promise<void> {
    checkMmiMemoryBudget(refPath);
    const mod = await loadWasmModule();
    const mounts: MountedPath[] = [];
    try {
      const guarded = mountOptionFiles(mod, applyWasmBatchGuardrail(opts), mounts);
      const refM = mountHostFile(mod, refPath);
      mounts.push(refM);
      const q1 = queryPaths[0] ? mountHostFile(mod, queryPaths[0]) : null;
      if (q1) mounts.push(q1);
      const q2 = queryPaths[1] ? mountHostFile(mod, queryPaths[1]) : null;
      if (q2) mounts.push(q2);
      const outM = outputPath ? mountHostFile(mod, outputPath, true) : null;
      if (outM) mounts.push(outM);

      const fmtCode = format === "sam" ? 1 : format === "junc" ? 2 : 0;
      const ptr = mod.ccall(
        "mmw_map_files_to_text",
        "number",
        ["number", "string", "string", "string", "number", "string", "string"],
        [
          0,
          refM.virtualPath,
          q1 ? q1.virtualPath : "",
          q2 ? q2.virtualPath : "",
          fmtCode,
          outM ? outM.virtualPath : "",
          JSON.stringify(guarded),
        ]
      ) as number;
      if (!ptr) throw new Error(getLastError(mod));
      const text = readPtrStringAndFree(mod, ptr);
      if (onLines && text.length > 0) {
        const lines = text.split("\n");
        if (lines[lines.length - 1] === "") lines.pop();
        if (lines.length > 0) onLines(lines);
      }
    } finally {
      for (const m of mounts) m.cleanup();
    }
  }

  async buildIndex(
    refPath: string,
    outPath: string,
    opts: NormalizedBridgeOptions
  ): Promise<void> {
    const mod = await loadWasmModule();
    const guarded = applyWasmBatchGuardrail(opts);
    const refM = mountHostFile(mod, refPath);
    const outM = mountHostFile(mod, outPath, true);
    try {
      const rc = mod.ccall(
        "mmw_build_index_json",
        "number",
        ["string", "string", "string"],
        [refM.virtualPath, outM.virtualPath, JSON.stringify(guarded)]
      ) as number;
      if (rc < 0) throw new Error(getLastError(mod));
    } finally {
      refM.cleanup();
      outM.cleanup();
    }
  }

  async buildIndexBytes(
    bytes: Uint8Array,
    filenameHint: string,
    opts: NormalizedBridgeOptions
  ): Promise<Uint8Array> {
    const mod = await loadWasmModule();
    const guarded = applyWasmBatchGuardrail(opts);
    const id = ++mountCounter;
    const inPath = `/mm2_in_${id}_${filenameHint.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const outPath = `/mm2_out_${id}.mmi`;
    mod.FS.writeFile(inPath, bytes);
    try {
      const rc = mod.ccall(
        "mmw_build_index_json",
        "number",
        ["string", "string", "string"],
        [inPath, outPath, JSON.stringify(guarded)]
      ) as number;
      if (rc < 0) throw new Error(getLastError(mod));
      return new Uint8Array(mod.FS.readFile(outPath, { encoding: "binary" }));
    } finally {
      try {
        mod.FS.unlink(inPath);
      } catch {
        // ignore
      }
      try {
        mod.FS.unlink(outPath);
      } catch {
        // ignore
      }
    }
  }
}

export function getWasmBackend(): WasmBackendEngine {
  return new WasmBackendEngine();
}
