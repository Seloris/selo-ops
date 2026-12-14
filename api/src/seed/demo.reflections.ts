import type { AppSettingsRepository } from "../features/settings/settings.repository.js";

type Work = { sessionId: string; projectId: string; listProjectId: string; worktree: string; folder: string; title: string };

// `reflection` BR-01 to BR-05, sessions-live FR-212, FR-213: harbor-mobile's work merged into its target with its reflection
// read (two blocking points, two notes written alone, two proposals waiting, one of them the plugin's), a train's work
// merged with none (« Réflexion : rien »), and the statistics work's reflection running.
export async function seedReflections(appSettings: Pick<AppSettingsRepository, "write">, at: string, { done, none, running }: { done: Work; none: Work; running: Work }) {
  const record = ({ projectId, listProjectId, worktree, folder, title }: Work) => ({ projectId, listProjectId, worktree, folder, title, sentRunId: null, at, result: null, proposals: [] });
  const known = ["Une question t'a attendu 38 min : « La note suit-elle la tournée réimprimée ? »", "Corrections demandées en review : La note n'apparaît pas sur la feuille imprimée"];
  await appSettings.write("reflections", {
    seen: {},
    records: {
      [done.sessionId]: {
        ...record(done),
        state: "done",
        known,
        sentRunId: "demo-run",
        result: {
          retro: `.planning/retros/2026-12-14-${done.worktree}.md`,
          commit: "9e4b2c7",
          blockers: [
            { what: "Une question t'a attendu 38 min : « La note suit-elle la tournée réimprimée ? »", cause: "La fiche de la tournée le disait (FR-12) ; l'agent ne l'a pas relue avant de demander." },
            { what: "Corrections demandées en review : la note n'apparaît pas sur la feuille imprimée", cause: "Le gabarit d'impression n'était pas dans les fichiers lus ; aucun test ne couvre l'impression." },
          ],
          done: [
            { destination: "memory", file: ".claude/rules/memory.md", text: "La feuille de tournée imprimée vient de mobile/src/print/round.html, hors des écrans." },
            { destination: "debt", file: ".planning/technical-debt.md", text: "Aucun test ne couvre la feuille de tournée imprimée." },
          ],
        },
        proposals: [
          {
            scope: "project", file: "mobile/CLAUDE.md", title: "Lire le gabarit d'impression avec l'écran", text: "Un changement de l'écran de tournée relit aussi son gabarit d'impression, et vérifie la feuille imprimée.",
            change: "@@ -41,2 +41,3 @@ ## Conventions\n - Screens live in mobile/src/screens/, one folder per round step.\n+- A change to the round screen also reads mobile/src/print/round.html and checks the printed sheet.\n - Labels go through the i18n keys.", status: "waiting", settledAt: null, ticketId: null,
          },
          {
            scope: "plugin", file: "skills/fastlane/SKILL.md", title: "Relire les fiches avant toute question", text: "Avant de poser une question, le travail relit les fiches de la page touchée et de son domaine.",
            change: "@@ -30,1 +30,2 @@ ## Steps\n 2. **Explore** the code the change touches.\n+   Before any question, read the page's and its domain's sheets.", status: "waiting", settledAt: null, ticketId: null,
          },
        ],
      },
      [none.sessionId]: { ...record(none), state: "none", known: [] },
      [running.sessionId]: { ...record(running), state: "sent", known: ["La session s'est arrêtée : Tests rouges sur stats.service.test.ts"], sentRunId: "demo-run" },
    },
  });
}
