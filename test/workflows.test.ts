import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  align,
  alignFiles,
  alignSpliceTwoPass,
  buildIndex,
  inspectIndex,
  overlap,
  parseFastx,
  selfAlign,
  type ResolvedBackendName,
} from "minimap2-js";
import { fixturePath } from "./helpers.js";

const BACKENDS: ResolvedBackendName[] = ["native", "wasm"];

describe("high-level workflows (align, alignFiles, buildIndex, overlap, selfAlign, 2-pass splice)", () => {
  it("align() one-liner works in-memory and from file", async () => {
    const recs = [];
    for await (const r of parseFastx(readFileSync(fixturePath("MT-orang.fa"), "utf8"))) {
      recs.push(r);
    }
    for (const backend of BACKENDS) {
      const hits = await align(fixturePath("MT-human.fa"), recs[0].seq, {
        backend,
        preset: "map-ont",
      });
      assert.ok(hits.length >= 1);
      assert.equal(hits[0].contig, "MT_human");
    }
  });

  it("alignFiles() supports PAF, SAM with @RG, and file output", async () => {
    const tmp = join(tmpdir(), `mm2_wf_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      for (const backend of BACKENDS) {
        const samOut = join(tmp, `out_${backend}.sam`);
        await alignFiles({
          backend,
          reference: fixturePath("MT-human.fa"),
          query: fixturePath("MT-orang.fa"),
          preset: "map-ont",
          format: "sam",
          sam: { readGroup: "@RG\\tID:rg1\\tSM:sample1" },
          output: samOut,
        });
        assert.ok(existsSync(samOut));
        const content = readFileSync(samOut, "utf8");
        assert.ok(content.includes("@HD\tVN:1.6"));
        assert.ok(content.includes("@SQ\tSN:MT_human\tLN:16569"));
        assert.ok(content.includes("@RG\tID:rg1\tSM:sample1"));
        assert.ok(content.includes("\tRG:Z:rg1"));
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("buildIndex() creates .mmi files and Uint8Array buffers", async () => {
    const tmp = join(tmpdir(), `mm2_idx_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const outMmi = join(tmp, "human.mmi");
      await buildIndex(fixturePath("MT-human.fa"), outMmi, { preset: "map-hifi" });
      const info = await inspectIndex(outMmi);
      assert.equal(info.k, 19);
      assert.equal(info.w, 19);
      assert.equal(info.contigCount, 1);

      const bytes = await buildIndex(
        readFileSync(fixturePath("MT-human.fa")),
        null,
        { backend: "wasm", preset: "map-ont" }
      );
      assert.ok(bytes instanceof Uint8Array);
      const byteInfo = await inspectIndex(bytes);
      assert.equal(byteInfo.k, 15);
      assert.equal(byteInfo.w, 10);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("overlap() and selfAlign() work out of the box", async () => {
    const tmp = join(tmpdir(), `mm2_ovlp_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      let human = "";
      for await (const r of parseFastx(readFileSync(fixturePath("MT-human.fa"), "utf8"))) {
        human = r.seq;
      }
      const readsFa = join(tmp, "reads.fa");
      writeFileSync(
        readsFa,
        `>r1\n${human.slice(0, 2500)}\n>r2\n${human.slice(1200, 3700)}\n`
      );
      const ovlps = await overlap(readsFa, { preset: "ava-ont", minChainScore: 40 });
      assert.ok(ovlps.length >= 1, "Expected overlap between r1 and r2");

      const selfFa = join(tmp, "self.fa");
      const dupSeq = human.slice(0, 1500) + human.slice(0, 1500);
      writeFileSync(selfFa, `>dup_ctg\n${dupSeq}\n`);
      const selfHits = await selfAlign(selfFa, { k: 15, w: 5, minChainScore: 40 });
      assert.ok(selfHits.length >= 1, "Expected self-homology hit on tandem repeat");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("alignSpliceTwoPass() runs 2-pass spliced alignment and cleans temp BED", async () => {
    const samLines = await alignSpliceTwoPass({
      reference: fixturePath("t2.fa"),
      query: fixturePath("q2.fa"),
      preset: "splice",
      k: 7,
      w: 2,
      minCnt: 2,
      minChainScore: 10,
      minDpScore: 15,
      splice: { strand: "forward", flank: false },
    });
    assert.ok(samLines.some((l) => l.startsWith("@SQ\tSN:t2")));
    assert.ok(samLines.some((l) => !l.startsWith("@") && l.includes("35N")));
  });
});

