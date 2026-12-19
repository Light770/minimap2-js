import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MM_F,
  VALID_PRESETS,
  fromCliFlags,
  normalizeOptions,
  parseSizeNumber,
  splitUint64,
} from "minimap2-js";

describe("options & CLI flag parser", () => {
  it("supports all 21 minimap2 preset names & aliases", () => {
    assert.equal(VALID_PRESETS.size, 21);
    for (const preset of VALID_PRESETS) {
      const norm = normalizeOptions({ preset: preset as never });
      assert.equal(norm.preset, preset);
    }
    assert.throws(
      () => normalizeOptions({ preset: "nonexistent" as never }),
      /Unknown minimap2 preset/
    );
  });

  it("splits 64-bit MM_F_* flags above bit 31 without precision loss", () => {
    const highFlags =
      MM_F.RMQ |
      MM_F.OUT_DS |
      MM_F.SR_RNA |
      MM_F.OUT_JUNC |
      MM_F.ADAPTIVE |
      MM_F.LRHQ |
      MM_F.HIFI;
    const [lo, hi] = splitUint64(highFlags);
    assert.equal(lo >>> 0, 0x80000000);
    assert.ok(hi > 0);
    const norm = normalizeOptions({
      tags: { ds: true },
      adaptive: true,
      writeJunc: true,
    });
    assert.ok((norm.setFlagsHi & 0x20) !== 0, "MM_F_OUT_DS should be in hi");
    assert.ok((norm.setFlagsHi & 0x100) !== 0, "MM_F_OUT_JUNC should be in hi");
    assert.ok((norm.setFlagsHi & 0x200) !== 0, "MM_F_ADAPTIVE should be in hi");
  });

  it("parses size suffixes (k/M/G)", () => {
    assert.equal(parseSizeNumber(1234), 1234);
    assert.equal(parseSizeNumber("200k"), 200_000);
    assert.equal(parseSizeNumber("250M"), 250_000_000);
    assert.equal(parseSizeNumber("4G"), 4_000_000_000);
    assert.throws(() => parseSizeNumber("bad"), /Invalid size string/);
  });

  it("parses complex CLI flags via fromCliFlags()", () => {
    const o1 = fromCliFlags("-ax splice -uf -k14 --cs=long --secondary=no --eqx");
    assert.equal(o1.preset, "splice");
    assert.equal(o1.k, 14);
    assert.equal(o1.cigar, "eqx");
    assert.equal(o1.splice?.strand, "forward");
    assert.equal(o1.tags?.cs, "long");
    assert.equal(o1.secondary?.enabled, false);

    const o2 = fromCliFlags("-ax sr -t 8 -F 600 -R '@RG\\tID:foo\\tSM:bar' --MD");
    assert.equal(o2.preset, "sr");
    assert.equal(o2.threads, 8);
    assert.equal(o2.maxFragLen, 600);
    assert.equal(o2.sam?.readGroup, "@RG\\tID:foo\\tSM:bar");
    assert.equal(o2.tags?.md, true);

    const o3 = fromCliFlags("-x ava-ont -r 10000");
    assert.equal(o3.preset, "ava-ont");
    assert.equal(o3.bw, 10000);
    const norm3 = normalizeOptions(o3);
    assert.equal((norm3.setFlagsLo & Number(MM_F.CIGAR)) !== 0, false);
  });
});
