# `minimap2-js` Guides & Recipes

## 1. In-Memory Alignment & Base-Level Diffs (`cs`, `ds`, `MD`, `--eqx`)

```ts
import { Aligner } from "minimap2-js";

await using aligner = await Aligner.create(
  [
    { name: "chr1", seq: "ACGTACGT..." },
    { name: "chr2", seq: "TTTTGGGG..." },
  ],
  {
    preset: "map-ont",
    cigar: "eqx", // uses =/X instead of M
    tags: { cs: "long", ds: true, md: true },
  }
);

const hits = await aligner.map({ name: "read1", seq: "ACGTACGT..." });
console.log(hits[0].cigarString, hits[0].cs, hits[0].md);

// Extract a reference slice directly from the index
const slice = await aligner.getSequence("chr1", 0, 100);
```

---

## 2. Large Genomes (Prebuilt `.mmi` & Multi-Part Split-Merge)

Building an index for a human genome takes a couple of minutes; save it once to `.mmi` and reuse it across runs:

```ts
import { Aligner, buildIndex, inspectIndex } from "minimap2-js";

// Build once (Node.js native backend uses 64-bit RAM + pthreads)
await buildIndex("GRCh38.fa.gz", "GRCh38-hifi.mmi", {
  preset: "map-hifi",
  threads: 8,
});

// Verify baked-in k/w/hpc before mapping
const info = await inspectIndex("GRCh38-hifi.mmi");
console.log(info.k, info.w, info.isHpc, info.contigCount);

// Map against the prebuilt .mmi
await using aligner = await Aligner.create("GRCh38-hifi.mmi", {
  preset: "map-hifi",
  threads: 8,
});
```

If memory is constrained, set `batchSize` (e.g., `"1G"` or `"250M"`). `alignFiles()` automatically performs multi-part indexing and `--split-prefix` merging so SAM `@SQ` headers and MAPQs remain accurate:

```ts
await alignFiles({
  reference: "huge_genome.fa.gz",
  query: "reads.fq.gz",
  preset: "map-ont",
  batchSize: "500M",
  format: "sam",
  output: "aligned.sam",
});
```

---

## 3. Paired-End Short Reads (`sr`)

```ts
import { Aligner, alignFiles } from "minimap2-js";

// File-to-file paired-end
await alignFiles({
  reference: "ref.fa",
  query: ["R1.fq.gz", "R2.fq.gz"],
  preset: "sr",
  maxFragLen: 800,
  format: "sam",
  output: "pe.sam",
  threads: 8,
});

// In-memory paired-end
await using aligner = await Aligner.create("ref.fa", { preset: "sr" });
const hits = await aligner.map([read1Seq, read2Seq]);
const r1Hits = hits.filter((h) => h.readNum === 1);
const r2Hits = hits.filter((h) => h.readNum === 2);
```

---

## 4. Spliced RNA-Seq (Long Reads, Direct RNA, & 2-Pass `splice:sr`)

```ts
import { Aligner, alignSpliceTwoPass } from "minimap2-js";

// Nanopore Direct RNA (stranded forward, shorter k=14 for terminal exons)
await using drna = await Aligner.create("genome.fa", {
  preset: "splice",
  k: 14,
  splice: { strand: "forward", maxIntron: 200_000, junctionBed: "anno.bed12" },
});

// SIRV synthetic RNA controls (disable conserved flank modeling)
await using sirv = await Aligner.create("SIRV.fa", {
  preset: "splice",
  splice: { flank: false },
});

// Automated 2-pass short-read RNA-seq
await alignSpliceTwoPass({
  reference: "genome.fa",
  query: ["rna_R1.fq.gz", "rna_R2.fq.gz"],
  preset: "splice:sr",
  splice: { jumpBed: "anno.bed12" },
  format: "sam",
  output: "rna_2pass.sam",
  threads: 8,
});
```

---

## 5. Assembly Alignment, Read Overlap, & Self-Homology

```ts
import { alignFiles, overlap, selfAlign } from "minimap2-js";

// Assembly-to-reference with cs tag for variant calling
await alignFiles({
  reference: "ref.fa",
  query: "assembly.fa",
  preset: "asm5",
  tags: { cs: "short" },
  output: "asm.paf",
});

// All-vs-all long-read overlap (ava-ont / ava-pb)
const overlaps = await overlap("reads.fq.gz", { preset: "ava-ont" });

// Self-homology dotplot (-D -P)
const selfHits = await selfAlign("genome.fa", { k: 19, w: 19, minChainScore: 200 });
```

---

## 6. Browser & Web Worker Usage

Use `minimap2-js/browser` (or rely on bundler `"browser"` export resolution). No COOP/COEP headers are required:

```ts
import { Aligner, buildIndexBytes, getBackendInfo, parseFastx } from "minimap2-js/browser";

const info = await getBackendInfo(); // { backend: "wasm-worker", simd: "wasm-simd128", ... }

// Build a downloadable .mmi in the browser
const mmiBytes = await buildIndexBytes(refFile, { preset: "map-ont" });

// Align File/Blob in Web Worker without blocking the UI
await using aligner = await Aligner.create(mmiBytes, { preset: "map-ont" });
for await (const rec of parseFastx(fastqFile)) {
  const hits = await aligner.map(rec);
  console.log(rec.name, hits[0]?.contig, hits[0]?.refStart);
}
```

---

## 7. Migrating from `minimap2` CLI Commands

Paste any existing CLI flag string into `fromCliFlags()`:

```ts
import { Aligner, fromCliFlags } from "minimap2-js";

const opts = fromCliFlags("-ax splice -uf -k14 --cs=long --secondary=no");
await using aligner = await Aligner.create("ref.fa", opts);
```

