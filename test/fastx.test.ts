import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import {
  formatFasta,
  parseFastx,
  revcomp,
  inspectIndexBytes,
  formatCigarString,
  parseCigarString,
} from "minimap2-js";

describe("fastx, revcomp, format & index-inspect", () => {
  it("computes IUPAC + case-preserving revcomp()", () => {
    assert.equal(revcomp("ACGT"), "ACGT");
    assert.equal(revcomp("AACCGGTT"), "AACCGGTT");
    assert.equal(revcomp("AcGtU"), "AaCgT");
    assert.equal(revcomp("RYSWKMBVDHN"), "NDHBVKMWSRY");
  });

  it("parses plain and gzipped FASTA/FASTQ via parseFastx()", async () => {
    const fasta = ">seq1 comment one\nACGT\nTGCA\n>seq2\nGGGG\n";
    const recs = [];
    for await (const r of parseFastx(fasta, { readComment: true })) {
      recs.push(r);
    }
    assert.equal(recs.length, 2);
    assert.deepEqual(recs[0], { name: "seq1", seq: "ACGTTGCA", comment: "comment one" });
    assert.deepEqual(recs[1], { name: "seq2", seq: "GGGG" });

    const fastq = "@r1\nACGT\n+\nIIII\n@r2 desc\nTGCA\n+\nHHHH\n";
    const gz = gzipSync(Buffer.from(fastq, "utf8"));
    const qRecs = [];
    for await (const r of parseFastx(gz, { readComment: true })) {
      qRecs.push(r);
    }
    assert.equal(qRecs.length, 2);
    assert.deepEqual(qRecs[0], { name: "r1", seq: "ACGT", qual: "IIII" });
    assert.deepEqual(qRecs[1], { name: "r2", seq: "TGCA", qual: "HHHH", comment: "desc" });

    assert.equal(formatFasta([{ name: "c1", seq: "ACGT" }]), ">c1\nACGT\n");
  });

  it("parses binary .mmi headers via inspectIndexBytes()", () => {
    const buf = new Uint8Array(24 + 1 + 4 + 4);
    const dv = new DataView(buf.buffer);
    buf[0] = 0x4d; // M
    buf[1] = 0x4d; // M
    buf[2] = 0x49; // I
    buf[3] = 0x02; // \2
    dv.setUint32(4, 10, true); // w
    dv.setUint32(8, 15, true); // k
    dv.setUint32(12, 14, true); // b
    dv.setUint32(16, 1, true); // n_seq
    dv.setUint32(20, 1, true); // MM_I_HPC
    buf[24] = 4;
    buf[25] = "c".charCodeAt(0);
    buf[26] = "h".charCodeAt(0);
    buf[27] = "r".charCodeAt(0);
    buf[28] = "1".charCodeAt(0);
    dv.setUint32(29, 16569, true);

    const info = inspectIndexBytes(buf);
    assert.equal(info.w, 10);
    assert.equal(info.k, 15);
    assert.equal(info.bucketBits, 14);
    assert.equal(info.contigCount, 1);
    assert.equal(info.isHpc, true);
    assert.equal(info.hasSeq, true);
    assert.deepEqual(info.contigs, [{ name: "chr1", length: 16569 }]);
  });

  it("round-trips CIGAR formatting & parsing", () => {
    const raw = Uint32Array.from([(10 << 4) | 7, (2 << 4) | 1, (5 << 4) | 8]);
    const str = formatCigarString(raw);
    assert.equal(str, "10=2I5X");
    assert.deepEqual(parseCigarString(str), [
      [10, "="],
      [2, "I"],
      [5, "X"],
    ]);
  });
});
