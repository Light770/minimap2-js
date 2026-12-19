import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  Aligner,
  alignFiles,
  inspectIndex,
  parseFastx,
  revcomp,
  type Alignment,
  type ResolvedBackendName,
} from "minimap2-js";
import { fixturePath } from "./helpers.js";

const BACKENDS: ResolvedBackendName[] = ["native", "wasm"];

function summarizeHits(hits: Alignment[]) {
  return hits.map((h) => ({
    contig: h.contig,
    contigLength: h.contigLength,
    refStart: h.refStart,
    refEnd: h.refEnd,
    queryStart: h.queryStart,
    queryEnd: h.queryEnd,
    strand: h.strand,
    transStrand: h.transStrand,
    mapq: h.mapq,
    score: h.score,
    mlen: h.mlen,
    blen: h.blen,
    nm: h.nm,
    isPrimary: h.isPrimary,
    readNum: h.readNum,
    cigarString: h.cigarString,
    cs: h.cs,
    ds: h.ds,
    md: h.md,
  }));
}

async function readRecords(file: string) {
  const recs = [];
  for await (const r of parseFastx(readFileSync(file, "utf8"))) {
    recs.push(r);
  }
  return recs;
}

describe("Native vs WASM parity & core minimap2 capabilities", () => {
  it("MT-human vs MT-orang: file, in-memory, .fa.gz, .mmi save/inspect/reload, cigar/eqx/cs/ds/MD parity", async () => {
    const tmp = join(tmpdir(), `mm2_parity_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const orangRecs = await readRecords(fixturePath("MT-orang.fa"));
      const humanRecs = await readRecords(fixturePath("MT-human.fa"));
      assert.equal(humanRecs.length, 1);
      assert.equal(orangRecs.length, 1);
      const orangSeq = orangRecs[0].seq;

      const resultsByBackend: Record<string, unknown> = {};

      for (const backend of BACKENDS) {
        // 1. File-based reference with cs: "short", md: true, ds: true
        const alnFile = await Aligner.create(fixturePath("MT-human.fa"), {
          backend,
          preset: "map-ont",
          tags: { cs: "short", ds: true, md: true },
        });
        assert.equal(alnFile.backend, backend);
        assert.equal(alnFile.k, 15);
        assert.equal(alnFile.w, 10);
        assert.equal(alnFile.contigCount, 1);

        const hitsFile = await alnFile.map(orangRecs[0]);
        assert.ok(hitsFile.length >= 1);
        assert.equal(hitsFile[0].contig, "MT_human");
        assert.ok(hitsFile[0].cigarString.length > 0);
        assert.ok(hitsFile[0].cs.length > 0);
        assert.ok(hitsFile[0].ds.length > 0);
        assert.ok(hitsFile[0].md.length > 0);
        assert.ok(hitsFile[0].toPAF("MT_orang", orangSeq.length).includes("cg:Z:"));
        assert.ok(hitsFile[0].toSAM("MT_orang", orangSeq).includes("MT_human"));

        // Save .mmi, inspect header, reload from .mmi
        const mmiPath = join(tmp, `mt_${backend}.mmi`);
        await alnFile.saveIndex(mmiPath);
        const info = await inspectIndex(mmiPath);
        assert.equal(info.k, 15);
        assert.equal(info.w, 10);
        assert.equal(info.contigCount, 1);
        assert.equal(info.contigs[0].name, "MT_human");
        assert.equal(info.contigs[0].length, 16569);

        const alnMmi = await Aligner.create(mmiPath, { backend });
        const hitsMmi = await alnMmi.map(orangSeq);
        assert.deepEqual(
          summarizeHits(hitsMmi).map((h) => ({ ...h, cs: "", ds: "", md: "" })),
          summarizeHits(hitsFile).map((h) => ({ ...h, cs: "", ds: "", md: "" }))
        );
        await alnMmi.close();
        await alnFile.close();

        // 2. In-memory reference
        const alnMem = await Aligner.create(humanRecs, {
          backend,
          preset: "map-ont",
          tags: { cs: "long" },
        });
        const hitsMem = await alnMem.map(orangSeq);
        assert.ok(hitsMem.length >= 1);
        assert.ok(hitsMem[0].cs.startsWith("="));
        await alnMem.close();

        // 3. Gzipped .fa.gz reference + approx (cigar: false) + eqx
        const gzRef = join(tmp, `human_${backend}.fa.gz`);
        writeFileSync(gzRef, gzipSync(readFileSync(fixturePath("MT-human.fa"))));
        const alnApprox = await Aligner.create(gzRef, { backend, cigar: false });
        const hitsApprox = await alnApprox.map(orangSeq);
        assert.ok(hitsApprox.length >= 1);
        assert.equal(hitsApprox[0].cigarString, "");
        await alnApprox.close();

        const alnEqx = await Aligner.create(gzRef, { backend, cigar: "eqx" });
        const hitsEqx = await alnEqx.map(orangSeq);
        assert.ok(hitsEqx[0].cigarString.includes("=") && hitsEqx[0].cigarString.includes("X"));
        await alnEqx.close();

        resultsByBackend[backend] = {
          file: summarizeHits(hitsFile),
          mem: summarizeHits(hitsMem),
          approx: summarizeHits(hitsApprox),
          eqx: summarizeHits(hitsEqx),
        };
      }

      assert.deepEqual(resultsByBackend.wasm, resultsByBackend.native);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("handles multi-contig in-memory indexing, getSequence(), and duplicate contig name rejection", async () => {
    const humanRecs = await readRecords(fixturePath("MT-human.fa"));
    const seq1 = humanRecs[0].seq.slice(0, 2000);
    const seq2 = humanRecs[0].seq.slice(2000, 4000);

    const results: Record<string, unknown> = {};
    for (const backend of BACKENDS) {
      await assert.rejects(
        () =>
          Aligner.create(
            [
              { name: "dup", seq: seq1 },
              { name: "dup", seq: seq2 },
            ],
            { backend }
          ),
        /Duplicate reference contig name/
      );

      const aln = await Aligner.create(
        [
          { name: "ctg1", seq: seq1 },
          { name: "ctg2", seq: seq2 },
        ],
        { backend }
      );
      assert.equal(aln.contigCount, 2);
      assert.equal(await aln.getSequence("ctg1", 10, 50), seq1.slice(10, 50));
      assert.equal(await aln.getSequence("ctg2", 100, 180), seq2.slice(100, 180));
      assert.equal(await aln.getSequence("missing", 0, 10), null);

      const hits = await aln.map(seq2.slice(200, 700));
      assert.equal(hits.length, 1);
      assert.equal(hits[0].contig, "ctg2");
      assert.equal(hits[0].refStart, 200);
      assert.equal(hits[0].refEnd, 700);
      results[backend] = summarizeHits(hits);
      await aln.close();
    }
    assert.deepEqual(results.wasm, results.native);
  });

  it("inversion rescue parity (t-inv.fa vs q-inv.fa)", async () => {
    const qRecs = await readRecords(fixturePath("q-inv.fa"));
    const results: Record<string, unknown> = {};
    for (const backend of BACKENDS) {
      const aln = await Aligner.create(fixturePath("t-inv.fa"), { backend, preset: "map-ont" });
      const all = [];
      for (const q of qRecs) {
        all.push(summarizeHits(await aln.map(q)));
      }
      assert.ok(all.some((h) => h.length > 0));
      results[backend] = all;
      await aln.close();
    }
    assert.deepEqual(results.wasm, results.native);
  });

  it("splice alignment parity (x3s, t2/q2, splice:hq, BED12 junctionBed)", async () => {
    const tmp = join(tmpdir(), `mm2_splice_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const x3sQry = await readRecords(fixturePath("x3s-qry.fa"));
      const q2Recs = await readRecords(fixturePath("q2.fa"));

      // BED12 annotation for t2 (72bp, exons [0..19) and [55..72))
      const bedPath = join(tmp, "t2.bed");
      writeFileSync(bedPath, "t2\t0\t72\ttx1\t0\t+\t0\t72\t0,0,0\t2\t19,17\t0,55\n");

      const results: Record<string, unknown> = {};
      for (const backend of BACKENDS) {
        const alnX3s = await Aligner.create(fixturePath("x3s-ref.fa"), {
          backend,
          preset: "splice",
          k: 11,
          w: 3,
          minCnt: 2,
          minChainScore: 15,
          minDpScore: 20,
        });
        const hitsX3s = await alnX3s.map(x3sQry[0]);
        assert.ok(hitsX3s.length >= 1);
        assert.ok(hitsX3s[0].cigar.some(([, op]) => op === "N"), "x3s should contain splice N op");
        assert.equal(hitsX3s[0].strand, -1);
        assert.equal(hitsX3s[0].transStrand, 1);
        await alnX3s.close();

        const alnT2 = await Aligner.create(fixturePath("t2.fa"), {
          backend,
          preset: "splice",
          k: 7,
          w: 2,
          minCnt: 2,
          minChainScore: 10,
          minDpScore: 15,
          splice: {
            strand: "forward",
            flank: false,
            junctionBed: bedPath,
          },
        });
        const hitsT2 = await alnT2.map(q2Recs[0]);
        assert.ok(hitsT2.length >= 1);
        assert.ok(hitsT2[0].cigar.some(([len, op]) => op === "N" && len === 35));
        await alnT2.close();

        results[backend] = {
          x3s: summarizeHits(hitsX3s),
          t2: summarizeHits(hitsT2),
        };
      }
      assert.deepEqual(results.wasm, results.native);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("paired-end short reads (sr preset) in-memory, mapStream, & 2-file mapFiles parity", async () => {
    const tmp = join(tmpdir(), `mm2_pe_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const human = (await readRecords(fixturePath("MT-human.fa")))[0].seq;
      const r1Seq = human.slice(1000, 1150);
      const r2Seq = revcomp(human.slice(1300, 1450)); // FR orientation

      const r1File = join(tmp, "r1.fq");
      const r2File = join(tmp, "r2.fq");
      const q150 = "I".repeat(150);
      writeFileSync(r1File, `@pair1/1\n${r1Seq}\n+\n${q150}\n`);
      writeFileSync(r2File, `@pair1/2\n${r2Seq}\n+\n${q150}\n`);

      const results: Record<string, unknown> = {};
      for (const backend of BACKENDS) {
        const aln = await Aligner.create(fixturePath("MT-human.fa"), { backend, preset: "sr" });

        // In-memory paired-end
        const hits = await aln.map([
          { name: "pair1", seq: r1Seq },
          { name: "pair1", seq: r2Seq },
        ]);
        assert.equal(hits.length, 2);
        const h1 = hits.find((h) => h.readNum === 1)!;
        const h2 = hits.find((h) => h.readNum === 2)!;
        assert.equal(h1.refStart, 1000);
        assert.equal(h1.strand, 1);
        assert.equal(h2.refStart, 1300);
        assert.equal(h2.strand, -1);

        // Streaming paired-end
        const streamed = [];
        for await (const item of aln.mapStream([r1File, r2File])) {
          streamed.push(summarizeHits(item.alignments));
        }
        assert.equal(streamed.length, 1);
        assert.equal(streamed[0].length, 2);

        // 2-file SAM output
        const samLines: string[] = [];
        await aln.mapFiles([r1File, r2File], {
          format: "sam",
          onLine: (l) => samLines.push(l),
        });
        const recLines = samLines.filter((l) => !l.startsWith("@"));
        assert.equal(recLines.length, 2);

        results[backend] = {
          mem: summarizeHits(hits),
          streamed,
          sam: recLines,
        };
        await aln.close();
      }
      assert.deepEqual(results.wasm, results.native);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("multi-part large-reference split-merge produces complete SAM @SQ headers in BOTH Native and WASM", async () => {
    const tmp = join(tmpdir(), `mm2_split_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const human = (await readRecords(fixturePath("MT-human.fa")))[0].seq;
      const refFa = join(tmp, "multi.fa");
      const qryFa = join(tmp, "qry.fa");
      const c1 = human.slice(0, 5000);
      const c2 = human.slice(5000, 10000);
      const c3 = human.slice(10000, 16000);
      writeFileSync(refFa, `>ctg1\n${c1}\n>ctg2\n${c2}\n>ctg3\n${c3}\n`);
      writeFileSync(qryFa, `>q_ctg1\n${c1.slice(500, 1500)}\n>q_ctg3\n${c3.slice(1000, 2000)}\n`);

      const results: Record<string, string[]> = {};
      for (const backend of BACKENDS) {
        const lines = await alignFiles({
          backend,
          reference: refFa,
          query: qryFa,
          preset: "map-ont",
          batchSize: 6000, // forces multi-part index!
          format: "sam",
          splitPrefix: join(tmp, `split_${backend}`),
        });
        const sqLines = lines.filter((l) => l.startsWith("@SQ"));
        assert.equal(sqLines.length, 3, `${backend}: expected 3 @SQ headers after split-merge`);
        const recs = lines.filter((l) => !l.startsWith("@"));
        assert.equal(recs.length, 2);
        assert.ok(recs.some((l) => l.includes("\tctg1\t501\t")));
        assert.ok(recs.some((l) => l.includes("\tctg3\t1001\t")));
        results[backend] = lines;
      }
      assert.deepEqual(results.wasm, results.native);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("enforces lifecycle safety: close(), double-close, use-after-close, and await using", async () => {
    const human = (await readRecords(fixturePath("MT-human.fa")))[0].seq;
    for (const backend of BACKENDS) {
      let captured: Aligner;
      {
        await using aln = await Aligner.create([{ name: "MT", seq: human }], { backend });
        captured = aln;
        assert.equal(aln.isClosed, false);
        await aln.close(); // idempotent
        await aln.close();
        assert.equal(aln.isClosed, true);
      }
      await assert.rejects(() => captured.map(human.slice(0, 300)), /Aligner has been closed/);
    }
  });
});

