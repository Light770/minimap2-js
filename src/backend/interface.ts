import type {
  AlignmentData,
  ContigInfo,
  NormalizedBridgeOptions,
  OutputFormat,
  ResolvedBackendName,
  SequenceRecord,
} from "../types.js";

export interface AlignerMeta {
  k: number;
  w: number;
  isHpc: boolean;
  hasSeq: boolean;
  isMultipart: boolean;
  contigCount: number;
}

export interface MapCallParams {
  qname: string;
  seq1: string;
  qual1?: string;
  seq2?: string;
  qual2?: string;
  csMode: number; // -1 default, 0 off, 1 short, 2 long
  dsMode: number; // -1 default, 0 off, 1 on
  mdMode: number; // -1 default, 0 off, 1 on
  pafLine: number;
  samLine: number;
  extraFlagsLo: number;
  extraFlagsHi: number;
  maxFragLen: number;
}

export interface BackendAlignerHandle {
  readonly backend: ResolvedBackendName;
  getMeta(): Promise<AlignerMeta> | AlignerMeta;
  getContigs(): Promise<ContigInfo[]> | ContigInfo[];
  getSequence(contig: string, start?: number, end?: number): Promise<string | null> | string | null;
  map(params: MapCallParams): Promise<AlignmentData[]>;
  mapSync?(params: MapCallParams): AlignmentData[];
  saveIndex(outPath: string): Promise<void>;
  exportIndexBytes?(): Promise<Uint8Array>;
  mapFiles(
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions | undefined,
    onLines?: (lines: string[]) => void
  ): Promise<void>;
  close(): Promise<void> | void;
}

export interface BackendEngine {
  readonly name: ResolvedBackendName;
  getInfo(): Promise<{
    minimap2Version: string;
    simd: string;
    threads: number;
    memory64: boolean;
    platform: string;
    arch: string;
  }>;
  createFromSeqs(records: SequenceRecord[], opts: NormalizedBridgeOptions): Promise<BackendAlignerHandle>;
  createFromFile(
    refPath: string,
    idxOutPath: string | undefined,
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle>;
  createFromBytes?(
    bytes: Uint8Array,
    filenameHint: string,
    opts: NormalizedBridgeOptions
  ): Promise<BackendAlignerHandle>;
  mapFilesStandalone(
    refPath: string,
    queryPaths: string[],
    format: OutputFormat,
    outputPath: string | undefined,
    opts: NormalizedBridgeOptions,
    onLines?: (lines: string[]) => void
  ): Promise<void>;
  buildIndex(refPath: string, outPath: string, opts: NormalizedBridgeOptions): Promise<void>;
  buildIndexBytes?(
    bytes: Uint8Array,
    filenameHint: string,
    opts: NormalizedBridgeOptions
  ): Promise<Uint8Array>;
}

