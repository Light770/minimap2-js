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

interface PendingCall {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

class WasmWorkerHandle implements BackendAlignerHandle {
  readonly backend = "wasm-worker" as const;
  private rpc: <T>(method: string, args: unknown[], transfer?: Transferable[]) => Promise<T>;
  private handleId: number;
  private closed = false;

  constructor(
    rpc: <T>(method: string, args: unknown[], transfer?: Transferable[]) => Promise<T>,
    handleId: number
  ) {
    this.rpc = rpc;
    this.handleId = handleId;
  }

  getMeta(): Promise<AlignerMeta> {
    return this.rpc("getMeta", [this.handleId]);
  }

  getContigs(): Promise<ContigInfo[]> {
    return this.rpc("getContigs", [this.handleId]);
  }

  getSequence(contig: string, start = 0, end = 0x7fffffff): Promise<string | null> {
    return this.rpc("getSequence", [this.handleId, contig, start, end]);
  }

  async map(params: MapCallParams): Promise<AlignmentData[]> {
    const res = await this.rpc<AlignmentData[]>("map", [this.handleId, params]);
    for (const h of res) {
      if (!(h.cigarRaw instanceof Uint32Array)) {
        h.cigarRaw = Uint32Array.from(h.cigarRaw);
      }
    }
    return res;
  }

  async saveIndex(): Promise<void> {
    throw new Error("saveIndex(path) is only available in Node.js; use exportIndexBytes() in browser.");
  }

  exportIndexBytes(): Promise<Uint8Array> {
    return this.rpc("exportIndexBytes", [this.handleId]);
  }

  async mapFiles(): Promise<void> {
    throw new Error("mapFiles(path) is only available in Node.js; use mapStream() with File/Blob in browser.");
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.rpc("close", [this.handleId]);
  }
}

export class WasmWorkerBackendEngine implements BackendEngine {
  readonly name = "wasm-worker" as const;
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingCall>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      if (typeof Worker === "undefined") {
        throw new Error("Web Worker API is not available in this environment");
      }
      const workerUrl = new URL("./wasm-worker-entry.js", import.meta.url);
      this.worker = new Worker(workerUrl, { type: "module" });
      this.worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const msg = ev.data;
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new Error(msg.error ?? "Worker error"));
      };
      this.worker.onerror = (ev: ErrorEvent) => {
        const err = new Error(ev.message || "WASM Worker error");
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private rpc = <T>(method: string, args: unknown[], transfer?: Transferable[]): Promise<T> => {
    const w = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      if (transfer && transfer.length > 0) {
        w.postMessage({ id, method, args }, transfer);
      } else {
        w.postMessage({ id, method, args });
      }
    });
  };

  getInfo() {
    return this.rpc<{
      minimap2Version: string;
      simd: string;
      threads: number;
      memory64: boolean;
      platform: string;
      arch: string;
    }>("getInfo", []);
  }

  async createFromSeqs(
    records: SequenceRecord[],
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    const id = await this.rpc<number>("createFromSeqs", [records, opts]);
    return new WasmWorkerHandle(this.rpc, id);
  }

  async createFromFile(): Promise<BackendAlignerHandle> {
    throw new Error("File paths are not directly accessible in browser Worker; pass File, Blob, Uint8Array, or SequenceRecord[].");
  }

  async createFromBytes(
    bytes: Uint8Array,
    filenameHint: string,
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    const copy = bytes.slice();
    const id = await this.rpc<number>(
      "createFromBytes",
      [copy, filenameHint, opts],
      [copy.buffer]
    );
    return new WasmWorkerHandle(this.rpc, id);
  }

  async mapFilesStandalone(
    refPath: string,
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions,
    onLines?: (lines: string[]) => void
  ): Promise<void> {
    const lines = await this.rpc<string[]>("mapFilesStandalone", [
      refPath,
      queryPaths,
      format,
      opts,
    ]);
    if (onLines && lines.length > 0) onLines(lines);
  }

  async buildIndex(): Promise<void> {
    throw new Error("buildIndex(path) is only available in Node.js; use buildIndexBytes() in browser.");
  }

  buildIndexBytes(
    bytes: Uint8Array,
    filenameHint: string,
    opts: NormalizedBridgeOptions
  ): Promise<Uint8Array> {
    const copy = bytes.slice();
    return this.rpc<Uint8Array>("buildIndexBytes", [copy, filenameHint, opts], [copy.buffer]);
  }
}

export function getWasmWorkerBackend(): WasmWorkerBackendEngine {
  return new WasmWorkerBackendEngine();
}

