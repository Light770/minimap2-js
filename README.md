# minimap2-js

[![npm version](https://img.shields.io/npm/v/minimap2-js.svg)](https://www.npmjs.com/package/minimap2-js)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Versatile, zero-compile JavaScript & TypeScript bindings for **minimap2 (v2.31-r1302)** combining a **Native Node-API (N-API)** addon and a **WebAssembly (WASM + Web Worker)** engine with automatic smart switching.

![minimap2-js — Native Node-API and SIMD WebAssembly architecture](https://raw.githubusercontent.com/Light770/minimap2-js/main/assets/architecture.png)

- **Works everywhere:** Runs at native C speed with 64-bit memory & multi-threading in Node.js, and falls back seamlessly to SIMD-accelerated WebAssembly (`-msimd128`) in browsers, Web Workers, and platforms without a native binary.
- **Small sequences to human genomes:** Align short oligos/amplicons in memory, stream `.fq.gz` files, or map against multi-GB `.mmi` indexes and multi-part `--split-prefix` references.
- **Full minimap2 feature set:** All 21 preset names & aliases (`map-ont`, `lr:hq`, `map-pb`, `map-hifi`, `sr`, `splice`, `splice:hq`, `splice:sr`, `asm5`/`10`/`20`, `ava-ont`/`pb`), paired-end FR mapping, `cs`/`ds`/`MD` tags, `--eqx`, BED12 junctions, 2-pass `splice:sr`, and CLI flag translation (`fromCliFlags()`).
- **Zero-config `npm install`:** Prebuilt native + WASM binaries — no C++ compiler or Emscripten required for users.

---

## Installation

```sh
npm i minimap2-js
```

---

## 30-Second Quick Start

### 1. In-Memory Alignment (Node.js & Browsers)

```ts
import { align } from "minimap2-js";

const hits = await align(
  { name: "ref1", seq: "GATCACAGGTCTATCACCCTATTAACCACTCACGGGAGCTCTCC..." },
  "GATCACAGGTCTATCACCCTATTAACCACTCACGGGAGCTCTCC...",
  { preset: "map-ont", tags: { cs: "short" } }
);

for (const hit of hits) {
  console.log({
    contig: hit.contig,
    refStart: hit.refStart,     // 0-based inclusive
    refEnd: hit.refEnd,         // 0-based exclusive
    strand: hit.strand,         // 1 or -1
    mapq: hit.mapq,
    cigar: hit.cigarString,
    cs: hit.cs,
  });
}
```

### 2. Reusable `Aligner` + Streaming `.fq.gz` Files (Node.js)

```ts
import { Aligner } from "minimap2-js";

await using aligner = await Aligner.create("reference.fa.gz", {
  preset: "splice:hq",
  splice: { strand: "forward", junctionBed: "gencode.bed12" },
  tags: { cs: "short", md: true },
  threads: 4,
});

for await (const { query, alignments } of aligner.mapStream("reads.fq.gz")) {
  for (const hit of alignments) {
    console.log(hit.toPAF(query.name, query.seq.length));
  }
}
```

### 3. Paired-End Short Reads (`sr`) to SAM

```ts
import { alignFiles } from "minimap2-js";

await alignFiles({
  reference: "GRCh38.mmi",
  query: ["reads_R1.fq.gz", "reads_R2.fq.gz"],
  preset: "sr",
  format: "sam",
  sam: { readGroup: "@RG\\tID:s1\\tSM:sample1" },
  output: "aligned.sam",
  threads: 8,
});
```

### 4. Browser / Vite / React (`minimap2-js/browser`)

Bundlers resolve `"browser"` automatically, or import explicitly from `"minimap2-js/browser"` (guaranteed zero `node:*` imports, runs off the main UI thread in a Web Worker):

```ts
import { Aligner, parseFastx } from "minimap2-js/browser";

// refFile & readsFile can be browser File / Blob / Uint8Array / SequenceRecord[]
await using aligner = await Aligner.create(refFile, { preset: "map-ont" });
for await (const read of parseFastx(readsFile)) {
  const hits = await aligner.map(read);
  console.log(read.name, hits);
}
```

---

## Preset Quick Reference

| Preset | Domain | Key Behavior |
| :--- | :--- | :--- |
| `map-ont` / `lr` | Oxford Nanopore genomic reads *(default)* | `k=15, w=10` |
| `lr:hq` | Nanopore Q20+ / accurate long reads | `k=19, w=19`, `MM_F_LRHQ` |
| `map-pb` / `map10k` | PacBio CLR genomic reads | `k=19, w=10`, HPC minimizers |
| `map-hifi` / `map-ccs` | PacBio HiFi / CCS reads | `k=19, w=19`, `MM_F_HIFI` |
| `sr` / `short` | Short genomic reads (SE / paired-end FR) | `k=21, w=11`, fragment pairing |
| `splice` / `cdna` | Long-read RNA-seq / cDNA | `k=15, w=5`, splice-aware (`bwLong=200k`) |
| `splice:hq` | PacBio Iso-Seq / Kinnex | `k=15, w=5`, tuned for accurate RNA reads |
| `splice:sr` | Short-read RNA-seq | `k=15, w=5`, paired-end spliced |
| `asm5` / `asm10` / `asm20` | Assembly-to-reference (~0.1% / 1% / 5-10% div) | `RMQ` chaining, `bestN=50` |
| `ava-ont` / `ava-pb` | All-vs-all long-read overlapping | `cigar: false`, skips self & dual |

---

## Documentation

- [API Reference](./docs/API.md) — Every export, class, method, option, and type
- [Workflow Guides](./docs/GUIDES.md) — Recipes for large genomes, RNA-seq, 2-pass splicing, paired-end, browser workers, & CLI migration
- [Backends & Smart Switching](./docs/BACKENDS.md) — Native N-API vs WASM/Worker routing, memory limits, and prebuilds
- [Upstream Use Cases Mapping](./docs/USE_CASES.md) — Full mapping from `minimap2` v2.31 CLI/C/mappy to `minimap2-js`

---

## Using with AI Coding Agents (Agent Skill)

`minimap2-js` ships a ready-to-use **Agent Skill** at [`skills/minimap2-js/`](./skills/minimap2-js/SKILL.md) (compatible with Antigravity, Claude Code, Codex, Cursor, and any [Agent Skills](https://agentskills.io)-compatible agent) so AI assistants can use `minimap2-js` accurately without guessing flags or coordinate conventions.

Copy it into your project or global skills folder after installing:

```sh
# Project-local (Antigravity / universal .agents/)
cp -r node_modules/minimap2-js/skills/minimap2-js .agents/skills/minimap2-js

# Or global Antigravity config
cp -r node_modules/minimap2-js/skills/minimap2-js ~/.gemini/config/skills/minimap2-js

# Or Claude Code
cp -r node_modules/minimap2-js/skills/minimap2-js .claude/skills/minimap2-js
```

---

## Building from Source

```sh
git clone --recursive https://github.com/Light770/minimap2-js.git
cd minimap2-js
npm install
npm run build
npm test
```

---

## Credits

Built on top of Heng Li's [minimap2](https://github.com/lh3/minimap2) (`v2.31-r1302`), included as a git submodule under `vendor/minimap2`.
