import { createReadStream, existsSync, fstatSync, mkdirSync, openSync, closeSync, readSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { registerAlignerNodeHooks } from "../aligner.js";
import { registerWorkflowNodeHooks } from "../workflows.js";
import { registerWasmNodeHooks, type EmscriptenFS, type MountedPath } from "./wasm.js";

let mountCounter = 0;

export function installNodeHooks(): void {
  registerWasmNodeHooks({
    mountHostFile(mod: { FS: EmscriptenFS; NODEFS?: unknown }, hostPath: string, writable: boolean): MountedPath {
      const abs = resolve(hostPath);
      const dir = dirname(abs);
      const base = basename(abs);
      if (writable && !existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      const mountPoint = `/mm2_node_${++mountCounter}`;
      mod.FS.mkdirTree(mountPoint);
      const nodefs = mod.NODEFS ?? mod.FS.NODEFS;
      mod.FS.mount(nodefs, { root: dir }, mountPoint);
      return {
        virtualPath: `${mountPoint}/${base}`,
        cleanup: () => {
          try {
            mod.FS.unmount(mountPoint);
          } catch {
            // ignore
          }
        },
      };
    },

    checkMmiMemoryBudget(filePath: string, maxBytes: number): void {
      if (!existsSync(filePath)) return;
      const fd = openSync(filePath, "r");
      try {
        const header = Buffer.alloc(4);
        const bytesRead = readSync(fd, header, 0, 4, 0);
        if (bytesRead === 4 && header.toString("latin1") === "MMI\x02") {
          const stat = fstatSync(fd);
          if (stat.size > maxBytes) {
            const sizeMB = Math.round(stat.size / (1024 * 1024));
            const limitMB = Math.round(maxBytes / (1024 * 1024));
            throw new Error(
              `Prebuilt .mmi index (${sizeMB} MB) exceeds 32-bit WASM safe heap limit (${limitMB} MB). ` +
                `Use backend: "native" in Node.js for multi-GB .mmi indexes, or pass the FASTA file so WASM can chunk it automatically.`
            );
          }
        }
      } finally {
        closeSync(fd);
      }
    },
  });

  registerAlignerNodeHooks({
    fileExists(filePath: string): boolean {
      return existsSync(filePath);
    },
    openFileStream(filePath: string): ReadableStream<Uint8Array> {
      const nodeStream = createReadStream(filePath);
      return Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
    },
  });

  registerWorkflowNodeHooks({
    createTempPath(prefix: string, ext: string): string {
      return join(
        tmpdir(),
        `${prefix}_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`
      );
    },
    removeFileIfExists(filePath: string): void {
      try {
        if (existsSync(filePath)) unlinkSync(filePath);
      } catch {
        // ignore
      }
    },
  });
}

