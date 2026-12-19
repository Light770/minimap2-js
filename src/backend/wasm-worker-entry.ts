import { WasmBackendEngine } from "./wasm.js";
import type { BackendAlignerHandle, MapCallParams } from "./interface.js";
import type { NormalizedBridgeOptions, OutputFormat, SequenceRecord } from "../types.js";

interface WorkerRequest {
  id: number;
  method: string;
  args: unknown[];
}

const engine = new WasmBackendEngine();
const handles = new Map<number, BackendAlignerHandle>();
let nextHandleId = 1;

async function handleRequest(req: WorkerRequest): Promise<unknown> {
  const { method, args } = req;
  switch (method) {
    case "getInfo":
      return engine.getInfo();
    case "createFromSeqs": {
      const h = await engine.createFromSeqs(
        args[0] as SequenceRecord[],
        args[1] as NormalizedBridgeOptions
      );
      const id = nextHandleId++;
      handles.set(id, h);
      return id;
    }
    case "createFromBytes": {
      const h = await engine.createFromBytes(
        args[0] as Uint8Array,
        args[1] as string,
        args[2] as NormalizedBridgeOptions
      );
      const id = nextHandleId++;
      handles.set(id, h);
      return id;
    }
    case "getMeta": {
      const h = handles.get(args[0] as number);
      if (!h) throw new Error("Aligner handle not found");
      return h.getMeta();
    }
    case "getContigs": {
      const h = handles.get(args[0] as number);
      if (!h) throw new Error("Aligner handle not found");
      return h.getContigs();
    }
    case "getSequence": {
      const h = handles.get(args[0] as number);
      if (!h) throw new Error("Aligner handle not found");
      return h.getSequence(args[1] as string, args[2] as number, args[3] as number);
    }
    case "map": {
      const h = handles.get(args[0] as number);
      if (!h) throw new Error("Aligner handle not found");
      return h.map(args[1] as MapCallParams);
    }
    case "exportIndexBytes": {
      const h = handles.get(args[0] as number);
      if (!h || !h.exportIndexBytes) throw new Error("exportIndexBytes unavailable");
      return h.exportIndexBytes();
    }
    case "buildIndexBytes": {
      return engine.buildIndexBytes(
        args[0] as Uint8Array,
        args[1] as string,
        args[2] as NormalizedBridgeOptions
      );
    }
    case "mapFilesStandalone": {
      const lines: string[] = [];
      await engine.mapFilesStandalone(
        args[0] as string,
        args[1] as string[],
        args[2] as OutputFormat,
        undefined,
        args[3] as NormalizedBridgeOptions,
        (batch) => lines.push(...batch)
      );
      return lines;
    }
    case "close": {
      const id = args[0] as number;
      const h = handles.get(id);
      if (h) {
        await h.close();
        handles.delete(id);
      }
      return undefined;
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

const g = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

g.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  handleRequest(req)
    .then((result) => {
      if (result instanceof Uint8Array) {
        g.postMessage({ id: req.id, ok: true, result }, [result.buffer]);
      } else {
        g.postMessage({ id: req.id, ok: true, result });
      }
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      g.postMessage({ id: req.id, ok: false, error: msg });
    });
};

