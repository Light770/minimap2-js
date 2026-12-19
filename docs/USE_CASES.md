# Minimap2 Use Cases & `minimap2-js` Equivalents

This document catalogs every use case of upstream `minimap2` (v2.31) and shows how each maps to `minimap2-js`.

## 1. Presets (`-x`)

| Domain | CLI Preset | `minimap2-js` Preset | Key Parameters Set |
| :--- | :--- | :--- | :--- |
| Oxford Nanopore genomic reads *(default)* | `-x map-ont` / `lr` | `preset: "map-ont"` | `k=15, w=10` |
| Nanopore Q20+ / accurate long reads | `-x lr:hq` | `preset: "lr:hq"` | `k=19, w=19`, `MM_F_LRHQ` |
| High-quality assembly evaluation | `-x lr:hqae` | `preset: "lr:hqae"` | `k=25, w=51`, `MM_F_RMQ`, `bestN=100` |
| PacBio CLR genomic reads | `-x map-pb` / `map10k` | `preset: "map-pb"` | `k=19, w=10`, HPC minimizers (`MM_I_HPC`) |
| PacBio HiFi / CCS genomic reads | `-x map-hifi` / `map-ccs` | `preset: "map-hifi"` | `k=19, w=19`, `MM_F_HIFI`, `minDpMax=200` |
| Illumina Complete Long Reads | `-x map-iclr` | `preset: "map-iclr"` | `k=19, transition=4` |
| Illumina Complete Long Reads (prerender) | `-x map-iclr-prerender` | `preset: "map-iclr-prerender"` | `k=15, transition=1` |
| Short genomic reads (SE / PE) | `-x sr` / `short` | `preset: "sr"` | `k=21, w=11`, `MM_F_SR \| MM_F_FRAG_MODE`, FR pairing |
| Long-read RNA-seq / cDNA | `-x splice` / `cdna` | `preset: "splice"` | `k=15, w=5`, `MM_F_SPLICE`, `bw_long=200000` |
| Accurate long-read RNA-seq (Iso-Seq / Kinnex) | `-x splice:hq` | `preset: "splice:hq"` | `k=15, w=5`, `MM_F_SPLICE`, tuned gap/noncan |
| Short-read RNA-seq | `-x splice:sr` | `preset: "splice:sr"` | `k=15, w=5`, `MM_F_SR_RNA \| MM_F_FRAG_MODE` |
| Assembly-to-ref (<1% divergence) | `-x asm5` | `preset: "asm5"` | `k=19, w=19`, `MM_F_RMQ`, `a=1, b=19` |
| Assembly-to-ref (~1-5% divergence) | `-x asm10` | `preset: "asm10"` | `k=19, w=19`, `MM_F_RMQ`, `a=1, b=9` |
| Assembly-to-ref (~5-10% divergence) | `-x asm20` | `preset: "asm20"` | `k=19, w=10`, `MM_F_RMQ`, `a=1, b=4` |
| Nanopore all-vs-all read overlap | `-x ava-ont` | `preset: "ava-ont"` | `k=15, w=5`, `MM_F_ALL_CHAINS \| MM_F_NO_DIAG \| MM_F_NO_DUAL` |
| PacBio CLR all-vs-all read overlap | `-x ava-pb` | `preset: "ava-pb"` | `k=19, w=5`, HPC + all-vs-all flags |

---

## 2. Core Workflows

### A. Long Genomic Reads Against Reference
**CLI:**
```sh
minimap2 -ax map-ont --cs ref.fa reads.fq.gz > aln.sam
```
**JS:**
```ts
await alignFiles({
  reference: "ref.fa",
  query: "reads.fq.gz",
  preset: "map-ont",
  format: "sam",
  tags: { cs: "short" },
  output: "aln.sam",
});
```

### B. Paired-End Short Reads (`sr`)
**CLI:**
```sh
minimap2 -ax sr -t 8 ref.fa r1.fq.gz r2.fq.gz > aln.sam
```
**JS (files or in-memory):**
```ts
await alignFiles({
  reference: "ref.fa",
  query: ["r1.fq.gz", "r2.fq.gz"],
  preset: "sr",
  format: "sam",
  threads: 8,
  output: "aln.sam",
});

// In-memory paired-end:
const aligner = await Aligner.create("ref.fa", { preset: "sr" });
const hits = await aligner.map([read1Seq, read2Seq]);
```

### C. Long-Read Spliced RNA-seq (`splice` / `splice:hq` / Direct RNA)
**CLI:**
```sh
minimap2 -ax splice -uf -k14 --junc-bed=anno.bed12 ref.fa drna.fq > aln.sam
```
**JS:**
```ts
const aligner = await Aligner.create("ref.fa", {
  preset: "splice",
  k: 14,
  cigar: true,
  splice: {
    strand: "forward",
    junctionBed: "anno.bed12",
  },
});
```

### D. 2-Pass Short-Read RNA-seq (`splice:sr`)
**CLI:**
```sh
minimap2 -x splice:sr -j anno.bed --write-junc ref.fa r1.fq r2.fq > junc.bed
minimap2 -ax splice:sr -j anno.bed --pass1=junc.bed ref.fa r1.fq r2.fq > aln.sam
```
**JS:**
```ts
await alignSpliceTwoPass({
  reference: "ref.fa",
  query: ["r1.fq", "r2.fq"],
  jumpBed: "anno.bed",
  output: "aln.sam",
  format: "sam",
});
```

### E. Prebuilt `.mmi` Index & Inspection
**CLI:**
```sh
minimap2 -x map-hifi -d ref.mmi ref.fa
minimap2 -a ref.mmi reads.fq > aln.sam
```
**JS:**
```ts
await buildIndex("ref.fa", "ref.mmi", { preset: "map-hifi", threads: 8 });
const info = await inspectIndex("ref.mmi"); // reads header without loading hash buckets
const aligner = await Aligner.create("ref.mmi", { preset: "map-hifi" });
```

### F. Large Genomes & Multi-Part Split-Merge (`-I` / `--split-prefix`)
When a reference exceeds `batchSize` (default `8G` in Native, `250M` in 32-bit WASM), `alignFiles()` automatically switches to multi-part indexing + temporary split-prefix merging so MAPQ, secondary filtering, and SAM `@SQ` headers remain complete.

### G. All-vs-All Read Overlapping (`ava-*`) & Self-Homology
```ts
const overlaps = await overlap("reads.fq.gz", { preset: "ava-ont" });
const selfHits = await selfAlign("genome.fa", { k: 19, w: 19, minChainScore: 200 });
```

### H. `mappy`-style In-Memory & Streaming Utilities
- `aligner.getSequence(contig, start, end)` — extract subsequence from packed index
- `revcomp(seq)` — IUPAC-aware, case-preserving reverse complement
- `parseFastx(source)` — streaming plain or gzipped FASTA/FASTQ parser
- `fromCliFlags("-ax splice -uf -k14")` — translate CLI flag strings to typed `AlignerOptions`

