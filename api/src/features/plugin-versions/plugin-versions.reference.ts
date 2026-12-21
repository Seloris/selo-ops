import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

// `project` BR-38: the « selo » marketplace a checkout holds, and each of its plugins' version as its plugin.json gives it.

export const MARKETPLACE = "selo";

const marketplaceSchema = z.object({
  name: z.string(),
  plugins: z.array(z.object({ name: z.string(), source: z.unknown() })),
});
const pluginSchema = z.object({ version: z.string().min(1) });

export interface DevelopedPlugin {
  name: string;
  version: string | null;
}

export interface ReferenceReader {
  // Null when the checkout holds no « selo » marketplace.
  read(root: string): DevelopedPlugin[] | null;
}

// Each file read again only when its mtime or size changed: the page asks on every open.
export function createReferenceReader(): ReferenceReader {
  const cache = new Map<string, { stamp: string; value: unknown }>();
  const readJson = <T>(file: string, schema: z.ZodType<T>): T | null => {
    let stamp: string;
    try {
      const s = statSync(file);
      stamp = `${String(s.mtimeMs)}:${String(s.size)}`;
    } catch {
      cache.delete(file);
      return null;
    }
    const kept = cache.get(file);
    if (kept?.stamp === stamp) return kept.value as T | null;
    let value: T | null = null;
    try {
      const parsed = schema.safeParse(JSON.parse(readFileSync(file, "utf8")));
      value = parsed.success ? parsed.data : null;
    } catch {
      // half-written or not JSON: unknown until the file changes
    }
    cache.set(file, { stamp, value });
    return value;
  };
  return {
    read: (root) => {
      const marketplace = readJson(join(root, ".claude-plugin", "marketplace.json"), marketplaceSchema);
      if (marketplace === null || marketplace.name !== MARKETPLACE) return null;
      return marketplace.plugins.map(({ name, source }) => ({
        name,
        // A source outside the checkout (a repository, a URL) gives no version here.
        version: typeof source === "string" ? (readJson(join(root, source, ".claude-plugin", "plugin.json"), pluginSchema)?.version ?? null) : null,
      }));
    },
  };
}
