import type { AlignmentData, CigarOpCode, CigarOperation, ContigInfo } from "./types.js";

export const MM_CIGAR_OPS: readonly CigarOpCode[] = [
  "M",
  "I",
  "D",
  "N",
  "S",
  "H",
  "P",
  "=",
  "X",
  "B",
];

export function decodeCigarRaw(raw: Uint32Array | number[]): CigarOperation[] {
  const ops: CigarOperation[] = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const val = raw[i] >>> 0;
    const len = val >>> 4;
    const op = MM_CIGAR_OPS[val & 0xf] ?? "M";
    ops[i] = [len, op];
  }
  return ops;
}

export function formatCigarString(raw: Uint32Array | number[]): string {
  if (raw.length === 0) return "";
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const val = raw[i] >>> 0;
    out += String(val >>> 4) + (MM_CIGAR_OPS[val & 0xf] ?? "M");
  }
  return out;
}

export function parseCigarString(cigar: string): CigarOperation[] {
  if (!cigar || cigar === "*") return [];
  const ops: CigarOperation[] = [];
  const re = /(\d+)([MIDNSHP=XB])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cigar)) !== null) {
    ops.push([Number.parseInt(m[1], 10), m[2] as CigarOpCode]);
  }
  return ops;
}

export class Alignment {
  readonly contig: string;
  readonly contigLength: number;
  readonly refStart: number;
  readonly refEnd: number;
  readonly queryStart: number;
  readonly queryEnd: number;
  readonly strand: 1 | -1;
  readonly transStrand: 1 | -1 | 0;
  readonly mapq: number;
  readonly score: number;
  readonly mlen: number;
  readonly blen: number;
  readonly nm: number;
  readonly isPrimary: boolean;
  readonly readNum: number;
  readonly cigarRaw: Uint32Array;
  readonly cs: string;
  readonly ds: string;
  readonly md: string;
  private readonly _pafLine?: string;
  private readonly _samLine?: string;
  private _cigarOpsCache?: CigarOperation[];
  private _cigarStrCache?: string;

  constructor(data: AlignmentData) {
    this.contig = data.contig;
    this.contigLength = data.contigLength;
    this.refStart = data.refStart;
    this.refEnd = data.refEnd;
    this.queryStart = data.queryStart;
    this.queryEnd = data.queryEnd;
    this.strand = data.strand;
    this.transStrand = data.transStrand;
    this.mapq = data.mapq;
    this.score = data.score;
    this.mlen = data.mlen;
    this.blen = data.blen;
    this.nm = data.nm;
    this.isPrimary = data.isPrimary;
    this.readNum = data.readNum;
    this.cigarRaw =
      data.cigarRaw instanceof Uint32Array ? data.cigarRaw : Uint32Array.from(data.cigarRaw);
    this.cs = data.cs;
    this.ds = data.ds;
    this.md = data.md;
    this._pafLine = data.pafLine;
    this._samLine = data.samLine;
  }

  get cigar(): CigarOperation[] {
    if (!this._cigarOpsCache) {
      this._cigarOpsCache = decodeCigarRaw(this.cigarRaw);
    }
    return this._cigarOpsCache;
  }

  get cigarString(): string {
    if (this._cigarStrCache === undefined) {
      this._cigarStrCache = formatCigarString(this.cigarRaw);
    }
    return this._cigarStrCache;
  }

  /**
   * Format this hit as a PAF line. If queryName/queryLength are omitted, returns
   * the mappy-style 10+ column suffix (without queryName/queryLength) unless a
   * full PAF line was pre-formatted by the C bridge.
   */
  toPAF(queryName?: string, queryLength?: number): string {
    if (this._pafLine && !queryName) return this._pafLine;
    const strandChar = this.strand > 0 ? "+" : "-";
    const tp = this.isPrimary ? "tp:A:P" : "tp:A:S";
    const fields: string[] = [];
    if (queryName !== undefined) {
      fields.push(queryName, String(queryLength ?? this.queryEnd));
    }
    fields.push(
      String(this.queryStart),
      String(this.queryEnd),
      strandChar,
      this.contig,
      String(this.contigLength),
      String(this.refStart),
      String(this.refEnd),
      String(this.mlen),
      String(this.blen),
      String(this.mapq),
      tp
    );
    if (this.transStrand !== 0) {
      fields.push(`ts:A:${this.transStrand > 0 ? "+" : "-"}`);
    }
    if (this.cigarRaw.length > 0) {
      fields.push(`cg:Z:${this.cigarString}`);
    }
    if (this.cs) fields.push(`cs:Z:${this.cs}`);
    if (this.ds) fields.push(`ds:Z:${this.ds}`);
    if (this.md) fields.push(`MD:Z:${this.md}`);
    return fields.join("\t");
  }

  /**
   * Return the SAM alignment line (requires C bridge SAM formatting or query sequence).
   */
  toSAM(queryName = "query", querySeq = "*", queryQual = "*"): string {
    if (this._samLine) return this._samLine;
    let flag = 0;
    if (this.strand < 0) flag |= 0x10;
    if (!this.isPrimary) flag |= 0x100;
    const pos = this.refStart + 1;
    let cigar = this.cigarString || "*";
    if (cigar !== "*" && querySeq !== "*") {
      const clip5 = this.strand < 0 ? querySeq.length - this.queryEnd : this.queryStart;
      const clip3 = this.strand < 0 ? this.queryStart : querySeq.length - this.queryEnd;
      cigar = `${clip5 > 0 ? `${clip5}S` : ""}${cigar}${clip3 > 0 ? `${clip3}S` : ""}`;
    }
    const tags = [`NM:i:${this.nm}`, `tp:A:${this.isPrimary ? "P" : "S"}`];
    if (this.transStrand !== 0) tags.push(`ts:A:${this.transStrand > 0 ? "+" : "-"}`);
    if (this.cs) tags.push(`cs:Z:${this.cs}`);
    if (this.ds) tags.push(`ds:Z:${this.ds}`);
    if (this.md) tags.push(`MD:Z:${this.md}`);
    return [
      queryName,
      String(flag),
      this.contig,
      String(pos),
      String(this.mapq),
      cigar,
      "*",
      "0",
      "0",
      querySeq,
      queryQual,
      ...tags,
    ].join("\t");
  }

  toString(): string {
    return this.toPAF();
  }
}

export function formatSamHeader(
  contigs: ReadonlyArray<Pick<ContigInfo, "name" | "length">>,
  options: { version?: string; readGroup?: string; commandLine?: string } = {}
): string {
  const lines: string[] = ["@HD\tVN:1.6\tSO:unsorted\tGO:query"];
  for (const c of contigs) {
    lines.push(`@SQ\tSN:${c.name}\tLN:${c.length}`);
  }
  if (options.readGroup) {
    lines.push(options.readGroup.replace(/\\t/g, "\t"));
  }
  const pgParts = ["@PG\tID:minimap2\tPN:minimap2"];
  if (options.version) pgParts.push(`VN:${options.version}`);
  if (options.commandLine) pgParts.push(`CL:${options.commandLine}`);
  lines.push(pgParts.join("\t"));
  return lines.join("\n") + "\n";
}

