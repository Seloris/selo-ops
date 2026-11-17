import { statSync } from "node:fs";

// A file on this machine, a folder or anything unreadable not counted.
export function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}
