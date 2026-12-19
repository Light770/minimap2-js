import type { AlignerOptions, NormalizedBridgeOptions, PresetName } from "./types.js";

/**
 * Exact 64-bit MM_F_* flag constants from minimap.h (v2.31-r1302).
 */
export const MM_F = {
  NO_DIAG: 0x001n,
  NO_DUAL: 0x002n,
  CIGAR: 0x004n,
  OUT_SAM: 0x008n,
  NO_QUAL: 0x010n,
  OUT_CG: 0x020n,
  OUT_CS: 0x040n,
  SPLICE: 0x080n,
  SPLICE_FOR: 0x100n,
  SPLICE_REV: 0x200n,
  NO_LJOIN: 0x400n,
  OUT_CS_LONG: 0x800n,
  SR: 0x1000n,
  FRAG_MODE: 0x2000n,
  NO_PRINT_2ND: 0x4000n,
  IO_2_THREADS: 0x8000n,
  LONG_CIGAR: 0x10000n,
  INDEPEND_SEG: 0x20000n,
  SPLICE_FLANK: 0x40000n,
  SOFTCLIP: 0x80000n,
  FOR_ONLY: 0x100000n,
  REV_ONLY: 0x200000n,
  HEAP_SORT: 0x400000n,
  ALL_CHAINS: 0x800000n,
  OUT_MD: 0x1000000n,
  COPY_COMMENT: 0x2000000n,
  EQX: 0x4000000n,
  PAF_NO_HIT: 0x8000000n,
  NO_END_FLT: 0x10000000n,
  HARD_MLEVEL: 0x20000000n,
  SAM_HIT_ONLY: 0x40000000n,
  RMQ: 0x80000000n,
  QSTRAND: 0x100000000n,
  NO_INV: 0x200000000n,
  NO_HASH_NAME: 0x400000000n,
  SPLICE_OLD: 0x800000000n,
  SECONDARY_SEQ: 0x1000000000n,
  OUT_DS: 0x2000000000n,
  WEAK_PAIRING: 0x4000000000n,
  SR_RNA: 0x8000000000n,
  OUT_JUNC: 0x10000000000n,
  ADAPTIVE: 0x20000000000n,
  LRHQ: 0x40000000000n,
  HIFI: 0x80000000000n,
} as const;

export const MM_I = {
  HPC: 0x1,
  NO_SEQ: 0x2,
  NO_NAME: 0x4,
} as const;

export const VALID_PRESETS: ReadonlySet<string> = new Set<PresetName>([
  "map-ont",
  "lr",
  "lr:hq",
  "lr:hqae",
  "map-pb",
  "map10k",
  "map-hifi",
  "map-ccs",
  "map-iclr",
  "map-iclr-prerender",
  "sr",
  "short",
  "splice",
  "splice:hq",
  "splice:sr",
  "cdna",
  "asm5",
  "asm10",
  "asm20",
  "ava-ont",
  "ava-pb",
]);

export function splitUint64(v: bigint): [lo: number, hi: number] {
  const lo = Number(v & 0xffffffffn);
  const hi = Number((v >> 32n) & 0xffffffffn);
  return [lo, hi];
}

export function parseSizeNumber(val: number | string): number {
  if (typeof val === "number") {
    if (!Number.isFinite(val) || val < 0) {
      throw new Error(`Invalid numeric size: ${val}`);
    }
    return Math.round(val);
  }
  const s = val.trim();
  const m = /^([0-9]+(?:\.[0-9]+)?)\s*([kmgKMG])?$/.exec(s);
  if (!m) {
    throw new Error(`Invalid size string "${val}" (expected e.g. 500M, 4G, 200k, or integer)`);
  }
  const num = Number.parseFloat(m[1]);
  const suffix = (m[2] ?? "").toLowerCase();
  const mult = suffix === "g" ? 1e9 : suffix === "m" ? 1e6 : suffix === "k" ? 1e3 : 1;
  return Math.round(num * mult);
}

export function createDefaultBridgeOptions(): NormalizedBridgeOptions {
  return {
    preset: "",
    k: -1,
    w: -1,
    hpc: -1,
    idxNoSeq: -1,
    bucketBits: -1,
    miniBatchSize: -1,
    batchSize: -1,
    maxIntronLen: -1,
    bw: -1,
    bwLong: -1,
    maxGap: -1,
    maxFragLen: -1,
    minCnt: -1,
    minChainScore: -1,
    maxChainSkip: -1,
    maxChainIter: -1,
    bestN: -1,
    priRatio: -1,
    maskLevel: -1,
    maskLen: -1,
    a: -1,
    b: -1,
    q: -1,
    e: -1,
    q2: -1,
    e2: -1,
    scAmbi: -1,
    transition: -1,
    zdrop: -1,
    zdropInv: -1,
    endBonus: -1,
    minDpMax: -1,
    noncan: -1,
    juncBonus: -1,
    juncPen: -1,
    spliceStrand: -1,
    spliceFlank: -1,
    midOccFrac: -1,
    midOcc: -1,
    minMidOcc: -1,
    maxMidOcc: -1,
    occDist: -1,
    altDrop: -1,
    spscScale: -1,
    nThreads: 1,
    verbose: 0,
    setFlagsLo: 0,
    setFlagsHi: 0,
    clearFlagsLo: 0,
    clearFlagsHi: 0,
    juncBed: "",
    jumpBed: "",
    pass1Bed: "",
    spscFile: "",
    altFile: "",
    splitPrefix: "",
    rgLine: "",
  };
}

export function normalizeOptions(
  opts: AlignerOptions = {},
  defaults: { defaultCigar?: boolean } = {}
): NormalizedBridgeOptions {
  const out = createDefaultBridgeOptions();
  let setFlags = 0n;
  let clearFlags = 0n;

  if (opts.preset !== undefined) {
    if (!VALID_PRESETS.has(opts.preset)) {
      throw new Error(`Unknown minimap2 preset "${opts.preset}"`);
    }
    out.preset = opts.preset;
  }

  if (opts.k !== undefined) {
    if (opts.k < 1 || opts.k > 28) throw new Error(`k must be between 1 and 28 (got ${opts.k})`);
    out.k = opts.k | 0;
  }
  if (opts.w !== undefined) {
    if (opts.w < 1 || opts.w > 255) throw new Error(`w must be between 1 and 255 (got ${opts.w})`);
    out.w = opts.w | 0;
  }
  if (opts.hpc !== undefined) out.hpc = opts.hpc ? 1 : 0;
  if (opts.idxNoSeq !== undefined) out.idxNoSeq = opts.idxNoSeq ? 1 : 0;
  if (opts.bucketBits !== undefined) out.bucketBits = opts.bucketBits | 0;
  if (opts.batchSize !== undefined) out.batchSize = parseSizeNumber(opts.batchSize);
  if (opts.miniBatchSize !== undefined) out.miniBatchSize = parseSizeNumber(opts.miniBatchSize);

  const isAva = opts.preset === "ava-ont" || opts.preset === "ava-pb";
  const cigarOpt = opts.cigar !== undefined ? opts.cigar : (defaults.defaultCigar ?? !isAva);
  if (cigarOpt === "eqx") {
    setFlags |= MM_F.CIGAR | MM_F.OUT_CG | MM_F.EQX;
  } else if (cigarOpt) {
    setFlags |= MM_F.CIGAR | MM_F.OUT_CG;
  } else {
    clearFlags |= MM_F.CIGAR | MM_F.OUT_CG;
  }

  if (opts.tags) {
    if (opts.tags.cs === "long") {
      setFlags |= MM_F.OUT_CS | MM_F.OUT_CS_LONG | MM_F.CIGAR;
    } else if (opts.tags.cs === true || opts.tags.cs === "short") {
      setFlags |= MM_F.OUT_CS | MM_F.CIGAR;
      clearFlags |= MM_F.OUT_CS_LONG;
    } else if (opts.tags.cs === false) {
      clearFlags |= MM_F.OUT_CS | MM_F.OUT_CS_LONG;
    }
    if (opts.tags.ds) setFlags |= MM_F.OUT_DS | MM_F.CIGAR;
    if (opts.tags.md) setFlags |= MM_F.OUT_MD | MM_F.CIGAR;
  }

  if (opts.secondary) {
    if (opts.secondary.enabled === false) setFlags |= MM_F.NO_PRINT_2ND;
    else if (opts.secondary.enabled === true) clearFlags |= MM_F.NO_PRINT_2ND;
    if (opts.secondary.max !== undefined) out.bestN = opts.secondary.max | 0;
    if (opts.secondary.minRatio !== undefined) out.priRatio = opts.secondary.minRatio;
    if (opts.secondary.maskLevel !== undefined) out.maskLevel = opts.secondary.maskLevel;
    if (opts.secondary.maskLen !== undefined) out.maskLen = opts.secondary.maskLen | 0;
    if (opts.secondary.hardMaskLevel) setFlags |= MM_F.HARD_MLEVEL;
  }

  if (opts.splice) {
    const sp = opts.splice;
    if (sp.enabled) setFlags |= MM_F.SPLICE;
    if (sp.strand === "none") out.spliceStrand = 0;
    else if (sp.strand === "forward") out.spliceStrand = 1;
    else if (sp.strand === "reverse") out.spliceStrand = 2;
    else if (sp.strand === "both") out.spliceStrand = 3;

    if (sp.maxIntron !== undefined) out.maxIntronLen = sp.maxIntron | 0;
    if (sp.flank !== undefined) out.spliceFlank = sp.flank ? 1 : 0;
    if (sp.nonCanonicalPenalty !== undefined) out.noncan = sp.nonCanonicalPenalty | 0;
    if (sp.junctionBed) out.juncBed = sp.junctionBed;
    if (sp.jumpBed) out.jumpBed = sp.jumpBed;
    if (sp.pass1Bed) out.pass1Bed = sp.pass1Bed;
    if (sp.junctionBonus !== undefined) out.juncBonus = sp.junctionBonus | 0;
    if (sp.junctionPenalty !== undefined) out.juncPen = sp.junctionPenalty | 0;
    if (sp.spliceScores) out.spscFile = sp.spliceScores;
    if (sp.spliceScoreScale !== undefined) out.spscScale = sp.spliceScoreScale;
    if (sp.oldModel === true) setFlags |= MM_F.SPLICE_OLD;
    else if (sp.oldModel === false) clearFlags |= MM_F.SPLICE_OLD;
  }

  if (opts.sam) {
    if (opts.sam.readGroup) out.rgLine = opts.sam.readGroup;
    if (opts.sam.softClipSupplementary) setFlags |= MM_F.SOFTCLIP;
    if (opts.sam.longCigarTag) setFlags |= MM_F.LONG_CIGAR;
    if (opts.sam.secondarySeq) setFlags |= MM_F.SECONDARY_SEQ;
    if (opts.sam.copyComment) setFlags |= MM_F.COPY_COMMENT;
    if (opts.sam.noQual) setFlags |= MM_F.NO_QUAL;
    if (opts.sam.hitOnly) setFlags |= MM_F.SAM_HIT_ONLY;
  }

  if (opts.scoring) {
    const sc = opts.scoring;
    out.a = sc[0] | 0;
    out.b = sc[1] | 0;
    out.q = sc[2] | 0;
    out.e = sc[3] | 0;
    if (sc.length >= 6 && sc[4] !== undefined && sc[5] !== undefined) {
      out.q2 = sc[4] | 0;
      out.e2 = sc[5] | 0;
    } else {
      out.q2 = out.q;
      out.e2 = out.e;
    }
    if (sc.length >= 7 && sc[6] !== undefined) {
      out.scAmbi = sc[6] | 0;
    }
  }

  if (opts.transition !== undefined) out.transition = opts.transition | 0;
  if (opts.zdrop !== undefined) {
    if (Array.isArray(opts.zdrop)) {
      out.zdrop = opts.zdrop[0] | 0;
      out.zdropInv = opts.zdrop[1] | 0;
    } else {
      out.zdrop = opts.zdrop | 0;
      out.zdropInv = opts.zdrop | 0;
    }
  }
  if (opts.endBonus !== undefined) out.endBonus = opts.endBonus | 0;
  if (opts.minDpScore !== undefined) out.minDpMax = opts.minDpScore | 0;

  if (opts.bw !== undefined) out.bw = opts.bw | 0;
  if (opts.bwLong !== undefined) out.bwLong = opts.bwLong | 0;
  if (opts.maxGap !== undefined) out.maxGap = opts.maxGap | 0;
  if (opts.minCnt !== undefined) out.minCnt = opts.minCnt | 0;
  if (opts.minChainScore !== undefined) out.minChainScore = opts.minChainScore | 0;
  if (opts.maxChainSkip !== undefined) out.maxChainSkip = opts.maxChainSkip | 0;
  if (opts.maxChainIter !== undefined) out.maxChainIter = opts.maxChainIter | 0;
  if (opts.maxFragLen !== undefined) out.maxFragLen = opts.maxFragLen | 0;

  if (opts.midOcc !== undefined) {
    if (opts.midOcc < 1.0 && opts.midOcc > 0) {
      out.midOccFrac = opts.midOcc;
      out.midOcc = 0;
    } else {
      out.midOcc = Math.round(opts.midOcc);
    }
  }
  if (opts.midOccBounds) {
    out.minMidOcc = opts.midOccBounds[0] | 0;
    out.maxMidOcc = opts.midOccBounds[1] | 0;
  }
  if (opts.occDist !== undefined) out.occDist = opts.occDist | 0;

  if (opts.pairing === "no") setFlags |= MM_F.INDEPEND_SEG;
  else if (opts.pairing === "weak") {
    setFlags |= MM_F.WEAK_PAIRING;
    clearFlags |= MM_F.INDEPEND_SEG;
  } else if (opts.pairing === "strong") {
    clearFlags |= MM_F.INDEPEND_SEG | MM_F.WEAK_PAIRING;
  }

  if (opts.frag === true) setFlags |= MM_F.FRAG_MODE;
  else if (opts.frag === false) clearFlags |= MM_F.FRAG_MODE;

  if (opts.allChains) setFlags |= MM_F.ALL_CHAINS;
  if (opts.noDiag) setFlags |= MM_F.NO_DIAG;
  if (opts.noDual) setFlags |= MM_F.NO_DUAL;
  if (opts.noLongJoin) setFlags |= MM_F.NO_LJOIN;
  if (opts.forOnly) setFlags |= MM_F.FOR_ONLY;
  if (opts.revOnly) setFlags |= MM_F.REV_ONLY;
  if (opts.rmq === true) setFlags |= MM_F.RMQ;
  else if (opts.rmq === false) clearFlags |= MM_F.RMQ;
  if (opts.qstrand) setFlags |= MM_F.QSTRAND | MM_F.NO_INV;
  if (opts.adaptive) setFlags |= MM_F.ADAPTIVE;
  if (opts.pafNoHit) setFlags |= MM_F.PAF_NO_HIT;
  if (opts.writeJunc) setFlags |= MM_F.OUT_JUNC | MM_F.CIGAR;

  if (opts.altFile) out.altFile = opts.altFile;
  if (opts.altDrop !== undefined) out.altDrop = opts.altDrop;
  if (opts.splitPrefix) out.splitPrefix = opts.splitPrefix;

  if (opts.threads !== undefined) out.nThreads = Math.max(1, opts.threads | 0);
  if (opts.verbose !== undefined) out.verbose = opts.verbose | 0;

  if (opts.extraFlags !== undefined) {
    setFlags |= typeof opts.extraFlags === "bigint" ? opts.extraFlags : BigInt(opts.extraFlags);
  }
  if (opts.clearFlags !== undefined) {
    clearFlags |= typeof opts.clearFlags === "bigint" ? opts.clearFlags : BigInt(opts.clearFlags);
  }

  const [sLo, sHi] = splitUint64(setFlags);
  const [cLo, cHi] = splitUint64(clearFlags);
  out.setFlagsLo = sLo;
  out.setFlagsHi = sHi;
  out.clearFlagsLo = cLo;
  out.clearFlagsHi = cHi;

  return out;
}

/**
 * Tokenize a CLI string (respecting quotes) into argv tokens.
 */
function splitCliTokens(input: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = "";
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

/**
 * Parse standard minimap2 CLI flags (e.g. "-ax splice -uf -k14 --cs --secondary=no")
 * into typed AlignerOptions.
 */
export function fromCliFlags(cli: string | string[]): AlignerOptions {
  const tokens = Array.isArray(cli) ? [...cli] : splitCliTokens(cli);
  const opts: AlignerOptions = {};
  let aScore = 2;
  let bScore = 4;
  let q1 = 4;
  let e1 = 2;
  let q2 = 24;
  let e2 = 1;
  let hasScoring = false;

  const ensureSplice = () => (opts.splice ??= {});
  const ensureSecondary = () => (opts.secondary ??= {});
  const ensureTags = () => (opts.tags ??= {});
  const ensureSam = () => (opts.sam ??= {});

  const takeValue = (idx: number, inline?: string): [string, number] => {
    if (inline !== undefined && inline.length > 0) return [inline, idx];
    if (idx + 1 >= tokens.length) {
      throw new Error(`Missing argument for flag "${tokens[idx]}"`);
    }
    return [tokens[idx + 1], idx + 1];
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === "minimap2") continue;
    if (!tok.startsWith("-") || tok === "-") continue;

    if (tok.startsWith("--")) {
      const eqIdx = tok.indexOf("=");
      const name = eqIdx >= 0 ? tok.slice(2, eqIdx) : tok.slice(2);
      const val = eqIdx >= 0 ? tok.slice(eqIdx + 1) : undefined;

      switch (name) {
        case "cs": {
          const mode = val ?? "short";
          if (mode === "none") ensureTags().cs = false;
          else if (mode === "long") ensureTags().cs = "long";
          else ensureTags().cs = "short";
          break;
        }
        case "ds":
          ensureTags().ds = true;
          break;
        case "MD":
          ensureTags().md = true;
          break;
        case "eqx":
          opts.cigar = "eqx";
          break;
        case "secondary": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSecondary().enabled = v === "yes" || v === "y";
          break;
        }
        case "splice":
          ensureSplice().enabled = true;
          break;
        case "splice-flank": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().flank = v === "yes" || v === "y";
          break;
        }
        case "junc-bed": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().junctionBed = v;
          break;
        }
        case "junc-bonus": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().junctionBonus = Number.parseInt(v, 10);
          break;
        }
        case "junc-pen": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().junctionPenalty = Number.parseInt(v, 10);
          break;
        }
        case "spsc": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().spliceScores = v;
          break;
        }
        case "spsc-scale": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().spliceScoreScale = Number.parseFloat(v);
          break;
        }
        case "pass1": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().pass1Bed = v;
          break;
        }
        case "write-junc":
          opts.writeJunc = true;
          break;
        case "alt": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.altFile = v;
          break;
        }
        case "alt-drop": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.altDrop = Number.parseFloat(v);
          break;
        }
        case "frag": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.frag = v === "yes" || v === "y";
          break;
        }
        case "pairing": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          if (v === "strong" || v === "weak" || v === "no") opts.pairing = v;
          break;
        }
        case "dual": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          if (v === "no" || v === "n") opts.noDual = true;
          break;
        }
        case "rmq":
          opts.rmq = val ? val === "yes" || val === "y" : true;
          break;
        case "for-only":
          opts.forOnly = true;
          break;
        case "rev-only":
          opts.revOnly = true;
          break;
        case "qstrand":
          opts.qstrand = true;
          break;
        case "adaptive":
          opts.adaptive = true;
          break;
        case "paf-no-hit":
          opts.pafNoHit = true;
          break;
        case "sam-hit-only":
          ensureSam().hitOnly = true;
          break;
        case "secondary-seq":
          ensureSam().secondarySeq = true;
          break;
        case "idx-no-seq":
          opts.idxNoSeq = true;
          break;
        case "hard-mask-level":
          ensureSecondary().hardMaskLevel = true;
          break;
        case "all-chain":
          opts.allChains = true;
          break;
        case "no-long-join":
          opts.noLongJoin = true;
          break;
        case "no-self":
          opts.noDiag = true;
          break;
        case "split-prefix": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.splitPrefix = v;
          break;
        }
        case "max-intron-len": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          ensureSplice().maxIntron = parseSizeNumber(v);
          break;
        }
        case "max-chain-skip": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.maxChainSkip = Number.parseInt(v, 10);
          break;
        }
        case "max-chain-iter": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.maxChainIter = Number.parseInt(v, 10);
          break;
        }
        case "bucket-bits": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.bucketBits = Number.parseInt(v, 10);
          break;
        }
        case "mb-size": {
          const [v, ni] = takeValue(i, val);
          i = ni;
          opts.miniBatchSize = v;
          break;
        }
        case "sam":
          if (opts.cigar !== "eqx") opts.cigar = true;
          break;
        default:
          throw new Error(`Unsupported CLI option "--${name}"`);
      }
      continue;
    }

    // Short flags (may be clustered, e.g. -ax, -uf, -k14)
    const chars = tok.slice(1);
    for (let j = 0; j < chars.length; j++) {
      const ch = chars[j];
      const rest = chars.slice(j + 1);
      const takesArg = "xkwtgGFrnmMNpABbOEsCuIjfUeRjd".includes(ch);
      let arg = "";
      if (takesArg) {
        const [v, ni] = takeValue(i, rest.length > 0 ? rest : undefined);
        arg = v;
        i = ni;
        j = chars.length; // consumed rest of cluster
      }

      switch (ch) {
        case "a":
        case "c":
          if (opts.cigar !== "eqx") opts.cigar = true;
          break;
        case "S":
          ensureTags().cs = "long";
          break;
        case "H":
          opts.hpc = true;
          break;
        case "D":
          opts.noDiag = true;
          break;
        case "P":
          opts.allChains = true;
          break;
        case "X":
          opts.allChains = true;
          opts.noDiag = true;
          opts.noDual = true;
          opts.noLongJoin = true;
          break;
        case "Y":
          ensureSam().softClipSupplementary = true;
          break;
        case "y":
          ensureSam().copyComment = true;
          break;
        case "L":
          ensureSam().longCigarTag = true;
          break;
        case "Q":
          ensureSam().noQual = true;
          break;
        case "x":
          if (!VALID_PRESETS.has(arg)) throw new Error(`Unknown preset "${arg}"`);
          opts.preset = arg as PresetName;
          break;
        case "k":
          opts.k = Number.parseInt(arg, 10);
          break;
        case "w":
          opts.w = Number.parseInt(arg, 10);
          break;
        case "t":
          opts.threads = Number.parseInt(arg, 10);
          break;
        case "I":
          opts.batchSize = arg;
          break;
        case "K":
          opts.miniBatchSize = arg;
          break;
        case "g":
          opts.maxGap = parseSizeNumber(arg);
          break;
        case "G":
          ensureSplice().maxIntron = parseSizeNumber(arg);
          break;
        case "F":
          opts.maxFragLen = parseSizeNumber(arg);
          break;
        case "r": {
          const parts = arg.split(",");
          opts.bw = parseSizeNumber(parts[0]);
          if (parts[1]) opts.bwLong = parseSizeNumber(parts[1]);
          break;
        }
        case "n":
          opts.minCnt = Number.parseInt(arg, 10);
          break;
        case "m":
          opts.minChainScore = Number.parseInt(arg, 10);
          break;
        case "N":
          ensureSecondary().max = Number.parseInt(arg, 10);
          break;
        case "p":
          ensureSecondary().minRatio = Number.parseFloat(arg);
          break;
        case "M":
          ensureSecondary().maskLevel = Number.parseFloat(arg);
          break;
        case "A":
          aScore = Number.parseInt(arg, 10);
          hasScoring = true;
          break;
        case "B":
          bScore = Number.parseInt(arg, 10);
          hasScoring = true;
          break;
        case "b":
          opts.transition = Number.parseInt(arg, 10);
          break;
        case "O": {
          const parts = arg.split(",");
          q1 = Number.parseInt(parts[0], 10);
          q2 = parts[1] ? Number.parseInt(parts[1], 10) : q1;
          hasScoring = true;
          break;
        }
        case "E": {
          const parts = arg.split(",");
          e1 = Number.parseInt(parts[0], 10);
          e2 = parts[1] ? Number.parseInt(parts[1], 10) : e1;
          hasScoring = true;
          break;
        }
        case "z": {
          const parts = arg.split(",");
          const z1 = Number.parseInt(parts[0], 10);
          opts.zdrop = parts[1] ? [z1, Number.parseInt(parts[1], 10)] : z1;
          break;
        }
        case "s":
          opts.minDpScore = Number.parseInt(arg, 10);
          break;
        case "C":
          ensureSplice().nonCanonicalPenalty = Number.parseInt(arg, 10);
          break;
        case "u":
          if (arg === "f") ensureSplice().strand = "forward";
          else if (arg === "r") ensureSplice().strand = "reverse";
          else if (arg === "b") ensureSplice().strand = "both";
          else if (arg === "n") ensureSplice().strand = "none";
          else throw new Error(`Unrecognized splice strand "${arg}"`);
          break;
        case "J":
          ensureSplice().oldModel = Number.parseInt(arg, 10) === 0;
          break;
        case "j":
          ensureSplice().jumpBed = arg;
          break;
        case "f":
          opts.midOcc = Number.parseFloat(arg);
          break;
        case "U": {
          const parts = arg.split(",");
          opts.midOccBounds = [
            Number.parseInt(parts[0], 10),
            parts[1] ? Number.parseInt(parts[1], 10) : Number.parseInt(parts[0], 10),
          ];
          break;
        }
        case "e":
          opts.occDist = parseSizeNumber(arg);
          break;
        case "R":
          ensureSam().readGroup = arg;
          break;
        case "d":
          opts.indexOut = arg;
          break;
        default:
          throw new Error(`Unsupported short CLI flag "-${ch}"`);
      }
    }
  }

  if (hasScoring) {
    opts.scoring = [aScore, bScore, q1, e1, q2, e2];
  }
  return opts;
}

