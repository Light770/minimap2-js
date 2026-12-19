# Presets & Workflow Recipes

## All 21 Preset Names & Aliases

| Preset | Aliases | Use Case |
| :--- | :--- | :--- |
| `map-ont` | `lr` | Oxford Nanopore genomic reads *(default)* |
| `lr:hq` | — | Nanopore Q20+ / accurate long reads |
| `lr:hqae` | — | High-quality assembly evaluation |
| `map-pb` | `map10k` | PacBio CLR noisy reads (HPC minimizers) |
| `map-hifi` | `map-ccs` | PacBio HiFi / CCS reads |
| `map-iclr` | — | Illumina Complete Long Reads |
| `map-iclr-prerender` | — | ICLR prerendered reads |
| `sr` | `short` | Short genomic reads (single-end or paired-end FR) |
| `splice` | `cdna` | Long-read RNA-seq / cDNA |
| `splice:hq` | — | PacBio Iso-Seq / Kinnex |
| `splice:sr` | — | Short-read RNA-seq |
| `asm5` | — | Assembly-to-reference (<1% divergence) |
| `asm10` | — | Assembly-to-reference (~1–5% divergence) |
| `asm20` | — | Assembly-to-reference (~5–10% divergence) |
| `ava-ont` | — | Nanopore all-vs-all read overlapping |
| `ava-pb` | — | PacBio CLR all-vs-all read overlapping |

---

## Common Recipes

### Paired-End Short Reads (`sr`)

```ts
await alignFiles({
  reference: "ref.fa.gz",
  query: ["R1.fq.gz", "R2.fq.gz"],
  preset: "sr",
  format: "sam",
  sam: { readGroup: "@RG\\tID:s1\\tSM:sample1" },
  output: "aligned.sam",
  threads: 8,
});
```

### Spliced Long RNA-seq with BED12 Junctions

```ts
await using aln = await Aligner.create("genome.fa.gz", {
  preset: "splice:hq",
  splice: { strand: "forward", junctionBed: "anno.bed12", maxIntron: 200_000 },
  tags: { cs: "short" },
});
```

### 2-Pass Short-Read RNA-seq (`splice:sr`)

```ts
await alignSpliceTwoPass({
  reference: "genome.fa",
  query: ["rna_R1.fq.gz", "rna_R2.fq.gz"],
  preset: "splice:sr",
  splice: { jumpBed: "anno.bed12" },
  format: "sam",
  output: "rna.sam",
});
```

### Prebuild & Inspect `.mmi` Index

```ts
await buildIndex("GRCh38.fa.gz", "GRCh38-ont.mmi", { preset: "map-ont", threads: 8 });
const info = await inspectIndex("GRCh38-ont.mmi");
```

### Porting a CLI Command

```ts
const opts = fromCliFlags("-ax asm5 --cs=long --eqx -t 4");
```

