# `minimap2-js` API Cheatsheet

## Exports (`minimap2-js` / `minimap2-js/browser`)

```ts
// Core
Aligner.create(reference, options?) // -> Promise<Aligner>
align(reference, query, options?)   // -> Promise<Alignment[]>
buildIndex(reference, outPath | null, options?) // -> Promise<Uint8Array | void>
inspectIndex(pathOrBytes)           // -> Promise<IndexInfo>

// Node-only file workflows
alignFiles({ reference, query, preset?, format?, output?, onLine?, ...opts })
overlap(readsPath, { preset?: "ava-ont" | "ava-pb", output?, onLine?, ...opts })
selfAlign(refPath, { output?, onLine?, ...opts })
alignSpliceTwoPass({ reference, query, preset?, format?, output?, ...opts })

// Utilities
parseFastx(source, { readComment? }) // AsyncGenerator<SequenceRecord> (plain & .gz)
formatFasta(records)                 // string
revcomp(seq)                         // string (case-preserving + IUPAC + U->A)
fromCliFlags(cliStringOrArgs)        // AlignerOptions
getBackendInfo(preference?)          // Promise<BackendInfo>
```

## `Aligner` Instance

- Properties: `backend`, `k`, `w`, `isHpc`, `hasSeq`, `isMultipart`, `contigCount`, `isClosed`
- Methods:
  - `map(query, { name?, qual?, qual2?, cs?, ds?, md?, maxFragLen?, extraFlags? })` → `Promise<Alignment[]>`
  - `mapSync(query, reqOpts?)` → `Alignment[]` (Node `"native"` & `"wasm"` only; not `"wasm-worker"`)
  - `mapStream(source, reqOpts?)` → `AsyncGenerator<{ query, query2?, alignments }>`
  - `mapFiles(queryPathOrPair, { format?, output?, onLine? })` → `Promise<void>`
  - `getContigs()` → `Promise<Array<{ name, length, isAlt }>>`
  - `getSequence(contig, start?, end?)` → `Promise<string | null>`
  - `saveIndex(outPath)` / `exportIndexBytes()`
  - `close()` / `[Symbol.asyncDispose]()`

## `Alignment` Properties

- `contig`, `contigLength`, `refStart`, `refEnd`, `queryStart`, `queryEnd`
- `strand`: `1 | -1`, `transStrand`: `1 | -1 | 0`
- `mapq`, `score`, `mlen`, `blen`, `nm`, `isPrimary`, `readNum` (`1 | 2`)
- `cigarRaw` (`Uint32Array`), `cigar` (`Array<[len, op]>`), `cigarString`
- `cs`, `ds`, `md`
- `toPAF(queryName?, queryLength?)`, `toSAM(queryName?, querySeq?, queryQual?)`

## Key `AlignerOptions`

```ts
{
  preset?: "map-ont" | "lr" | "lr:hq" | "lr:hqae" | "map-pb" | "map10k" | "map-hifi" | "map-ccs"
         | "map-iclr" | "map-iclr-prerender" | "sr" | "short" | "splice" | "splice:hq"
         | "splice:sr" | "cdna" | "asm5" | "asm10" | "asm20" | "ava-ont" | "ava-pb",
  k?: number, w?: number, hpc?: boolean, idxNoSeq?: boolean,
  batchSize?: number | string, // e.g. "4G", "250M"
  cigar?: boolean | "eqx",     // false=approx, true=-c, "eqx"=--eqx
  tags?: { cs?: boolean | "short" | "long", ds?: boolean, md?: boolean },
  secondary?: { enabled?: boolean, max?: number, minRatio?: number, maskLevel?: number },
  splice?: {
    strand?: "both" | "forward" | "reverse" | "none",
    maxIntron?: number, flank?: boolean, nonCanonicalPenalty?: number,
    junctionBed?: string, jumpBed?: string, pass1Bed?: string,
  },
  sam?: { readGroup?: string, softClipSupplementary?: boolean, longCigarTag?: boolean },
  scoring?: [a, b, q, e, q2?, e2?, scAmbi?],
  threads?: number,
  backend?: "auto" | "native" | "wasm" | "wasm-worker",
}
```

