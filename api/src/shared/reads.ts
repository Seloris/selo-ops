import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";
import type { Clock } from "./clock.js";

// The reads a page's polls share: its 8 to 16 GETs, sent together, each asked for the same list built again. For the GET
// requests alone, `forMs` at most from the start of the read (0: nothing kept); a loop, an action, and a GET that writes
// (`fresh`) always read as things are. What is given is shared: no caller ever changes it.
export interface SharedReads {
  // Opens the sharing for a GET; any other method clears what is kept when it starts and as it answers.
  requests: RequestHandler;
  read<T>(key: string, make: () => T): T;
  fresh<T>(run: () => T): T;
}

export function createSharedReads({ clock, forMs }: { clock: Clock; forMs: number }): SharedReads {
  const polls = new AsyncLocalStorage<boolean>();
  const kept = new Map<string, { at: number; value: unknown }>();
  // Built from fresh reads: one kept inside another would add their ages.
  const fresh = <T>(run: () => T): T => polls.run(false, run);
  return {
    fresh,
    requests: (req, res, next) => {
      if (req.method === "GET") return polls.run(true, next);
      kept.clear();
      const end = res.end.bind(res) as (...args: unknown[]) => typeof res;
      // Before the answer leaves, so that the poll it sets off never finds what one kept meanwhile.
      res.end = ((...args: unknown[]) => {
        kept.clear();
        return end(...args);
      }) as typeof res.end;
      next();
    },
    read: <T>(key: string, make: () => T): T => {
      if (polls.getStore() !== true || forMs === 0) return make();
      const now = clock.now().getTime();
      const found = kept.get(key);
      if (found !== undefined && now >= found.at && now - found.at < forMs) return found.value as T;
      const value = fresh(make);
      const entry = { at: now, value };
      kept.set(key, entry);
      if (value instanceof Promise) value.catch(() => { if (kept.get(key) === entry) kept.delete(key); });
      return value;
    },
  };
}
