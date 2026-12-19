import { parseFastx, type FastxSource } from "./fastx.js";
import { Alignment } from "./format.js";
import { normalizeOptions, splitUint64 } from "./options.js";
import type { AlignerMeta, BackendAlignerHandle, BackendEngine, MapCallParams } from "./backend/interface.js";
import type {
  AlignerOptions,
  BackendPreference,
  ContigInfo,
  MapRequestOptions,
  NormalizedBridgeOptions,
  OutputFormat,
  QueryFileInput,
  QueryInput,
  ReadAlignments,
  ReferenceInput,
  ResolvedBackendName,
  SequenceRecord,
} from "./types.js";

export type BackendResolver = (preference?: BackendPreference) => BackendEngine;
export interface AlignerNodeHooks {
  fileExists(path: string): boolean;
  openFileStream(path: string): ReadableStream<Uint8Array>;
}

let registeredResolver: BackendResolver | null = null;
let alignerNodeHooks: AlignerNodeHooks | null = null;

export function registerBackendResolver(resolver: BackendResolver): void {
  registeredResolver = resolver;
}

export function registerAlignerNodeHooks(hooks: AlignerNodeHooks): void {
  alignerNodeHooks = hooks;
}

function getResolver(): BackendResolver {
  if (!registeredResolver) {
    throw new Error("No backend resolver registered. Import from 'minimap2-js' or 'minimap2-js/browser'.");
  }
  return registeredResolver;
}

const cleanupRegistry =
  typeof FinalizationRegistry !== "undefined"
    ? new FinalizationRegistry<BackendAlignerHandle>((handle) => {
        try {
          handle.close();
        } catch {
          // ignore
        }
      })
    : null;

function isNodeEnv(): boolean {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

function looksLikeFastaText(s: string): boolean {
  const t = s.trimStart();
  return t.startsWith(">") || t.startsWith("@");
}

function looksLikeRawDna(s: string): boolean {
  if (s.length === 0) return false;
  if (s.includes("/") || s.includes("\\") || /\.(fa|fna|fasta|fq|fastq|mmi|gz)$/i.test(s)) {
    return false;
  }
  return /^[ACGTUNacgtun\s]+$/.test(s);
}

function toMapCallParams(
  query: QueryInput,
  reqOpts: MapRequestOptions,
  alignerOpts: NormalizedBridgeOptions
): { params: MapCallParams; qname: string } {
  let qname = reqOpts.name ?? "query";
  let seq1 = "";
  let qual1 = reqOpts.qual;
  let seq2: string | undefined;
  let qual2 = reqOpts.qual2;

  if (typeof query === "string") {
    seq1 = query;
  } else if (Array.isArray(query)) {
    const [r1, r2] = query;
    if (typeof r1 === "string") {
      seq1 = r1;
    } else {
      qname = reqOpts.name ?? r1.name;
      seq1 = r1.seq;
      qual1 = qual1 ?? r1.qual;
    }
    if (typeof r2 === "string") {
      seq2 = r2;
    } else {
      seq2 = r2.seq;
      qual2 = qual2 ?? r2.qual;
    }
  } else {
    qname = reqOpts.name ?? query.name;
    seq1 = query.seq;
    qual1 = qual1 ?? query.qual;
  }

  let csMode = -1;
  if (reqOpts.cs === false) csMode = 0;
  else if (reqOpts.cs === true || reqOpts.cs === "short") csMode = 1;
  else if (reqOpts.cs === "long") csMode = 2;

  const dsMode = reqOpts.ds === undefined ? -1 : reqOpts.ds ? 1 : 0;
  const mdMode = reqOpts.md === undefined ? -1 : reqOpts.md ? 1 : 0;

  let extraLo = 0;
  let extraHi = 0;
  if (reqOpts.extraFlags !== undefined) {
    const big = typeof reqOpts.extraFlags === "bigint"
      ? reqOpts.extraFlags
      : BigInt(reqOpts.extraFlags);
    [extraLo, extraHi] = splitUint64(big);
  }

  void alignerOpts;
  return {
    qname,
    params: {
      qname,
      seq1,
      qual1,
      seq2,
      qual2,
      csMode,
      dsMode,
      mdMode,
      pafLine: 0,
      samLine: 0,
      extraFlagsLo: extraLo,
      extraFlagsHi: extraHi,
      maxFragLen: reqOpts.maxFragLen ?? 0,
    },
  };
}

export class Aligner {
  private handle: BackendAlignerHandle;
  private meta: AlignerMeta;
  private contigsCache: ContigInfo[] | null = null;
  private readonly normOpts: NormalizedBridgeOptions;
  private readonly refPath?: string;
  private readonly engine: BackendEngine;
  private closed = false;

  private constructor(
    handle: BackendAlignerHandle,
    meta: AlignerMeta,
    normOpts: NormalizedBridgeOptions,
    engine: BackendEngine,
    refPath?: string
  ) {
    this.handle = handle;
    this.meta = meta;
    this.normOpts = normOpts;
    this.engine = engine;
    this.refPath = refPath;
    cleanupRegistry?.register(this, handle, this);
  }

  static async create(
    reference: ReferenceInput,
    options: AlignerOptions = {},
    resolver?: BackendResolver
  ): Promise<Aligner> {
    const resolve = resolver ?? getResolver();
    const engine = resolve(options.backend ?? "auto");
    const norm = normalizeOptions(options);

    let handle: BackendAlignerHandle;
    let refPath: string | undefined;

    if (typeof reference === "string") {
      if (looksLikeFastaText(reference)) {
        const records: SequenceRecord[] = [];
        for await (const rec of parseFastx(reference)) {
          records.push(rec);
        }
        handle = await engine.createFromSeqs(records, norm);
      } else if (looksLikeRawDna(reference)) {
        handle = await engine.createFromSeqs([{ name: "N/A", seq: reference.replace(/\s+/g, "") }], norm);
      } else {
        refPath = reference;
        handle = await engine.createFromFile(reference, options.indexOut, norm);
      }
    } else if (typeof reference === "object" && reference !== null && "path" in reference) {
      refPath = reference.path;
      handle = await engine.createFromFile(reference.path, options.indexOut, norm);
    } else if (Array.isArray(reference)) {
      handle = await engine.createFromSeqs(reference, norm);
    } else if (reference instanceof Uint8Array || reference instanceof ArrayBuffer) {
      const bytes = reference instanceof Uint8Array ? reference : new Uint8Array(reference);
      if (engine.createFromBytes) {
        handle = await engine.createFromBytes(bytes, "reference.fa", norm);
      } else {
        const text = new TextDecoder("utf-8").decode(bytes);
        const records: SequenceRecord[] = [];
        for await (const rec of parseFastx(text)) records.push(rec);
        handle = await engine.createFromSeqs(records, norm);
      }
    } else if (typeof Blob !== "undefined" && reference instanceof Blob) {
      const bytes = new Uint8Array(await reference.arrayBuffer());
      const hint = "name" in reference && typeof (reference as File).name === "string"
        ? (reference as File).name
        : "reference.fa";
      if (engine.createFromBytes) {
        handle = await engine.createFromBytes(bytes, hint, norm);
      } else {
        const records: SequenceRecord[] = [];
        for await (const rec of parseFastx(reference)) records.push(rec);
        handle = await engine.createFromSeqs(records, norm);
      }
    } else {
      handle = await engine.createFromSeqs([reference as SequenceRecord], norm);
    }

    const meta = await handle.getMeta();
    return new Aligner(handle, meta, norm, engine, refPath);
  }

  get backend(): ResolvedBackendName {
    return this.handle.backend;
  }

  get k(): number {
    return this.meta.k;
  }

  get w(): number {
    return this.meta.w;
  }

  get isHpc(): boolean {
    return this.meta.isHpc;
  }

  get hasSeq(): boolean {
    return this.meta.hasSeq;
  }

  get isMultipart(): boolean {
    return this.meta.isMultipart;
  }

  get contigCount(): number {
    return this.meta.contigCount;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  async getContigs(): Promise<ContigInfo[]> {
    this.ensureOpen();
    if (!this.contigsCache) {
      this.contigsCache = await this.handle.getContigs();
    }
    return this.contigsCache;
  }

  async getSequence(contig: string, start = 0, end = 0x7fffffff): Promise<string | null> {
    this.ensureOpen();
    return this.handle.getSequence(contig, start, end);
  }

  async map(query: QueryInput, options: MapRequestOptions = {}): Promise<Alignment[]> {
    this.ensureOpen();
    const { params } = toMapCallParams(query, options, this.normOpts);
    const raw = await this.handle.map(params);
    return raw.map((d) => new Alignment(d));
  }

  mapSync(query: QueryInput, options: MapRequestOptions = {}): Alignment[] {
    this.ensureOpen();
    if (!this.handle.mapSync) {
      throw new Error(`Synchronous mapSync() is not supported on backend "${this.handle.backend}". Use await aligner.map().`);
    }
    const { params } = toMapCallParams(query, options, this.normOpts);
    return this.handle.mapSync(params).map((d) => new Alignment(d));
  }

  async *mapStream(
    source: FastxSource | { path: string } | [FastxSource | { path: string }, FastxSource | { path: string }] | AsyncIterable<SequenceRecord>,
    options: MapRequestOptions = {}
  ): AsyncGenerator<ReadAlignments> {
    this.ensureOpen();

    const openIter = async (
      src: FastxSource | { path: string } | AsyncIterable<SequenceRecord>
    ): Promise<AsyncIterable<SequenceRecord>> => {
      if (typeof src === "string" && !looksLikeFastaText(src) && isNodeEnv() && alignerNodeHooks?.fileExists(src)) {
        return parseFastx(alignerNodeHooks.openFileStream(src), { readComment: true });
      }
      if (typeof src === "object" && src !== null && "path" in src) {
        if (!alignerNodeHooks) {
          throw new Error("File path streaming requires Node.js runtime");
        }
        return parseFastx(alignerNodeHooks.openFileStream(src.path), { readComment: true });
      }
      if (Symbol.asyncIterator in (src as object)) {
        return src as AsyncIterable<SequenceRecord>;
      }
      return parseFastx(src as FastxSource, { readComment: true });
    };

    if (Array.isArray(source)) {
      const it1 = (await openIter(source[0]))[Symbol.asyncIterator]();
      const it2 = (await openIter(source[1]))[Symbol.asyncIterator]();
      while (true) {
        const [r1, r2] = await Promise.all([it1.next(), it2.next()]);
        if (r1.done || r2.done) break;
        const alignments = await this.map([r1.value, r2.value], options);
        yield { query: r1.value, query2: r2.value, alignments };
      }
      return;
    }

    const iter = await openIter(source);
    for await (const rec of iter) {
      const alignments = await this.map(rec, options);
      yield { query: rec, alignments };
    }
  }

  async mapFiles(
    query: QueryFileInput,
    options: {
      format?: OutputFormat;
      output?: string;
      onLine?: (line: string) => void;
    } = {}
  ): Promise<void> {
    this.ensureOpen();
    const qPaths = Array.isArray(query) ? query : [query];
    const fmt = options.format ?? "paf";
    const onLines = options.onLine
      ? (lines: string[]) => {
          for (const l of lines) options.onLine!(l);
        }
      : undefined;

    if (this.meta.isMultipart && this.refPath) {
      await this.engine.mapFilesStandalone(
        this.refPath,
        qPaths,
        fmt,
        options.output,
        this.normOpts,
        onLines
      );
      return;
    }

    await this.handle.mapFiles(qPaths, fmt, options.output, this.normOpts, onLines);
  }

  async saveIndex(outPath: string): Promise<void> {
    this.ensureOpen();
    await this.handle.saveIndex(outPath);
  }

  async exportIndexBytes(): Promise<Uint8Array> {
    this.ensureOpen();
    if (!this.handle.exportIndexBytes) {
      throw new Error(`exportIndexBytes() is not supported on backend "${this.handle.backend}"`);
    }
    return this.handle.exportIndexBytes();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    cleanupRegistry?.unregister(this);
    await this.handle.close();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  private ensureOpen(): void {
    if (this.closed) {
      throw new Error("Aligner has been closed");
    }
  }
}
