import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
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

interface RawNativeAligner {
  map(
    qname: string,
    seq1: string,
    qual1: string,
    seq2: string,
    qual2: string,
    opts: Record<string, number>
  ): Promise<AlignmentData[]>;
  mapSync(
    qname: string,
    seq1: string,
    qual1: string,
    seq2: string,
    qual2: string,
    opts: Record<string, number>
  ): AlignmentData[];
  mapFiles(
    queryPaths: string[],
    format: string,
    outputPath: string,
    opts: NormalizedBridgeOptions | undefined,
    onLines?: (lines: string[]) => void
  ): Promise<void>;
  saveIndex(outPath: string): Promise<void>;
  getSequence(name: string, start: number, end: number): string | null;
  getContigs(): ContigInfo[];
  getMeta(): AlignerMeta;
  close(): void;
}

interface RawNativeModule {
  createFromSeqs(records: SequenceRecord[], opts: NormalizedBridgeOptions): Promise<RawNativeAligner>;
  createFromFile(
    refPath: string,
    idxOutPath: string,
    opts: NormalizedBridgeOptions
  ): Promise<RawNativeAligner>;
  mapFilesStandalone(
    refPath: string,
    queryPaths: string[],
    format: string,
    outputPath: string,
    opts: NormalizedBridgeOptions,
    onLines?: (lines: string[]) => void
  ): Promise<void>;
  buildIndex(refPath: string, outPath: string, opts: NormalizedBridgeOptions): Promise<void>;
  getInfo(): { minimap2Version: string; simd: string; arch: string; platform: string };
}

let cachedModule: RawNativeModule | null | undefined;

function getPackageRoot(): string {
  // Works from both dist/esm/backend/ and dist/cjs/backend/
  const dir = typeof __dirname !== "undefined"
    ? __dirname
    : dirname(fileURLToPath(import.meta.url));
  return resolve(dir, "..", "..", "..");
}

function getRequire(): NodeRequire {
  if (typeof require === "function") return require;
  return createRequire(import.meta.url);
}

export function loadNativeModule(): RawNativeModule | null {
  if (cachedModule !== undefined) return cachedModule;

  if (typeof process === "undefined" || !process.versions?.node) {
    cachedModule = null;
    return null;
  }

  const req = getRequire();
  const root = getPackageRoot();
  const pkgName = `@minimap2-js/native-${process.platform}-${process.arch}`;
  const candidates = [
    pkgName,
    join(root, "prebuilds", `${process.platform}-${process.arch}`, "minimap2_napi.node"),
    join(root, "native", "build", "Release", "minimap2_napi.node"),
    join(root, "build", "Release", "minimap2_napi.node"),
    join(root, "build", "Debug", "minimap2_napi.node"),
  ];

  for (const candidate of candidates) {
    try {
      if (candidate.endsWith(".node") && !existsSync(candidate)) continue;
      const loaded = req(candidate) as RawNativeModule;
      if (loaded && typeof loaded.createFromSeqs === "function") {
        cachedModule = loaded;
        return cachedModule;
      }
    } catch {
      // Try next candidate
    }
  }

  cachedModule = null;
  return null;
}

class NativeHandle implements BackendAlignerHandle {
  readonly backend = "native" as const;
  private raw: RawNativeAligner;

  constructor(raw: RawNativeAligner) {
    this.raw = raw;
  }

  getMeta(): AlignerMeta {
    return this.raw.getMeta();
  }

  getContigs(): ContigInfo[] {
    return this.raw.getContigs();
  }

  getSequence(contig: string, start = 0, end = 0x7fffffff): string | null {
    return this.raw.getSequence(contig, start, end);
  }

  map(params: MapCallParams): Promise<AlignmentData[]> {
    return this.raw.map(
      params.qname,
      params.seq1,
      params.qual1 ?? "",
      params.seq2 ?? "",
      params.qual2 ?? "",
      {
        csMode: params.csMode,
        dsMode: params.dsMode,
        mdMode: params.mdMode,
        pafLine: params.pafLine,
        samLine: params.samLine,
        extraFlagsLo: params.extraFlagsLo,
        extraFlagsHi: params.extraFlagsHi,
        maxFragLen: params.maxFragLen,
      }
    );
  }

  mapSync(params: MapCallParams): AlignmentData[] {
    return this.raw.mapSync(
      params.qname,
      params.seq1,
      params.qual1 ?? "",
      params.seq2 ?? "",
      params.qual2 ?? "",
      {
        csMode: params.csMode,
        dsMode: params.dsMode,
        mdMode: params.mdMode,
        pafLine: params.pafLine,
        samLine: params.samLine,
        extraFlagsLo: params.extraFlagsLo,
        extraFlagsHi: params.extraFlagsHi,
        maxFragLen: params.maxFragLen,
      }
    );
  }

  saveIndex(outPath: string): Promise<void> {
    return this.raw.saveIndex(outPath);
  }

  mapFiles(
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions | undefined,
    onLines?: (lines: string[]) => void
  ): Promise<void> {
    return this.raw.mapFiles(queryPaths, format, outputPath ?? "", opts, onLines);
  }

  close(): void {
    this.raw.close();
  }
}

export class NativeBackendEngine implements BackendEngine {
  readonly name = "native" as const;
  private mod: RawNativeModule;

  constructor(mod: RawNativeModule) {
    this.mod = mod;
  }

  async getInfo() {
    const info = this.mod.getInfo();
    return {
      minimap2Version: info.minimap2Version,
      simd: info.simd,
      threads: 1,
      memory64: true,
      platform: info.platform,
      arch: info.arch,
    };
  }

  async createFromSeqs(
    records: SequenceRecord[],
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    const raw = await this.mod.createFromSeqs(records, opts);
    return new NativeHandle(raw);
  }

  async createFromFile(
    refPath: string,
    idxOutPath: string | undefined,
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle> {
    const raw = await this.mod.createFromFile(refPath, idxOutPath ?? "", opts);
    return new NativeHandle(raw);
  }

  mapFilesStandalone(
    refPath: string,
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions,
    onLines?: (lines: string[]) => void
  ): Promise<void> {
    return this.mod.mapFilesStandalone(refPath, queryPaths, format, outputPath ?? "", opts, onLines);
  }

  buildIndex(refPath: string, outPath: string, opts: NormalizedBridgeOptions): Promise<void> {
    return this.mod.buildIndex(refPath, outPath, opts);
  }
}

export function getNativeBackend(): NativeBackendEngine | null {
  const mod = loadNativeModule();
  return mod ? new NativeBackendEngine(mod) : null;
}

