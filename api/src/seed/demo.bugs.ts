import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Bug } from "../features/bugs/bugs.schema.js";

// `bugs` FR-01 to FR-06: the bug monitor's list, one of each case the page shows: open with a project, open without one,
// launched, fixed and dismissed, and a malformed file named above the list; found in sessions the demo lists, so that their
// link opens one.
// Returns the ids written, in the list's order (open, open, launched, fixed, dismissed).
export function seedBugs(bugsDir: string, root: string, at: (secondsAgo: number) => string): string[] {
  const stamp = (secondsAgo: number) => at(secondsAgo).replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const project = (name: string) => ({ name, folder: `${root}/${name}` });
  const bugs: (Omit<Bug, "id" | "createdAt" | "updatedAt"> & { age: number; changed?: number })[] = [
    {
      age: 600, status: "open", project: project("ledger-api"), sessionId: "2b8f6c15-4e7d-4a91-b3c0-8d2e5f6a1b97",
      title: "L'arrondi de la TVA ignore les avoirs",
      description: "L'arrondi de la TVA par ligne, corrigé par la session, arrondit encore les **avoirs** sur le total : un avoir de trois lignes est faux d'un centime.",
      evidence: "Dernière exécution des tests de la session :\n\n```\nFAIL api/src/invoices/vat.test.ts > rounds a credit note per line\nexpected -12.34 to be -12.35\n```",
      fixPrompt: "Le calcul de la TVA d'un avoir arrondit sur le total au lieu de chaque ligne, dans api/src/invoices/ : arrondir la TVA d'un avoir par ligne comme celle d'une facture (invoice BR-04), et ajouter le cas en échec à vat.test.ts.",
    },
    {
      age: 3600, status: "open", project: null, sessionId: "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36",
      title: "Le hook d'export perd le récapitulatif d'un tour arrêté",
      description: "Une session arrêtée par Échap affiche « Arrêtée » sans récapitulatif, alors que son dernier message en contient un. La correction relève du plugin selo, que Selo Ops ne liste pas comme projet.",
      evidence: "- fichier d'export : `recap: null`\n- dernier message : « Le build casse sur SessionRow.tsx:42 »",
      fixPrompt: "Le hook d'arrêt du plugin selo écrit `recap: null` quand un tour est interrompu : garder le récapitulatif du dernier message dans l'export de la session arrêtée.",
    },
    {
      age: 7200, changed: 1800, status: "launched", project: project("atelier-web"), sessionId: "91d0b7e3-2c4a-4f68-b5e9-7a13c8f20d54",
      title: "Le code promo disparaît au retour sur le panier depuis le paiement",
      description: "Le code promo est conservé d'une session à l'autre, mais pas quand la personne revient de l'étape de paiement.",
      evidence: "cart FR-07 ne tient que pour un rechargement.",
      fixPrompt: "Le code promo disparaît au retour du paiement vers le panier : le conserver dans ce retour comme au rechargement (cart FR-07).",
    },
    {
      age: 86400, changed: 43200, status: "fixed", project: project("selo-ops"), sessionId: "0d5e8b27-6a1c-4f93-8e42-c7b0a3d9f1e6",
      title: "Le tableau des sessions clignote à chaque rafraîchissement",
      description: "Chaque rafraîchissement de 5 s redessine toute la liste, la ligne survolée perdant son survol.",
      evidence: "Profileur React : la liste est remontée à chaque interrogation.",
      fixPrompt: "Les lignes du tableau des sessions sont remontées à chaque rafraîchissement : garder leurs clés stables d'un rafraîchissement à l'autre, pour que le survol tienne.",
    },
    {
      age: 172800, changed: 90000, status: "dismissed", project: project("selo-ops"), sessionId: "d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58",
      title: "Le script app:demo ne libère pas le port à l'arrêt",
      description: "Après un arrêt par Ctrl+C, le port 3101 reste pris quelques secondes.",
      evidence: "`EADDRINUSE` au redémarrage immédiat ; libre après 5 s.",
      fixPrompt: "Le port 3101 reste pris après Ctrl+C dans selo-run.mjs : le libérer à l'arrêt de la démo, pour qu'un redémarrage immédiat réussisse (session d3b16f74-e0a9-4c25-87d1-4f9e2b6c0a58).",
    },
  ];
  mkdirSync(bugsDir, { recursive: true });
  // `bug-monitor` BR-09: a file that is no entry, named above the list.
  writeFileSync(join(bugsDir, "20261101-090000-1.json"), "{ \"id\": \"20261101-090000-1\", \"title\": ");
  return [...bugs.entries()].map(([index, { age, changed, ...bug }]) => {
    const id = `${stamp(age)}-${String(index + 1)}`;
    writeFileSync(join(bugsDir, `${id}.json`), `${JSON.stringify({ id, ...bug, createdAt: at(age), updatedAt: at(changed ?? age) }, null, 2)}\n`);
    return id;
  });
}
