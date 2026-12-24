import { readFileSync } from "node:fs";
import { join } from "node:path";
import { planningHome } from "../projects/projects.home.js";

// `session` BR-78: the parts of a spec sheet a launch may declare in place of the whole of it, `{sheet}#{zone}` with the
// zone's heading as a slug, or `{sheet}#{id}`, an FR or a BR already there.

export interface SheetParts {
  zones: Set<string>;
  // Each FR's or BR's zone.
  zoneOf: Map<string, string>;
}
export type SheetReader = (projectId: string, sheet: string) => SheetParts | null;

const slugOf = (heading: string) => heading.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function sheetPartsOf(text: string): SheetParts {
  const parts: SheetParts = { zones: new Set(), zoneOf: new Map() };
  let zone = "";
  for (const line of text.split(/\r?\n/)) {
    const heading = /^## +(.+)$/.exec(line)?.[1];
    if (heading !== undefined) parts.zones.add((zone = slugOf(heading)));
    const id = /^- \*\*((?:FR|BR)-\d+)\*\*/.exec(line)?.[1];
    if (id !== undefined) parts.zoneOf.set(id, zone);
  }
  return parts;
}

// The checkout's page or domain sheet, null when it has none; a slug is unique across both folders.
export function readSheetParts(root: string, sheet: string): SheetParts | null {
  for (const folder of ["pages", "domain"]) {
    try {
      return sheetPartsOf(readFileSync(join(planningHome(root), ".planning", folder, `${sheet}.md`), "utf8"));
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

const split = (touch: string): [sheet: string, part: string | null] => {
  const at = touch.indexOf("#");
  return at < 0 ? [touch, null] : [touch.slice(0, at), touch.slice(at + 1)];
};

export function isKnownTouch(touch: string, partsOf: (sheet: string) => SheetParts | null): boolean {
  const [sheet, part] = split(touch);
  if (part === null) return true;
  const parts = partsOf(sheet);
  return parts !== null && (parts.zones.has(part) || parts.zoneOf.has(part));
}

// Whether two works meet on a sheet: one names it whole, both the same part, or one a zone and the other an FR or a BR of it.
export const doTouchesMeet = (a: string[], b: string[], partsOf: (sheet: string) => SheetParts | null): boolean =>
  a.some((x) =>
    b.some((y) => {
      const [sheet, part] = split(x);
      const [otherSheet, other] = split(y);
      if (sheet !== otherSheet) return false;
      if (part === null || other === null || part === other) return true;
      const zoneOf = partsOf(sheet)?.zoneOf;
      return zoneOf?.get(part) === other || zoneOf?.get(other) === part;
    }),
  );
