import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Aligner, getBackendInfo, resolveBackend } from "minimap2-js";
import { WasmBackendEngine } from "minimap2-js/wasm";
import { JS_ROOT, fixturePath } from "./helpers.js";

describe("smart backend router, CJS require, memory guardrails & browser purity", () => {
  it("auto-selects native in Node.js and switches cleanly to wasm", async () => {
    const autoEngine = resolveBackend("auto");
    assert.equal(autoEngine.name, "native");

    const wasmEngine = resolveBackend("wasm");
    assert.equal(wasmEngine.name, "wasm");

    const autoInfo = await getBackendInfo("auto");
    assert.equal(autoInfo.backend, "native");
    assert.equal(autoInfo.memory64, true);
    assert.ok(autoInfo.minimap2Version.startsWith("2.31"));

    const wasmInfo = await getBackendInfo("wasm");
    assert.equal(wasmInfo.backend, "wasm");
    assert.equal(wasmInfo.memory64, false);
    assert.equal(wasmInfo.simd, "wasm-simd128");
    assert.ok(wasmInfo.minimap2Version.startsWith("2.31"));
  });

  it("enforces WASM .mmi memory guardrail for oversized single-file indexes", async () => {
    const tmp = join(tmpdir(), `mm2_guard_${process.pid}_${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const mmiPath = join(tmp, "mt.mmi");
      const aln = await Aligner.create(fixturePath("MT-human.fa"), { backend: "native" });
      await aln.saveIndex(mmiPath);
      await aln.close();

      // Create a mock oversized .mmi buffer (>1.2 GB header check via createFromBytes)
      const realBytes = readFileSync(mmiPath);
      assert.equal(realBytes.subarray(0, 4).toString("latin1"), "MMI\x02");

      // Test createFromBytes rejects oversized MMI magic header cleanly without allocating 1.2GB
      const engine = new WasmBackendEngine();
      const fakeHuge = new Uint8Array(1024);
      fakeHuge.set(realBytes.subarray(0, 64), 0);
      Object.defineProperty(fakeHuge, "byteLength", { value: 1_300 * 1024 * 1024 });
      await assert.rejects(
        () =>
          engine.createFromBytes(fakeHuge, "huge.mmi", {
            preset: "",
            k: -1,
            w: -1,
            hpc: -1,
            idxNoSeq: -1,
            bucketBits: -1,
            miniBatchSize: -1,
            batchSize: -1,
            maxIntronLen: -1,
            bw: -1,
            bwLong: -1,
            maxGap: -1,
            maxFragLen: -1,
            minCnt: -1,
            minChainScore: -1,
            maxChainSkip: -1,
            maxChainIter: -1,
            bestN: -1,
            priRatio: -1,
            maskLevel: -1,
            maskLen: -1,
            a: -1,
            b: -1,
            q: -1,
            e: -1,
            q2: -1,
            e2: -1,
            scAmbi: -1,
            transition: -1,
            zdrop: -1,
            zdropInv: -1,
            endBonus: -1,
            minDpMax: -1,
            noncan: -1,
            juncBonus: -1,
            juncPen: -1,
            spliceStrand: -1,
            spliceFlank: -1,
            midOccFrac: -1,
            midOcc: -1,
            minMidOcc: -1,
            maxMidOcc: -1,
            occDist: -1,
            altDrop: -1,
            spscScale: -1,
            nThreads: 1,
            verbose: 0,
            setFlagsLo: 0,
            setFlagsHi: 0,
            clearFlagsLo: 0,
            clearFlagsHi: 0,
            juncBed: "",
            jumpBed: "",
            pass1Bed: "",
            spscFile: "",
            altFile: "",
            splitPrefix: "",
            rgLine: "",
          }),
        /exceeds 32-bit WASM safe heap limit/
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports CommonJS require('./dist/cjs/index.js') on both Native and WASM", async () => {
    const req = createRequire(import.meta.url);
    const cjs = req(join(JS_ROOT, "dist", "cjs", "index.js")) as typeof import("minimap2-js");
    const seq = "GATCACAGGTCTATCACCCTATTAACCACTCACGGGAGCTCTCCATGCATTTGGTATTTTCGTCTGGGGGGTATGCACGCGATAGCATTGCGAGACGCTGGAGCCGGAGCACCCTATGTCGCAGTATCTGTCTTTGATTCCTGCCTCATCCTATTATTTATCGCACCTACGTTCAATATT";
    for (const backend of ["native", "wasm"] as const) {
      const hits = await cjs.align({ name: "ref1", seq }, seq, { backend });
      assert.equal(hits.length, 1);
      assert.equal(hits[0].contig, "ref1");
      assert.equal(hits[0].refStart, 0);
      assert.equal(hits[0].refEnd, seq.length);
    }
  });

  it("browser.js and its entire transitive import graph contain ZERO node:* imports", () => {
    const esmDir = join(JS_ROOT, "dist", "esm");
    const visited = new Set<string>();
    const queue = [join(esmDir, "browser.js")];

    while (queue.length > 0) {
      const file = queue.pop()!;
      if (visited.has(file)) continue;
      visited.add(file);
      const code = readFileSync(file, "utf8");
      assert.equal(
        /["']node:/.test(code),
        false,
        `Found forbidden node:* reference in browser bundle graph: ${file}`
      );
      const importRe = /(?:from|import)\s+["'](\.[^"']+\.js)["']/g;
      let m: RegExpExecArray | null;
      while ((m = importRe.exec(code)) !== null) {
        const next = join(file, "..", m[1]);
        if (!next.includes("minimap2.mjs")) {
          queue.push(next);
        }
      }
    }
    assert.ok(visited.size >= 5, "Expected browser graph to visit multiple modules");
  });
});
