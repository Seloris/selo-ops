import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// `app` FR-27, FR-28: the demo reads as built one minor ahead of what it runs (0.60 → 0.61) for the API, the interface and
// the installer, so that the update badge shows, with a changelog whose newest section only is in between. Written in
// the demo's temporary folder and read by the real readers; the demo has no desktop program, so a restart is refused.
export function seedDemoUpdate(dir: string, version: string | null, today: Date) {
  const [major, minor] = (version ?? "0.1").split(".").map(Number) as [number, number];
  const next = `${String(major)}.${String(minor + 1)}`;
  const day = today.toISOString().slice(0, 10);
  const stateFile = join(dir, "rebuild-state.json");
  const distDir = join(dir, "dist");
  const changelogFile = join(dir, "changelog.md");
  mkdirSync(distDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ versions: { api: next, web: next, desktop: next }, pending: {} }));
  writeFileSync(join(distDir, `Selo Ops_${next}.0_x64_en-US.msi`), "");
  writeFileSync(
    changelogFile,
    [
      "# Changelog",
      "",
      `## ${next} — ${day}`,
      "",
      "- Ajouté — Le badge « Mise à jour disponible » s'affiche à côté de la version quand une version plus récente a été construite.",
      "- Corrigé — Le tableau de bord se recharge sans perdre le filtre choisi.",
      "",
      `## ${version ?? "0.1"} — ${day}`,
      "",
      "- Modifié — Le journal des changements est rédigé en français.",
      "",
    ].join("\n"),
  );
  return { stateFile, distDir, changelogFile };
}
