import { statSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

// A file on this machine, a folder or anything unreadable not counted.
export function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}

// At most this many fs calls of a walk in flight: a big tree must not starve libuv's pool for the API's other reads.
const MAX_FS_CALLS = 32;
let inFlight = 0;
const waiting: (() => void)[] = [];

async function limited<T>(call: () => Promise<T>): Promise<T> {
  if (inFlight >= MAX_FS_CALLS) await new Promise<void>((resolve) => waiting.push(resolve));
  else inFlight++;
  try {
    return await call();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else inFlight--;
  }
}

// The bytes of a folder's files, links and junctions never followed; a missing or unreadable folder counts 0.
export async function folderSize(dir: string): Promise<number> {
  let entries;
  try {
    entries = await limited(() => readdir(dir, { withFileTypes: true }));
  } catch {
    return 0;
  }
  const sizes = await Promise.all(
    entries.map(async (e) => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return folderSize(path);
      if (!e.isFile()) return 0;
      try {
        return (await limited(() => lstat(path))).size;
      } catch {
        return 0;
      }
    }),
  );
  return sizes.reduce((a, b) => a + b, 0);
}
