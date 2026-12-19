---
name: minimap2-js
description: >-
  Aligns DNA/RNA sequences, FASTA/FASTQ files, paired-end reads, spliced transcripts,
  and genome assemblies in JavaScript or TypeScript using the `minimap2-js` npm package
  (Native N-API + WebAssembly). Use when writing Node.js, browser, or Web Worker code
  that maps nucleotide sequences, builds or inspects `.mmi` indexes, converts minimap2 CLI
  commands to JS, or processes PAF/SAM/FASTA/FASTQ alignments. Do not use for protein
  sequence alignment or pure C/Python `mappy` tasks.
---

# `minimap2-js` Agent Skill

Use `minimap2-js` (`npm i minimap2-js`) to run minimap2 v2.31 alignments in Node.js (native N-API + multi-threading, with automatic WASM fallback) and browsers (SIMD WebAssembly + Web Worker, zero `node:*` imports).

## 1. Runtime & Import Rules

- **Node.js (ESM or CJS) / Universal:** `import { ... } from "minimap2-js";`
- **Browser / Vite / Web Worker / Edge:** `import { ... } from "minimap2-js/browser";`
  - Never pass local filesystem path strings in browser code; pass `File`, `Blob`, `Uint8Array`, `ArrayBuffer`, or `SequenceRecord[]`.

## 2. Choose the Right API

| Need | Use | Reference |
| :--- | :--- | :--- |
| One-off in-memory or single-query alignment | `await align(ref, query, opts)` | [API Cheatsheet](./references/api-cheatsheet.md) |
| Reuse an index across many reads / streams | `await using aln = await Aligner.create(ref, opts)` | [API Cheatsheet](./references/api-cheatsheet.md) |
| File-to-file (`PAF`/`SAM`/`BED junc`) or large genomes | `await alignFiles({ reference, query, format, output })` | [Presets & Workflows](./references/presets-and-workflows.md) |
| Prebuild `.mmi` index (file or `Uint8Array`) | `await buildIndex(ref, outPathOrNull, opts)` | [Presets & Workflows](./references/presets-and-workflows.md) |
| Inspect `.mmi` header without loading buckets | `await inspectIndex(pathOrBytes)` | [API Cheatsheet](./references/api-cheatsheet.md) |
| All-vs-all read overlap (`ava-ont` / `ava-pb`) | `await overlap(readsPath, opts)` | [Presets & Workflows](./references/presets-and-workflows.md) |
| Self-homology dotplot (`-D -P`) | `await selfAlign(refPath, opts)` | [Presets & Workflows](./references/presets-and-workflows.md) |
| 2-pass short-read RNA-seq (`splice:sr`) | `await alignSpliceTwoPass(opts)` | [Presets & Workflows](./references/presets-and-workflows.md) |
| Port an existing `minimap2` CLI command | `fromCliFlags("-ax splice -uf -k14 --cs")` | [API Cheatsheet](./references/api-cheatsheet.md) |

## 3. Critical Rules & Pitfalls

1. **Always release native/WASM memory:** Use `await using aligner = await Aligner.create(...)` (Node 22+ / TS 5.2+) or `try { ... } finally { await aligner.close(); }`.
2. **Coordinates are 0-based half-open `[refStart, refEnd)` and `[queryStart, queryEnd)`** (matching PAF). `strand` is `1 | -1` (not `"+" | "-"`). `toSAM()` automatically converts `refStart` to 1-based SAM `POS`.
3. **Prebuilt `.mmi` indexes bake in `k`, `w`, and `hpc`:** Always check compatibility with `await inspectIndex(mmiPath)` before assuming runtime `k`/`w`/`hpc` overrides apply.
4. **Large genomes & WASM memory:**
   - In Node.js, `"auto"` picks `"native"` (64-bit RAM, supports multi-GB human `.mmi` indexes).
   - In WASM, `batchSize` is capped at `250_000_000` bp automatically for multi-part FASTA chunking, and single `.mmi` files >1.2 GB are rejected — pass the FASTA file instead or use `backend: "native"` in Node.
5. **Paired-end reads (`sr`):** Pass `[read1, read2]` to `aligner.map([r1, r2])` or `query: ["R1.fq.gz", "R2.fq.gz"]` to `alignFiles()`. Check `hit.readNum` (`1` or `2`).
6. **Spliced RNA-seq:** Set `splice: { strand: "forward" }` for stranded Iso-Seq / direct RNA (`-uf`), `k: 14` for noisy ONT direct RNA, and `splice: { flank: false }` for SIRV controls.

## 4. Examples & Verification

- Runnable Node example: [examples/node-align.mjs](./examples/node-align.mjs)
- Browser TypeScript example: [examples/browser-align.ts](./examples/browser-align.ts)
- After writing code that uses `minimap2-js`, verify by running it (e.g. `node script.mjs`) and checking:
  - `getBackendInfo()` reports the expected backend (`native`, `wasm`, or `wasm-worker`).
  - Every `Aligner` created is closed (`isClosed === true` or `await using`).
  - Alignment hits have expected `contig`, `strand` (`1 | -1`), and `cigarString` (when `cigar !== false`).

