import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bug } from "../features/bugs/bugs.schema.js";

// `bugs` FR-01 to FR-03: the bug monitor's list, one of each case the page shows: open with a project (« Envoyer au
// moniteur »), open without one, launched and fixed; found in sessions the demo lists, so that their link opens one.
export function seedBugs(bugsDir: string, root: string, at: (secondsAgo: number) => string): void {
  const stamp = (secondsAgo: number) => at(secondsAgo).replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const project = (name: string) => ({ name, folder: `${root}/${name}` });
  const bugs: (Omit<Bug, "id" | "createdAt" | "updatedAt"> & { age: number; changed?: number })[] = [
    {
      age: 600, status: "open", project: project("ledger-api"), sessionId: "2b8f6c15-4e7d-4a91-b3c0-8d2e5f6a1b97",
      title: "L'arrondi de la TVA ignore les avoirs",
      description: "The VAT rounding per line, fixed by the session, still rounds **credit notes** on the total: a credit note of three lines is off by one cent.",
      evidence: "The session's last test run:\n\n```\nFAIL api/src/invoices/vat.test.ts > rounds a credit note per line\nexpected -12.34 to be -12.35\n```",
      fixPrompt: "Round the VAT of a credit note per line, as an invoice's (invoice BR-04), and add the failing case to vat.test.ts.",
    },
    {
      age: 3600, status: "open", project: null, sessionId: "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36",
      title: "Le hook d'export perd le récapitulatif d'un tour arrêté",
      description: "A session stopped with Échap reads « Arrêtée » with no recap, while its last message holds one. The fix belongs to the selo plugin, which Selo Ops does not list as a project.",
      evidence: "- export file: `recap: null`\n- last message: « Le build casse sur SessionRow.tsx:42 »",
      fixPrompt: "In the selo plugin's stop hook, keep the last message's recap when the turn is interrupted.",
    },
    {
      age: 7200, changed: 1800, status: "launched", project: project("atelier-web"), sessionId: "91d0b7e3-2c4a-4f68-b5e9-7a13c8f20d54",
      title: "Le code promo disparaît au retour sur le panier depuis le paiement",
      description: "The promo code is kept across sessions, but not when the person goes back from the payment step.",
      evidence: "cart FR-07 holds for a reload only.",
      fixPrompt: "Keep the promo code when going back from the payment step to the cart (cart FR-07).",
    },
    {
      age: 86400, changed: 43200, status: "fixed", project: project("selo-ops"), sessionId: "0d5e8b27-6a1c-4f93-8e42-c7b0a3d9f1e6",
      title: "Le tableau des sessions clignote à chaque rafraîchissement",
      description: "Every 5 s refresh re-renders the whole list, the hovered row losing its hover.",
      evidence: "React profiler: the list re-mounts on each poll.",
      fixPrompt: "Keep the session rows' keys stable across refreshes.",
    },
  ];
  mkdirSync(bugsDir, { recursive: true });
  for (const [index, { age, changed, ...bug }] of bugs.entries()) {
    const id = `${stamp(age)}-${String(index + 1)}`;
    writeFileSync(join(bugsDir, `${id}.json`), `${JSON.stringify({ id, ...bug, createdAt: at(age), updatedAt: at(changed ?? age) }, null, 2)}\n`);
  }
}
