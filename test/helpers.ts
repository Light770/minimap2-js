import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
// Works whether executed from test/ or dist/test/
const jsRoot = __dirname.endsWith(`${join("dist", "test")}`)
  ? resolve(__dirname, "..", "..")
  : resolve(__dirname, "..");

export const JS_ROOT = jsRoot;
export const REPO_ROOT = resolve(jsRoot, "..");
export const TEST_DATA_DIR = join(REPO_ROOT, "test");

export function fixturePath(name: string): string {
  return join(TEST_DATA_DIR, name);
}
