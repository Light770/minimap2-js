import { Aligner, buildIndexBytes, getBackendInfo, parseFastx } from "minimap2-js/browser";

export async function alignInBrowserApp(referenceFile: File, readsFile: File) {
  // Runs in Web Worker (wasm-worker) when available so UI stays responsive
  const info = await getBackendInfo();
  console.log("Running minimap2-js in browser:", info);

  // Build an in-memory .mmi index (or pass referenceFile directly to Aligner.create)
  const indexBytes = await buildIndexBytes(referenceFile, { preset: "map-ont" });

  await using aligner = await Aligner.create(indexBytes, {
    preset: "map-ont",
    tags: { cs: "short" },
  });

  const results = [];
  for await (const read of parseFastx(readsFile)) {
    const hits = await aligner.map(read);
    results.push({ readName: read.name, hits });
  }
  return results;
}

