export type PresetName =
  | "map-ont"
  | "lr"
  | "lr:hq"
  | "lr:hqae"
  | "map-pb"
  | "map10k"
  | "map-hifi"
  | "map-ccs"
  | "map-iclr"
  | "map-iclr-prerender"
  | "sr"
  | "short"
  | "splice"
  | "splice:hq"
  | "splice:sr"
  | "cdna"
  | "asm5"
  | "asm10"
  | "asm20"
  | "ava-ont"
  | "ava-pb";

export type BackendPreference = "auto" | "native" | "wasm" | "wasm-worker";
export type ResolvedBackendName = "native" | "wasm" | "wasm-worker";

export type CigarOpCode = "M" | "I" | "D" | "N" | "S" | "H" | "P" | "=" | "X" | "B";
export type CigarOperation = [length: number, op: CigarOpCode];

export interface SequenceRecord {
  name: string;
  seq: string;
  qual?: string;
  comment?: string;
}

export type ReferenceInput =
  | string
  | { path: string }
  | SequenceRecord
  | SequenceRecord[]
  | Uint8Array
  | ArrayBuffer
  | Blob;

export type QueryInput =
  | string
  | SequenceRecord
  | [read1: string | SequenceRecord, read2: string | SequenceRecord];

export type QueryFileInput = string | [read1Path: string, read2Path: string];

export interface ContigInfo {
  name: string;
  length: number;
  isAlt: boolean;
}

export interface SpliceOptions {
  enabled?: boolean;
  /** "both" (default), "forward" (-uf), "reverse" (-ur), or "none" (-un) */
  strand?: "both" | "forward" | "reverse" | "none";
  /** Max intron length (-G) */
  maxIntron?: number;
  /** Model conserved splice flank bases (--splice-flank=yes/no) */
  flank?: boolean;
  /** Non-canonical splice penalty (-C) */
  nonCanonicalPenalty?: number;
  /** BED12/BED5 annotated junctions for long reads (--junc-bed) */
  junctionBed?: string;
  /** BED12 annotated junctions for short RNA-seq (-j) */
  jumpBed?: string;
  /** Pass-1 junction BED (--pass1) */
  pass1Bed?: string;
  /** Bonus for annotated junction (--junc-bonus) */
  junctionBonus?: number;
  /** Penalty for GT-/AG not scored in --spsc (--junc-pen) */
  junctionPenalty?: number;
  /** Splice site score table (--spsc) */
  spliceScores?: string;
  /** Scale factor for --spsc (--spsc-scale) */
  spliceScoreScale?: number;
  /** Use original minimap2 splice model (-J 0) instead of miniprot model (-J 1) */
  oldModel?: boolean;
}

export interface SecondaryOptions {
  enabled?: boolean;
  /** Max secondary alignments to retain (-N) */
  max?: number;
  /** Minimum secondary-to-primary score ratio (-p) */
  minRatio?: number;
  /** Mask level (-M) */
  maskLevel?: number;
  /** Mask length (--mask-len) */
  maskLen?: number;
  /** Hard mask level (--hard-mask-level) */
  hardMaskLevel?: boolean;
}

export interface TagOptions {
  /** Generate cs tag: false | true | "short" | "long" */
  cs?: boolean | "short" | "long";
  /** Generate ds tag (extension to cs) */
  ds?: boolean;
  /** Generate MD tag */
  md?: boolean;
}

export interface SamOptions {
  /** SAM read group line, e.g. "@RG\\tID:foo\\tSM:bar" (-R) */
  readGroup?: string;
  /** Use soft clipping for supplementary alignments (-Y) */
  softClipSupplementary?: boolean;
  /** Move >65535 op CIGARs to CG tag (-L) */
  longCigarTag?: boolean;
  /** Output SEQ field for secondary alignments using hard clipping (--secondary-seq) */
  secondarySeq?: boolean;
  /** Copy FASTA/Q comments to output (-y) */
  copyComment?: boolean;
  /** Ignore base qualities (-Q) */
  noQual?: boolean;
  /** Only output mapped reads in SAM (--sam-hit-only) */
  hitOnly?: boolean;
}

export interface AlignerOptions {
  preset?: PresetName;
  /** k-mer size (-k), 1..28 */
  k?: number;
  /** Minimizer window size (-w), 1..255 */
  w?: number;
  /** Homopolymer-compressed minimizers (-H) */
  hpc?: boolean;
  /** Omit sequences in index (--idx-no-seq) */
  idxNoSeq?: boolean;
  /** Bucket bits (--bucket-bits) */
  bucketBits?: number;
  /** Max bases per index part (-I), e.g. "4G", "250M", or number */
  batchSize?: number | string;
  /** Query mini-batch size (-K), e.g. "500M" or number */
  miniBatchSize?: number | string;

  /** Compute base-level CIGAR: true (-c), "eqx" (--eqx), or false (approx) */
  cigar?: boolean | "eqx";
  tags?: TagOptions;
  secondary?: SecondaryOptions;
  splice?: SpliceOptions;
  sam?: SamOptions;

  /** Match, mismatch, gapOpen, gapExt [, longGapOpen, longGapExt [, ambigPenalty]] */
  scoring?:
    | [number, number, number, number]
    | [number, number, number, number, number, number]
    | [number, number, number, number, number, number, number];
  /** Transition mismatch penalty (-b) */
  transition?: number;
  /** Z-drop and inversion Z-drop (-z) */
  zdrop?: number | [number, number];
  /** End bonus (--end-bonus) */
  endBonus?: number;
  /** Min DP alignment score (-s) */
  minDpScore?: number;

  /** Chaining band width (-r) */
  bw?: number;
  /** Long-join band width (-r ,NUM) */
  bwLong?: number;
  /** Max gap (-g) */
  maxGap?: number;
  /** Min minimizers on a chain (-n) */
  minCnt?: number;
  /** Min chaining score (-m) */
  minChainScore?: number;
  /** Max chain skip (--max-chain-skip) */
  maxChainSkip?: number;
  /** Max chain iter (--max-chain-iter) */
  maxChainIter?: number;
  /** Max fragment length (-F) */
  maxFragLen?: number;
  /** Minimizer occurrence filter fraction or count (-f) */
  midOcc?: number;
  /** Min/max mid occurrence floor/ceiling (-U) */
  midOccBounds?: [min: number, max: number];
  /** Max occurrence distance (-e) */
  occDist?: number;

  /** Paired-end pairing mode (--pairing) */
  pairing?: "strong" | "weak" | "no";
  /** Force fragment mode (--frag=yes/no) */
  frag?: boolean;
  /** All chains (-P) */
  allChains?: boolean;
  /** Ignore exact diagonal self-matches (-D) */
  noDiag?: boolean;
  /** Skip dual mappings (--dual=no) */
  noDual?: boolean;
  /** Disable long-join (--no-long-join) */
  noLongJoin?: boolean;
  /** Forward strand only (--for-only) */
  forOnly?: boolean;
  /** Reverse strand only (--rev-only) */
  revOnly?: boolean;
  /** Use RMQ chaining (--rmq=yes/no) */
  rmq?: boolean;
  /** Query strand only (--qstrand) */
  qstrand?: boolean;
  /** Adaptive mode (--adaptive) */
  adaptive?: boolean;
  /** Output unmapped reads in PAF (--paf-no-hit) */
  pafNoHit?: boolean;
  /** Output splice junctions (--write-junc) */
  writeJunc?: boolean;

  /** ALT contig list file (--alt) */
  altFile?: string;
  /** ALT drop fraction (--alt-drop) */
  altDrop?: number;

  /** Split-index temporary prefix (--split-prefix) */
  splitPrefix?: string;
  /** Write built index to file (-d) */
  indexOut?: string;
  /** Number of threads (-t) */
  threads?: number;
  /** Verbosity level 0..3 */
  verbose?: number;

  /** Raw 64-bit MM_F_* flags to set/clear */
  extraFlags?: bigint | number;
  clearFlags?: bigint | number;

  /** Backend selection */
  backend?: BackendPreference;
  /** Max WASM heap budget in MB before throwing on oversized single .mmi */
  maxWasmMemoryMB?: number;
}

export interface MapRequestOptions {
  /** Override query name (used in PAF/SAM/debugging) */
  name?: string;
  /** Optional quality string for query 1 */
  qual?: string;
  /** Optional quality string for query 2 */
  qual2?: string;
  /** Override cs tag generation for this call */
  cs?: boolean | "short" | "long";
  /** Override ds tag generation */
  ds?: boolean;
  /** Override MD tag generation */
  md?: boolean;
  /** Override max fragment length */
  maxFragLen?: number;
  /** Extra MM_F_* flags */
  extraFlags?: bigint | number;
}

export interface NormalizedBridgeOptions {
  preset: string;
  k: number;
  w: number;
  hpc: number; // -1 unset, 0 off, 1 on
  idxNoSeq: number;
  bucketBits: number;
  miniBatchSize: number;
  batchSize: number;
  maxIntronLen: number;
  bw: number;
  bwLong: number;
  maxGap: number;
  maxFragLen: number;
  minCnt: number;
  minChainScore: number;
  maxChainSkip: number;
  maxChainIter: number;
  bestN: number;
  priRatio: number;
  maskLevel: number;
  maskLen: number;
  a: number;
  b: number;
  q: number;
  e: number;
  q2: number;
  e2: number;
  scAmbi: number;
  transition: number;
  zdrop: number;
  zdropInv: number;
  endBonus: number;
  minDpMax: number;
  noncan: number;
  juncBonus: number;
  juncPen: number;
  spliceStrand: number; // -1 unset, 0 none, 1 for, 2 rev, 3 both
  spliceFlank: number; // -1 unset, 0 no, 1 yes
  midOccFrac: number;
  midOcc: number;
  minMidOcc: number;
  maxMidOcc: number;
  occDist: number;
  altDrop: number;
  spscScale: number;
  nThreads: number;
  verbose: number;
  setFlagsLo: number;
  setFlagsHi: number;
  clearFlagsLo: number;
  clearFlagsHi: number;
  juncBed: string;
  jumpBed: string;
  pass1Bed: string;
  spscFile: string;
  altFile: string;
  splitPrefix: string;
  rgLine: string;
}

export interface AlignmentData {
  contig: string;
  contigLength: number;
  refStart: number;
  refEnd: number;
  queryStart: number;
  queryEnd: number;
  strand: 1 | -1;
  transStrand: 1 | -1 | 0;
  mapq: number;
  score: number;
  mlen: number;
  blen: number;
  nm: number;
  isPrimary: boolean;
  readNum: number;
  cigarRaw: Uint32Array | number[];
  cs: string;
  ds: string;
  md: string;
  pafLine?: string;
  samLine?: string;
}

export interface ReadAlignments {
  query: SequenceRecord;
  query2?: SequenceRecord;
  alignments: import("./format.js").Alignment[];
}

export type OutputFormat = "paf" | "sam" | "junc" | "objects";

export interface AlignFilesOptions extends AlignerOptions {
  reference: string;
  query: QueryFileInput;
  format?: OutputFormat;
  output?: string;
  onLine?: (line: string) => void;
}

export interface TwoPassSpliceOptions extends Omit<AlignFilesOptions, "preset"> {
  preset?: "splice:sr" | "splice" | "splice:hq";
}

export interface BackendInfo {
  backend: ResolvedBackendName;
  minimap2Version: string;
  simd: string;
  threads: number;
  memory64: boolean;
  platform: string;
  arch: string;
}

export interface IndexInfo {
  magic: string;
  w: number;
  k: number;
  bucketBits: number;
  contigCount: number;
  flag: number;
  isHpc: boolean;
  hasSeq: boolean;
  hasNames: boolean;
  contigs: Array<{ name: string; length: number }>;
}

