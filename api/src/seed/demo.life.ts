import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "../db/client.js";
import { localDayOf } from "../features/life/life.dates.js";
import { createLifeRepository } from "../features/life/life.repository.js";
import { ARTEFACTS_DIR, LIFEOS_DIR, VAULT_KEY } from "../features/life/life.vault.js";
import { createNotificationRepository } from "../features/push/push.repository.js";
import { createAppSettingsRepository } from "../features/settings/settings.repository.js";
import type { Clock } from "../shared/clock.js";

// The LifeOS mockup's notes, by folder of the vault's `LifeOS` folder ("" for itself); `[[Retours bêta]]` cites a note the vault lacks.
const NOTES: [string, string, string][] = [
  ["Areas/Aria/Aria Cuisine", "Plan de lancement", "## Objectif\nLancer la bêta avec 20 recettes et 5 testeurs. Voir [[Vision Aria]] pour le cap, et [[Retours bêta]] pour ce qu'on apprend.\n\n## Étapes\n- Choisir les recettes, à partir de [[Idées de fonctionnalités]]\n- Page d'accueil : reprendre la [[Charte graphique commune]]\n- Prix : comparer avec [[Concurrents]]\n\n## Avant le lancement\n- [ ] Tester l'import sur 10 recettes\n- [x] Réserver le nom de domaine\n"],
  ["Areas/Aria/Aria Cuisine", "Idées de fonctionnalités", "- Scanner le frigo et proposer 3 plats\n- Minuteur par étape\n- Portions ajustables\n"],
  ["Areas/Aria/Aria Cuisine", "Concurrents", "Trois apps, entre 3 € et 6 € par mois. Aucune ne part du frigo.\n"],
  ["Areas/Aria", "Vision Aria", "Une famille de petites apps du quotidien, simples et belles. Premier pas : [[Plan de lancement]] d'Aria Cuisine.\n\nElles partagent la [[Charte graphique commune]].\n"],
  ["Areas/Aria", "Charte graphique commune", "## Couleurs\nMenthe et violet.\n\n## Typo\nOutfit.\n"],
  ["Areas/Maison/Travaux salle de bain", "Devis plombier", "Premier devis : 4 200 €. Attendre le second avant de signer.\n"],
  ["Areas/Admin et finances", "Infos contrat mutuelle", "Résiliation avant le 31 octobre. Garantie optique : 200 € tous les 2 ans.\n"],
  ["", "Livres à lire", "- Project Hail Mary\n- Les Furtifs\n- Shape Up\n"],
];

// `life` BR-04, BR-06: the demo's vault, a real git folder with no remote, its sync shown « démo », never pushed; the
// mockup's Areas, projects, to-dos (dates around today, so that every group fills) and favourites.
export async function seedDemoLife(db: Database, clock: Clock, vaultDir: string): Promise<void> {
  const now = clock.now();
  const day = (offset: number) => localDayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const life = createLifeRepository(db);
  const area = async (name: string, color: "id-1" | "id-2" | "id-3" | "id-4") => (await life.addArea({ name, color, createdAt: now })).id;
  const aria = await area("Aria", "id-3");
  const sante = await area("Santé", "id-2");
  const maison = await area("Maison", "id-1");
  const admin = await area("Admin et finances", "id-4");
  const project = async (areaId: number, name: string, description: string, dueDate: string | null) => (await life.addProject({ areaId, name, description, dueDate, createdAt: now })).id;
  const cuisine = await project(aria, "Aria Cuisine", "L'app de recettes et son lancement", day(35));
  const jardin = await project(aria, "Aria Jardin", "Suivi du potager", null);
  await project(aria, "Aria Marque", "Nom, logo, site vitrine", null);
  const sdb = await project(maison, "Travaux salle de bain", "Devis, artisans, planning", day(80));
  // `life` BR-09: a « Bloc-notes » already written.
  await life.updateProject(cuisine, { scratchpad: "Idées de lancement\n- une recette par jour la première semaine\n- demander à Léa pour les photos\n\nPrix : entre 2 et 4 € par mois ?" });

  type Filing = { areaId: number } | { projectId: number } | Record<string, never>;
  const todo = async (title: string, filing: Filing, dueDate: string | null, more: { reminderTime?: string; repeat?: "monthly"; doneOn?: string; remindedFor?: string } = {}) =>
    life.addTodo({ title, areaId: null, projectId: null, ...filing, dueDate, reminderTime: more.reminderTime ?? null, repeat: more.repeat ?? "none", anchorDay: more.repeat === "monthly" && dueDate !== null ? Number(dueDate.slice(8)) : null, doneOn: more.doneOn ?? null, remindedFor: more.remindedFor ?? null, createdAt: now });
  // `life` BR-03: a reminder already raised, so that the notification centre shows one.
  const tva = await todo("Déclarer la TVA du trimestre", { areaId: admin }, day(-3), { reminderTime: "09:00", remindedFor: `${day(-3)}T09:00` });
  await createNotificationRepository(db).add([{ sessionId: String(tva.id), projectId: "", projectName: "Admin et finances", state: "reminder", title: tva.title, createdAt: new Date(now.getTime() - 3 * 3600_000) }]);
  await todo("Appeler le garagiste", {}, day(0), { reminderTime: "16:00" });
  await todo("Choisir 20 recettes de lancement", { projectId: cuisine }, day(0));
  await todo("Réserver le train pour Lyon", {}, day(0));
  await todo("Prendre rdv ophtalmo", { areaId: sante }, day(0));
  await todo("Renouveler l'assurance habitation", { areaId: maison }, day(0), { doneOn: day(0) });
  await todo("Payer le loyer", { areaId: maison }, day(2), { repeat: "monthly" });
  await todo("Écrire la page d'accueil", { projectId: cuisine }, day(1));
  await todo("Trouver 5 bêta-testeurs", { projectId: cuisine }, day(4), { reminderTime: "10:00" });
  await todo("Fixer le prix", { projectId: cuisine }, null);
  await todo("Comparer les devis plombier", { projectId: sdb }, null);
  await todo("Déposer la marque Aria à l'INPI", { areaId: aria }, day(12));
  await todo("Semer les fèves", { projectId: jardin }, day(3));
  await todo("Trier les photos de l'été", {}, null);

  const favourite = (label: string, url: string, filing: Filing = {}) => life.addFavourite({ label, url, areaId: null, projectId: null, ...filing, createdAt: now });
  await favourite("✉ Mails", "https://mail.google.com");
  await favourite("🏦 Banque", "https://example.com/banque");
  await favourite("📁 Drive", "https://drive.google.com");
  await favourite("🧾 Impôts", "https://www.impots.gouv.fr");
  await favourite("🎨 Figma Aria", "https://www.figma.com", { areaId: aria });
  await favourite("🌐 Prod", "https://example.com/aria-cuisine", { projectId: cuisine });

  // `settings` BR-37: the notes under the vault's `LifeOS` folder, beside its `Artefacts` one.
  for (const [folder, title, text] of NOTES) {
    mkdirSync(join(vaultDir, LIFEOS_DIR, folder), { recursive: true });
    writeFileSync(join(vaultDir, LIFEOS_DIR, folder, `${title}.md`), text);
  }
  mkdirSync(join(vaultDir, ARTEFACTS_DIR), { recursive: true });
  // Without git, a plain folder: its notes still read.
  try {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: vaultDir, stdio: "ignore" });
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Demo");
    git("config", "user.email", "demo@example.com");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "no-hooks");
    git("add", "-A");
    git("commit", "-q", "-m", "lifeos: start");
  } catch {
    // The notes are there either way.
  }
  await createAppSettingsRepository(db).write(VAULT_KEY, { path: vaultDir, isDemo: true });
}
