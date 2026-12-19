import type { SequenceRecord } from "./types.js";

/**
 * Exact IUPAC + case-preserving complement lookup matching bseq.c:seq_comp_table.
 */
const COMP_MAP: Record<string, string> = {
  A: "T",
  T: "A",
  U: "A",
  G: "C",
  C: "G",
  R: "Y",
  Y: "R",
  S: "S",
  W: "W",
  K: "M",
  M: "K",
  B: "V",
  V: "B",
  D: "H",
  H: "D",
  N: "N",
  a: "t",
  t: "a",
  u: "a",
  g: "c",
  c: "g",
  r: "y",
  y: "r",
  s: "s",
  w: "w",
  k: "m",
  m: "k",
  b: "v",
  v: "b",
  d: "h",
  h: "d",
  n: "n",
};

/**
 * Return the reverse complement of a DNA/RNA sequence, preserving case and IUPAC codes.
 */
export function revcomp(seq: string): string {
  const len = seq.length;
  const out = new Array<string>(len);
  for (let i = 0; i < len; i++) {
    const ch = seq[len - 1 - i];
    out[i] = COMP_MAP[ch] ?? ch;
  }
  return out.join("");
}

/**
 * Format SequenceRecord[] as a FASTA string.
 */
export function formatFasta(records: ReadonlyArray<SequenceRecord>): string {
  const parts: string[] = [];
  for (const r of records) {
    const header = r.comment ? `>${r.name} ${r.comment}` : `>${r.name}`;
    parts.push(`${header}\n${r.seq}\n`);
  }
  return parts.join("");
}

export type FastxSource =
  | string
  | Uint8Array
  | ArrayBuffer
  | Blob
  | ReadableStream<Uint8Array>;

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function toReadableStream(source: FastxSource): ReadableStream<Uint8Array> {
  if (typeof source === "string") {
    const encoded = new TextEncoder().encode(source);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoded);
        controller.close();
      },
    });
  }
  if (source instanceof ArrayBuffer) {
    return toReadableStream(new Uint8Array(source));
  }
  if (source instanceof Uint8Array) {
    const copy = source;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(copy);
        controller.close();
      },
    });
  }
  if (typeof Blob !== "undefined" && source instanceof Blob) {
    return source.stream();
  }
  return source as ReadableStream<Uint8Array>;
}

async function* streamLines(source: FastxSource): AsyncGenerator<string> {
  let stream = toReadableStream(source);

  // Peek first 2 bytes to auto-detect gzip
  const reader = stream.getReader();
  const first = await reader.read();
  if (first.done || !first.value) {
    reader.releaseLock();
    return;
  }
  const firstChunk = first.value;
  const gzipped = isGzipBytes(firstChunk);

  const reconstructed = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(firstChunk);
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) controller.enqueue(value);
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        reader.releaseLock();
      }
    },
  });

  if (gzipped) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Gzip decompression requires DecompressionStream('gzip') support");
    }
    stream = reconstructed.pipeThrough(
      new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>
    );
  } else {
    stream = reconstructed;
  }

  const decoder = new TextDecoder("utf-8");
  let leftover = "";
  const textReader = stream.getReader();
  try {
    while (true) {
      const { done, value } = await textReader.read();
      if (done) break;
      const chunk = leftover + decoder.decode(value, { stream: true });
      const lines = chunk.split(/\r?\n/);
      leftover = lines.pop() ?? "";
      for (const line of lines) {
        yield line;
      }
    }
    const tail = leftover + decoder.decode();
    if (tail.length > 0) {
      for (const line of tail.split(/\r?\n/)) {
        if (line.length > 0) yield line;
      }
    }
  } finally {
    textReader.releaseLock();
  }
}

function parseHeaderLine(raw: string): { name: string; comment?: string } {
  const trimmed = raw.trim();
  const spaceIdx = trimmed.search(/\s/);
  if (spaceIdx < 0) return { name: trimmed };
  const name = trimmed.slice(0, spaceIdx);
  const comment = trimmed.slice(spaceIdx + 1).trim();
  return comment ? { name, comment } : { name };
}

/**
 * Streaming FASTA/FASTQ parser (supports plain text and gzip-compressed inputs
 * in both Node.js and Browsers).
 */
export async function* parseFastx(
  source: FastxSource,
  options: { readComment?: boolean } = {}
): AsyncGenerator<SequenceRecord> {
  const readComment = options.readComment ?? false;
  let mode: "none" | "fasta" | "fastq-seq" | "fastq-plus" | "fastq-qual" = "none";
  let curName = "";
  let curComment: string | undefined;
  let seqParts: string[] = [];
  let qualParts: string[] = [];
  let seqLen = 0;
  let qualLen = 0;

  const flush = (): SequenceRecord | null => {
    if (!curName) return null;
    const rec: SequenceRecord = {
      name: curName,
      seq: seqParts.join(""),
    };
    if (qualParts.length > 0) rec.qual = qualParts.join("");
    if (readComment && curComment !== undefined) rec.comment = curComment;
    curName = "";
    curComment = undefined;
    seqParts = [];
    qualParts = [];
    seqLen = 0;
    qualLen = 0;
    return rec;
  };

  for await (const line of streamLines(source)) {
    if (mode === "fastq-seq") {
      if (line.startsWith("+")) {
        mode = "fastq-qual";
      } else {
        const s = line.trim();
        seqParts.push(s);
        seqLen += s.length;
      }
      continue;
    }

    if (mode === "fastq-qual") {
      const q = line.trim();
      qualParts.push(q);
      qualLen += q.length;
      if (qualLen >= seqLen) {
        const rec = flush();
        if (rec) yield rec;
        mode = "none";
      }
      continue;
    }

    if (line.length === 0) continue;

    if (line[0] === ">") {
      if (mode === "fasta") {
        const rec = flush();
        if (rec) yield rec;
      }
      const parsed = parseHeaderLine(line.slice(1));
      curName = parsed.name;
      curComment = parsed.comment;
      mode = "fasta";
    } else if (line[0] === "@") {
      if (mode === "fasta") {
        const rec = flush();
        if (rec) yield rec;
      }
      const parsed = parseHeaderLine(line.slice(1));
      curName = parsed.name;
      curComment = parsed.comment;
      mode = "fastq-seq";
    } else if (mode === "fasta") {
      const s = line.trim();
      seqParts.push(s);
      seqLen += s.length;
    }
  }

  const last = flush();
  if (last) yield last;
}
