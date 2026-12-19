# `minimap2-js` API Reference

## Entry Points

| Import Path | Target Runtime | Notes |
| :--- | :--- | :--- |
| `"minimap2-js"` | Node.js (ESM & CJS) + bundlers | Auto-selects Native N-API in Node, WASM in browser via `"browser"` export condition |
| `"minimap2-js/browser"` | Browsers, Web Workers, Edge | Strictly zero `node:*` imports; defaults to `"wasm-worker"` when `Worker` exists |
| `"minimap2-js/wasm"` | Direct WASM engine | Exports `WasmBackendEngine`, `getWasmBackend`, `DEFAULT_WASM_BATCH_SIZE` |

---

## High-Level Functions

### `align(reference, query, options?)`

One-liner that creates a temporary `Aligner`, maps `query`, closes the index, and returns `Promise<Alignment[]>`.

- **`reference`**: `string` (file path, raw DNA, or FASTA text) | `{ path: string }` | `SequenceRecord` | `SequenceRecord[]` | `Uint8Array` | `ArrayBuffer` | `Blob`
- **`query`**: `string` | `SequenceRecord` | `[read1, read2]` (paired-end FR)
- **`options`**: `AlignerOptions`

### `alignFiles(options)`

High-throughput file-to-file or streaming alignment. Supports plain & `.gz` FASTA/FASTQ, `.mmi` indexes, paired-end `[r1, r2]`, and automatic multi-part `--split-prefix` merging for large genomes.

```ts
await alignFiles({
  reference: "ref.fa.gz",
  query: ["r1.fq.gz", "r2.fq.gz"],
  preset: "sr",
  format: "sam", // "paf" | "sam" | "junc" | "objects"
  output: "out.sam", // omit to collect lines or stream via onLine(line)
  threads: 4,
});
```

Returns `Promise<string[]>` (populated when both `output` and `onLine` are omitted).

### `buildIndex(reference, outPath, options?)`

Pre-builds a `.mmi` index file on disk (when `outPath: string` is passed) or returns `Promise<Uint8Array>` (when `outPath` is `null`, e.g., in browsers or `buildIndexBytes()` in `minimap2-js/browser`).

### `overlap(reads, options?)`

All-vs-all long-read overlapping (`preset?: "ava-ont" | "ava-pb"`, defaults to `"ava-ont"` and `cigar: false`). Returns `Promise<string[]>` of PAF lines (or writes to `output` / streams via `onLine`).

### `selfAlign(reference, options?)`

Self-homology / dotplot alignment (`noDiag: true`, `allChains: true`).

### `alignSpliceTwoPass(options)`

Automated 2-pass spliced alignment (ideal for `preset: "splice:sr"`):
1. Pass 1 runs with `writeJunc: true` into a temporary BED file.
2. Pass 2 aligns with `splice.pass1Bed` set and removes the temporary file.

---

## `Aligner` Class

### `Aligner.create(reference, options?)`

Builds or loads an index asynchronously and returns `Promise<Aligner>`.

### Properties

| Property | Type | Description |
| :--- | :--- | :--- |
| `backend` | `"native" \| "wasm" \| "wasm-worker"` | Active execution backend |
| `k` | `number` | Minimizer k-mer size |
| `w` | `number` | Minimizer window size |
| `isHpc` | `boolean` | Whether homopolymer-compressed minimizers are enabled |
| `hasSeq` | `boolean` | Whether packed reference sequences are stored in the index |
| `isMultipart` | `boolean` | Whether the reference was split into multiple index parts |
| `contigCount` | `number` | Number of reference sequences in the loaded index |
| `isClosed` | `boolean` | Whether `close()` has been called |

### Methods

- `map(query: QueryInput, options?: MapRequestOptions): Promise<Alignment[]>` — Async single-end or paired-end `[r1, r2]` alignment.
- `mapSync(query: QueryInput, options?: MapRequestOptions): Alignment[]` — Synchronous mapping (available on `"native"` and `"wasm"` backends; throws on `"wasm-worker"`).
- `mapStream(source, options?: MapRequestOptions): AsyncGenerator<ReadAlignments>` — Streams reads from a file path, `[r1Path, r2Path]`, `Uint8Array`, `Blob`/`File`, `ReadableStream`, or `AsyncIterable<SequenceRecord>`.
- `mapFiles(query, { format?, output?, onLine? }): Promise<void>` — Maps query file(s) using the loaded index (or standalone split-merge if `isMultipart`).
- `getContigs(): Promise<ContigInfo[]>` — Returns `Array<{ name, length, isAlt }>`.
- `getSequence(contig: string, start?: number, end?: number): Promise<string | null>` — Extracts reference subsequence `[start, end)` (returns `null` if missing or `idxNoSeq` is set).
- `saveIndex(outPath: string): Promise<void>` — Writes `.mmi` to disk (Node.js).
- `exportIndexBytes(): Promise<Uint8Array>` — Exports `.mmi` bytes in memory (WASM / Browser).
- `close(): Promise<void>` — Releases C/WASM memory (idempotent; also invoked by `await using` via `Symbol.asyncDispose`).

---

## `Alignment` Class

All coordinates are **0-based, half-open `[start, end)`** (matching PAF and `mappy`).

| Field / Method | Type | Description |
| :--- | :--- | :--- |
| `contig` | `string` | Reference sequence name |
| `contigLength` | `number` | Reference sequence length |
| `refStart`, `refEnd` | `number` | 0-based start/end on reference |
| `queryStart`, `queryEnd` | `number` | 0-based start/end on query |
| `strand` | `1 \| -1` | `1` for forward (`+`), `-1` for reverse (`-`) |
| `transStrand` | `1 \| -1 \| 0` | Transcript strand for spliced alignments (`0` if unknown) |
| `mapq` | `number` | Mapping quality (0–60) |
| `score` | `number` | DP alignment score |
| `mlen` | `number` | Number of matching bases |
| `blen` | `number` | Alignment block length (matches + indels) |
| `nm` | `number` | Edit distance (mismatches + indels + ambiguous bases) |
| `isPrimary` | `boolean` | `true` if primary alignment |
| `readNum` | `number` | `1` for read 1 (or single-end), `2` for read 2 |
| `cigarRaw` | `Uint32Array` | Packed 32-bit CIGAR operations (`(len << 4) \| op`) |
| `cigar` | `Array<[number, CigarOpCode]>` | Decoded CIGAR tuples, e.g. `[[10, "="], [2, "I"]]` |
| `cigarString` | `string` | Formatted CIGAR string, e.g. `"10=2I"` (empty if `cigar: false`) |
| `cs`, `ds`, `md` | `string` | Optional difference tags (empty unless requested) |
| `toPAF(queryName?, queryLength?)` | `string` | Format as PAF record |
| `toSAM(queryName?, querySeq?, queryQual?)` | `string` | Format as SAM alignment record |

---

## `AlignerOptions`

- **Indexing:** `preset`, `k` (1–28), `w` (1–255), `hpc`, `idxNoSeq`, `bucketBits`, `batchSize` (`number | "4G" | "250M"`), `miniBatchSize`, `indexOut`
- **Alignment & Output:** `cigar` (`true | "eqx" | false`), `tags: { cs, ds, md }`, `secondary: { enabled, max, minRatio, maskLevel, maskLen, hardMaskLevel }`, `scoring: [a, b, q, e, q2?, e2?, scAmbi?]`, `transition`, `zdrop`, `endBonus`, `minDpScore`
- **Chaining & Pairing:** `bw`, `bwLong`, `maxGap`, `minCnt`, `minChainScore`, `maxChainSkip`, `maxChainIter`, `maxFragLen`, `midOcc`, `midOccBounds`, `occDist`, `pairing` (`"strong" | "weak" | "no"`), `frag`, `allChains`, `noDiag`, `noDual`, `noLongJoin`, `forOnly`, `revOnly`, `rmq`, `qstrand`, `adaptive`, `pafNoHit`, `writeJunc`
- **Splicing:** `splice: { enabled, strand, maxIntron, flank, nonCanonicalPenalty, junctionBed, jumpBed, pass1Bed, junctionBonus, junctionPenalty, spliceScores, spliceScoreScale, oldModel }`
- **SAM:** `sam: { readGroup, softClipSupplementary, longCigarTag, secondarySeq, copyComment, noQual, hitOnly }`
- **ALT & Split:** `altFile`, `altDrop`, `splitPrefix`
- **Runtime:** `threads`, `verbose` (0–3), `backend` (`"auto" | "native" | "wasm" | "wasm-worker"`), `maxWasmMemoryMB`, `extraFlags`, `clearFlags`

---

## Utilities

- `inspectIndex(source)` / `inspectIndexBytes(bytes)` — Reads `.mmi` header (`w`, `k`, `bucketBits`, `contigCount`, `isHpc`, `hasSeq`, `contigs`) without loading hash buckets.
- `parseFastx(source, { readComment? })` — Async generator for plain or `.gz` FASTA/FASTQ (`string`, `Uint8Array`, `ArrayBuffer`, `Blob`, `ReadableStream`).
- `formatFasta(records)` — Formats `SequenceRecord[]` as FASTA text.
- `revcomp(seq)` — IUPAC-aware, case-preserving reverse complement (`U` → `A`).
- `fromCliFlags(cli)` — Parses minimap2 CLI flag strings/arrays into `AlignerOptions`.
- `normalizeOptions(opts)` — Validates and converts `AlignerOptions` to bridge struct.
- `formatSamHeader(contigs, { version?, readGroup?, commandLine? })` — Generates SAM `@HD`/`@SQ`/`@RG`/`@PG` header lines.
- `parseCigarString(cigar)` / `formatCigarString(raw)` — CIGAR conversion helpers.
- `resolveBackend(preference?)` / `getBackendInfo(preference?)` — Inspect or select backend.

