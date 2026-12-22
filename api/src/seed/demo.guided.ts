import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExportGuidedFile, ExportGuidedReview } from "../features/sessions/sessions.export.js";
import type { SessionFileReadingRepository, SessionLaunchedReviewRepository } from "../features/sessions/sessions.repository.js";
import { listPromptOf } from "../features/sessions/sessions.reviewfiles.js";

// `session` BR-96 to BR-99, sessions-live FR-224 to FR-228: atelier-web's guided reviews the browser test reads, each in a
// real worktree: one nothing is read of, one back after a comment (a file changed since, the others validated), and one at
// work on two comments.

export const GUIDED_FRESH = "c1e3a5b7-9d2f-4a61-8c3e-5b7d9f1a3c01";
export const GUIDED_BACK = "c2f4b6d8-0e3a-4b72-9d4f-6c8e0a2b4d02";
export const GUIDED_RESUMING = "c3a5c7e9-1f4b-4c83-ae5a-7d9f1b3c5e03";

// `session` BR-109, BR-110, sessions-live FR-245, FR-246: the finished sessions of atelier-web a guided review is launched
// on: one not merged, in its worktree, one committed on main, one whose preparation failed, « Réessayer » reading it.
export const LAUNCH_OPEN = "f3b5d7e9-2c4e-4f60-9b8c-0d1e2f3a4b52";
export const LAUNCH_MERGED = "b5d7f9a1-4e6a-4b82-9d0e-2f3a4b5c6d74";
export const LAUNCH_FAILED = "a9c7e215-3f8b-4d06-b2e4-61d0f5a8c793";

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

// The two works committed on atelier-web's main, each after its file as it was before: the real sha of each demo sha; none
// without git.
const MERGED_WORKS = [
  {
    sha: "2d7a4e1", subject: "feat(catalog): sort by newest", path: "web/src/features/catalog/ui/SortMenu.tsx",
    before: `const SORTS = ["price", "name"] as const;
export type Sort = (typeof SORTS)[number];

export function SortMenu({ value, onChange }: { value: Sort; onChange(sort: Sort): void }) {
  return <Select label="Trier" value={value} options={SORTS} onChange={onChange} />;
}
`,
    after: `const SORTS = ["newest", "price", "name"] as const;
export type Sort = (typeof SORTS)[number];

// The newest products come first until the person picks another sort.
export function SortMenu({ value = "newest", onChange }: { value?: Sort; onChange(sort: Sort): void }) {
  return <Select label="Trier" value={value} options={SORTS} onChange={onChange} />;
}
`,
  },
  {
    sha: "c7d21f0", subject: "fix(catalog): keep size filter on back navigation", path: "web/src/features/catalog/ui/SizeFilter.tsx",
    before: `export function SizeFilter({ sizes }: { sizes: string[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  return <CheckList options={sizes} value={picked} onChange={setPicked} />;
}
`,
    after: `export function SizeFilter({ sizes }: { sizes: string[] }) {
  const [params, setParams] = useSearchParams();
  const picked = params.getAll("size");
  return <CheckList options={sizes} value={picked} onChange={(next) => setParams({ size: next })} />;
}
`,
  },
];
export function writeMergedWorks(repository: string): Map<string, string> {
  const shas = new Map<string, string>();
  try {
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: repository, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const commit = (subject: string, files: { path: string; content: string }[]) => {
      for (const { path, content } of files) {
        mkdirSync(dirname(join(repository, path)), { recursive: true });
        writeFileSync(join(repository, path), content);
      }
      git("add", "--", ...files.map((f) => f.path));
      git("commit", "-q", "-m", subject);
      return git("rev-parse", "--short", "HEAD");
    };
    commit("feat(catalog): product list", MERGED_WORKS.map(({ path, before }) => ({ path, content: before })));
    for (const { sha, subject, path, after } of MERGED_WORKS) shas.set(sha, commit(subject, [{ path, content: after }]));
  } catch {
    // Without git the recorded shas stay, and no review can be prepared.
  }
  return shas;
}

export async function seedLaunchedReview(reviews: SessionLaunchedReviewRepository, now: number) {
  await reviews.start({ sessionId: LAUNCH_FAILED, runId: `${LAUNCH_FAILED}:1`, fileCount: 1, archivedAt: null, launchedAt: new Date(now - 240 * 1000) });
  await reviews.update(LAUNCH_FAILED, { state: "failed", failure: "timeout" });
}

// `session` BR-110: the answer of the demo's fake run to a launched review's request, one sentence per file it names; null
// for another request.
const LIST_MARK = listPromptOf({ files: [], components: [], subjects: [], recap: null }).slice(0, 60);
const LINES: Record<string, string> = {
  "api/drizzle/0007_return_labels.sql": "Crée la table des étiquettes de retour, une ligne par impression.",
  "api/src/features/returns/returns.service.ts": "Enregistre l’étiquette d’une commande et donne l’adresse de son PDF.",
  "web/src/features/orders/ui/ReturnLabel.tsx": "Le bouton « Imprimer l’étiquette de retour ».",
  "web/src/features/catalog/ui/SortMenu.tsx": "Ajoute le tri par nouveauté, choisi par défaut.",
  "web/src/features/catalog/ui/SizeFilter.tsx": "Garde les tailles cochées dans l’adresse, donc après un retour arrière.",
};
export function demoListAnswerOf(prompt: string) {
  if (!prompt.startsWith(LIST_MARK)) return null;
  return { files: [...prompt.matchAll(/^### (.+) \((?:new|changed|deleted)[^)]*\)$/gm)].map(([, path = ""]) => ({ path, line: LINES[path] ?? "Ce que ce travail change ici.", layer: null, isGenerated: false })) };
}
