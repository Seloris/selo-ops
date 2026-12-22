import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExportGuidedFile, ExportGuidedReview } from "../features/sessions/sessions.export.js";
import type { SessionFileReadingRepository } from "../features/sessions/sessions.repository.js";

// `session` BR-96 to BR-99, sessions-live FR-224 to FR-228: atelier-web's guided reviews the browser test reads, each in a
// real worktree: one nothing is read of, one back after a comment (a file changed since, the others validated), and one at
// work on two comments.

export const GUIDED_FRESH = "c1e3a5b7-9d2f-4a61-8c3e-5b7d9f1a3c01";
export const GUIDED_BACK = "c2f4b6d8-0e3a-4b72-9d4f-6c8e0a2b4d02";
export const GUIDED_RESUMING = "c3a5c7e9-1f4b-4c83-ae5a-7d9f1b3c5e03";

const COMMAND = `import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { orders } from "../orders/order.model";
import { returnLabels, type ReturnLabel } from "./returnLabel.model";
import { renderPdf } from "../shared/pdf/renderPdf";
import { conflict, notFound } from "../shared/http/problems";

// A second request for the same order returns the label already made.
export async function createReturnLabel(orderId: number): Promise<ReturnLabel> {
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order) throw notFound("order", orderId);
  if (order.status !== "delivered") throw conflict("order-not-delivered");

  const existing = await db.query.returnLabels.findFirst({ where: eq(returnLabels.orderId, orderId) });
  if (existing) return existing;

  const pdf = await renderPdf("return-label", { order, copies: 1 });
  const [label] = await db.insert(returnLabels).values({ orderId, pdf }).returning();
  return label;
}
`;

const SERVICE_BEFORE = `import { formatMoney } from "../shared/money";
import type { Order } from "./order.model";

export function orderView(order: Order) {
  return {
    id: order.id,
    status: order.status,
    canCancel: order.status === "pending",
    total: formatMoney(order.total),
  };
}
`;
// The version the person read first, then the one the session wrote after their comment.
const SERVICE_V1 = SERVICE_BEFORE.replace(`    canCancel: order.status === "pending",\n`, `    canCancel: order.status === "pending",\n    canReturn: order.status === "delivered",\n`);
const SERVICE_V2 = `import { daysSince } from "../shared/dates";
import { formatMoney } from "../shared/money";
import type { Order } from "./order.model";

const RETURN_WINDOW_DAYS = 30;

export function orderView(order: Order) {
  return {
    id: order.id,
    status: order.status,
    canCancel: order.status === "pending",
    canReturn:
      order.status === "delivered" &&
      daysSince(order.deliveredAt) <= RETURN_WINDOW_DAYS,
    total: formatMoney(order.total),
  };
}
`;

const PATHS = {
  command: "api/src/returns/createReturnLabel.command.ts",
  service: "api/src/orders/orders.service.ts",
  test: "api/test/returns/returnLabels.routes.test.ts",
  button: "web/src/features/orders/PrintReturnLabelButton.tsx",
  old: "web/src/features/orders/ReturnHint.tsx",
};
const COMMITTED = { [PATHS.service]: SERVICE_BEFORE, [PATHS.old]: `export const ReturnHint = () => <p>Contactez-nous pour un retour.</p>;\n` };
const written = (service: string) => ({
  [PATHS.command]: COMMAND,
  [PATHS.service]: service,
  [PATHS.test]: `import request from "supertest";
import { expect, it } from "vitest";
import { app, seedOrder } from "../setup";

it("refuses the label of an order not delivered", async () => {
  const order = await seedOrder({ status: "pending" });
  const res = await request(app).post(\`/orders/\${order.id}/return-label\`);
  expect(res.status).toBe(409);
});
`,
  [PATHS.button]: `import { Button } from "../../shared/ui/Button";

export function PrintReturnLabelButton({ orderId }: { orderId: number }) {
  return <Button href={\`/api/orders/\${orderId}/return-label\`}>Imprimer l’étiquette de retour</Button>;
}
`,
});

const file = (path: string, line: string, over: Partial<ExportGuidedFile> = {}): ExportGuidedFile => ({ path, from: null, component: path.split("/")[0] ?? null, test: false, kind: "new", line, answer: null, ...over });
const filesOf = (serviceAnswer: string | null = null): ExportGuidedFile[] => [
  file(PATHS.command, "Crée l’étiquette d’une commande livrée, ou rend celle qui existe."),
  file(PATHS.service, "Ajoute « peut être retournée » au statut d’une commande.", { kind: "changed", answer: serviceAnswer }),
  file(PATHS.test, "Une commande non livrée est refusée.", { test: true }),
  file(PATHS.button, "Le bouton « Imprimer l’étiquette de retour »."),
  file(PATHS.old, "L’ancienne consigne, remplacée par le bouton.", { kind: "deleted" }),
];

export interface DemoGuidedSession {
  id: string;
  worktree: string;
  phase: "turn-ended" | "working";
  age: number;
  request: string;
  files: ExportGuidedFile[];
}
export const GUIDED_SESSIONS: DemoGuidedSession[] = [
  { id: GUIDED_FRESH, worktree: "guided-return-label", phase: "turn-ended", age: 150, request: "Étiquette de retour imprimable depuis la commande", files: filesOf() },
  { id: GUIDED_BACK, worktree: "guided-return-window", phase: "turn-ended", age: 210, request: "Délai de retour de 30 jours sur la commande", files: filesOf("Le délai de 30 jours est vérifié, dans une constante nommée.") },
  { id: GUIDED_RESUMING, worktree: "guided-return-button", phase: "working", age: 40, request: "Bouton d’étiquette de retour sur la commande", files: filesOf() },
];

export const guidedMarkOf = (s: DemoGuidedSession, base: string | null, file: string, at: string): ExportGuidedReview => ({
  step: "open",
  file,
  at,
  list: { lane: "fastlane", base, checks: { tests: { ok: true, line: "api 214 tests, web 96 tests" }, browser: { ok: true, line: "2 scénarios, aucun écart" } }, files: s.files },
});

// Each session's worktree, its former files committed: gives each one's commit, null without git (the files then read with
// nothing from before the work).
export function writeGuidedWorktrees(repository: string, worktreeRootOf: (name: string) => string): Map<string, string | null> {
  const write = (root: string, files: Record<string, string>) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  };
  return new Map(
    GUIDED_SESSIONS.map(({ id, worktree }) => {
      const root = worktreeRootOf(worktree);
      let base: string | null = null;
      try {
        const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
        git(repository, "worktree", "add", "-q", "-b", `claude/${worktree}`, root);
        writeFileSync(join(repository, ".git", "worktrees", worktree, "gitdir"), `${root}/.git\n`);
        write(root, COMMITTED);
        git(root, "add", "--", ...Object.keys(COMMITTED));
        git(root, "commit", "-q", "-m", "feat(orders): order view");
        base = git(root, "rev-parse", "HEAD");
      } catch {
        mkdirSync(root, { recursive: true });
      }
      rmSync(join(root, PATHS.old), { force: true });
      write(root, written(id === GUIDED_BACK ? SERVICE_V2 : SERVICE_V1));
      return [id, base];
    }),
  );
}

// What the person read; a comment sent before its session's mark is answered, one sent after it still under way.
export async function seedGuidedReadings(readings: SessionFileReadingRepository, now: number) {
  const read = (sessionId: string, path: string, content: string) => ({ sessionId, path, content, hash: createHash("sha256").update(content).digest("hex") });
  const comment = async (sessionId: string, path: string, content: string, text: string) => readings.keepComment({ ...read(sessionId, path, content), comment: text, commentEdits: null });
  const files = written(SERVICE_V1);
  for (const [path, isEdited] of [[PATHS.command, false], [PATHS.test, true], [PATHS.button, false]] as const) await readings.validate({ ...read(GUIDED_BACK, path, files[path] ?? ""), isEdited });
  await comment(GUIDED_BACK, PATHS.service, SERVICE_V1, "Vérifie aussi le délai de 30 jours après la livraison.");
  await readings.markSent(GUIDED_BACK, [PATHS.service], new Date(now - 600 * 1000));
  await readings.validate({ ...read(GUIDED_RESUMING, PATHS.command, files[PATHS.command] ?? ""), isEdited: false });
  await comment(GUIDED_RESUMING, PATHS.service, SERVICE_V1, "Vérifie aussi le délai de 30 jours après la livraison.");
  await comment(GUIDED_RESUMING, PATHS.button, files[PATHS.button] ?? "", "Ouvre le PDF dans un nouvel onglet.");
  await readings.markSent(GUIDED_RESUMING, [PATHS.service, PATHS.button], new Date(now - 20 * 1000));
}
