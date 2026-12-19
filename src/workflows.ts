import { Aligner, type BackendResolver } from "./aligner.js";
import { Alignment } from "./format.js";
import { normalizeOptions } from "./options.js";
import type {
  AlignFilesOptions,
  AlignerOptions,
  QueryFileInput,
  QueryInput,
  ReferenceInput,
  TwoPassSpliceOptions,
} from "./types.js";

export interface WorkflowNodeHooks {
  createTempPath(prefix: string, ext: string): string;
  removeFileIfExists(path: string): void;
}

let workflowNodeHooks: WorkflowNodeHooks | null = null;

export function registerWorkflowNodeHooks(hooks: WorkflowNodeHooks): void {
  workflowNodeHooks = hooks;
}

/**
 * One-liner alignment for in-memory sequences or a reference file + single query.
 */
export async function align(
  reference: ReferenceInput,
  query: QueryInput,
  options: AlignerOptions = {},
  resolver?: BackendResolver
): Promise<Alignment[]> {
  const aligner = await Aligner.create(reference, options, resolver);
  try {
    return await aligner.map(query);
  } finally {
    await aligner.close();
  }
}

/**
 * High-throughput file-to-file or streaming alignment (supports single-end,
 * paired-end [r1, r2], plain/.gz FASTA/FASTQ, .mmi indexes, and multi-part large genomes).
 */
export async function alignFiles(
  options: AlignFilesOptions,
  resolver?: BackendResolver
): Promise<string[]> {
  const { reference, query, format = "paf", output, onLine, ...rest } = options;
  const alignerOpts: AlignerOptions = {
    ...rest,
    cigar: rest.cigar ?? (format === "sam" || format === "junc" ? true : undefined),
  };
  const norm = normalizeOptions(alignerOpts);
  const qPaths = Array.isArray(query) ? query : [query];
  const collected: string[] = [];
  const collect = !output && !onLine;

  const lineHandler = (lines: string[]) => {
    if (onLine) {
      for (const l of lines) onLine(l);
    } else if (collect) {
      collected.push(...lines);
    }
  };

  if (resolver) {
    const engine = resolver(alignerOpts.backend ?? "auto");
    await engine.mapFilesStandalone(reference, qPaths, format, output, norm, lineHandler);
    return collected;
  }

  const aligner = await Aligner.create(reference, alignerOpts);
  try {
    await aligner.mapFiles(query, {
      format,
      output,
      onLine: (l) => {
        if (onLine) onLine(l);
        else if (collect) collected.push(l);
      },
    });
  } finally {
    await aligner.close();
  }
  return collected;
}

/**
 * Pre-build a .mmi index file on disk (Node) or return index bytes (Browser).
 */
export async function buildIndex(
  reference: ReferenceInput,
  outPath: string | null,
  options: AlignerOptions = {},
  resolver?: BackendResolver
): Promise<Uint8Array | void> {
  const norm = normalizeOptions(options);
  if (typeof reference === "string" && outPath) {
    if (resolver) {
      const engine = resolver(options.backend ?? "auto");
      await engine.buildIndex(reference, outPath, norm);
      return;
    }
    const aligner = await Aligner.create(reference, { ...options, indexOut: outPath });
    await aligner.close();
    return;
  }

  const aligner = await Aligner.create(reference, options, resolver);
  try {
    if (outPath) {
      await aligner.saveIndex(outPath);
      return;
    }
    return await aligner.exportIndexBytes();
  } finally {
    await aligner.close();
  }
}

/**
 * All-vs-all long-read overlapping (ava-ont / ava-pb).
 */
export async function overlap(
  reads: string,
  options: Omit<AlignerOptions, "preset"> & {
    preset?: "ava-ont" | "ava-pb";
    output?: string;
    onLine?: (line: string) => void;
  } = {},
  resolver?: BackendResolver
): Promise<string[]> {
  const { output, onLine, preset = "ava-ont", ...rest } = options;
  return alignFiles(
    {
      ...rest,
      reference: reads,
      query: reads,
      preset,
      cigar: rest.cigar ?? false,
      format: "paf",
      output,
      onLine,
    },
    resolver
  );
}

/**
 * Self-homology / dotplot alignment (-D -P).
 */
export async function selfAlign(
  reference: string,
  options: AlignerOptions & {
    output?: string;
    onLine?: (line: string) => void;
  } = {},
  resolver?: BackendResolver
): Promise<string[]> {
  const { output, onLine, ...rest } = options;
  return alignFiles(
    {
      ...rest,
      reference,
      query: reference,
      noDiag: true,
      allChains: true,
      cigar: rest.cigar ?? false,
      format: "paf",
      output,
      onLine,
    },
    resolver
  );
}

/**
 * Automated 2-pass spliced alignment (ideal for splice:sr):
 * Pass 1 extracts high-confidence junctions; Pass 2 aligns using discovered + annotated junctions.
 */
export async function alignSpliceTwoPass(
  options: TwoPassSpliceOptions,
  resolver?: BackendResolver
): Promise<string[]> {
  if (!workflowNodeHooks) {
    throw new Error("alignSpliceTwoPass() requires Node.js runtime for temporary junction files.");
  }
  const { reference, query, preset = "splice:sr", format = "sam", output, onLine, ...rest } = options;
  const pass1Bed = workflowNodeHooks.createTempPath("mm2_pass1", ".bed");

  try {
    // Pass 1: discover junctions
    await alignFiles(
      {
        ...rest,
        reference,
        query: query as QueryFileInput,
        preset,
        format: "junc",
        writeJunc: true,
        cigar: true,
        output: pass1Bed,
      },
      resolver
    );

    // Pass 2: align with pass1 junctions
    return await alignFiles(
      {
        ...rest,
        reference,
        query,
        preset,
        format,
        cigar: rest.cigar ?? true,
        splice: {
          ...rest.splice,
          pass1Bed,
        },
        output,
        onLine,
      },
      resolver
    );
  } finally {
    workflowNodeHooks.removeFileIfExists(pass1Bed);
  }
}
