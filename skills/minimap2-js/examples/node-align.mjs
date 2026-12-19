import { Aligner, align, fromCliFlags, getBackendInfo, revcomp } from "minimap2-js";

const ref =
  "GATCACAGGTCTATCACCCTATTAACCACTCACGGGAGCTCTCCATGCATTTGGTATTTTCGTCTGGGGGGTATGCACGCGAT" +
  "AGCATTGCGAGACGCTGGAGCCGGAGCACCCTATGTCGCAGTATCTGTCTTTGATTCCTGCCTCATCCTATTATTTATCGCAC" +
  "CTACGTTCAATATTACAGGCGAACATACTTACTAAAGTGTGTTAATTAATTAATGCTTGTAGGACATAATAATAACAATTGAA";

console.log("Backend:", await getBackendInfo());

// 1. One-liner alignment with cs tag
const oneShotHits = await align(
  { name: "MT_slice", seq: ref },
  ref.slice(20, 180),
  { preset: "map-ont", tags: { cs: "short" } }
);
console.log("One-liner hit:", oneShotHits[0].toPAF("q1", 160));

// 2. Reusable Aligner with CLI flag migration & paired-end mapping
const opts = fromCliFlags("-ax sr --cs=short");
await using aligner = await Aligner.create([{ name: "MT_slice", seq: ref }], opts);

const r1 = ref.slice(10, 110);
const r2 = revcomp(ref.slice(130, 230));
const peHits = await aligner.map([
  { name: "pair1", seq: r1 },
  { name: "pair1", seq: r2 },
]);

for (const hit of peHits) {
  console.log(
    `read${hit.readNum} -> ${hit.contig}:${hit.refStart}-${hit.refEnd} strand=${hit.strand} mapq=${hit.mapq} cigar=${hit.cigarString}`
  );
}
console.log("Ref slice [0..20):", await aligner.getSequence("MT_slice", 0, 20));

