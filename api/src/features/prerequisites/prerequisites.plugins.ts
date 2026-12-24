import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { SeloPluginName, SeloPluginState } from "./prerequisites.schema.js";

// Claude Code's own files, read on each call, never written: what is installed, what is enabled, the marketplaces it knows.

export const MARKETPLACE = "selo";

const record = z.record(z.string(), z.unknown());
const installsSchema = z.object({ plugins: record });
const userInstallSchema = z.object({ scope: z.literal("user") });
const settingsSchema = z.object({ enabledPlugins: record.optional() });
const knownSchema = z.object({ source: z.object({ source: z.string(), path: z.string().optional(), repo: z.string().optional(), url: z.string().optional(), package: z.string().optional() }) });
const LOCAL_SOURCES = ["directory", "file"];

export interface SeloPluginReader {
  stateOf(name: SeloPluginName): SeloPluginState;
  // `project` BR-68: the « selo » marketplace Claude Code knows, else the folder to add.
  marketplace(): { source: string; isKnown: boolean };
}

function readJson(file: string): unknown {
  try {
    // A BOM, as an editor on Windows may save it, is not a JSON error.
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

export function createSeloPluginReader({ pluginsFile, settingsFile, mainCheckout }: { pluginsFile: string; settingsFile: string; mainCheckout: string }): SeloPluginReader {
  const marketplacesFile = join(dirname(pluginsFile), "known_marketplaces.json");
  return {
    stateOf: (name) => {
      const installs = installsSchema.safeParse(readJson(pluginsFile));
      const settings = settingsSchema.safeParse(readJson(settingsFile));
      if (!installs.success || !settings.success) return "missing";
      // By plugin name, whatever its marketplace: a selo-flow installed from a fork is still selo-flow (`session` BR-01).
      const keys = Object.entries(installs.data.plugins)
        .filter(([key, entries]) => key.split("@")[0] === name && Array.isArray(entries) && entries.some((e) => userInstallSchema.safeParse(e).success))
        .map(([key]) => key);
      if (keys.length === 0) return "missing";
      if (keys.some((key) => settings.data.enabledPlugins?.[key] === true)) return "ready";
      // Off: only the one an installation would enable again; a fork's stays off, the installation adding this marketplace's.
      return keys.includes(`${name}@${MARKETPLACE}`) ? "disabled" : "missing";
    },
    marketplace: () => {
      const all = record.safeParse(readJson(marketplacesFile)).data ?? {};
      if (!Object.hasOwn(all, MARKETPLACE)) return { source: mainCheckout, isKnown: false };
      const known = knownSchema.safeParse(all[MARKETPLACE]);
      // One written in a way not read here is known all the same: adding ours would replace it.
      if (!known.success) return { source: MARKETPLACE, isKnown: true };
      const { source, path, repo, url, package: npm } = known.data.source;
      if (LOCAL_SOURCES.includes(source) && path !== undefined && !existsSync(path)) return { source: mainCheckout, isKnown: false };
      return { source: path !== undefined && LOCAL_SOURCES.includes(source) ? path : (repo ?? url ?? npm ?? MARKETPLACE), isKnown: true };
    },
  };
}
