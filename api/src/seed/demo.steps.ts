import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExportStepByStep, ExportStepFile } from "../features/sessions/sessions.export.js";

// `session` BR-96 to BR-98, sessions-live FR-224 to FR-228: atelier-web's step-by-step sessions, one per step the browser
// test reads: the plan to validate, a new file and a changed one to validate (the changed one read before a feedback, for
// « Depuis ta lecture »), a plan change, a file rewritten after a feedback, and the verification once every file is validated.

export const STEP_PLAN = "c1e3a5b7-9d2f-4a61-8c3e-5b7d9f1a3c01";
export const STEP_NEW_FILE = "c2f4b6d8-0e3a-4b72-9d4f-6c8e0a2b4d02";
export const STEP_CHANGED_FILE = "c3a5c7e9-1f4b-4c83-ae5a-7d9f1b3c5e03";
export const STEP_CHANGE = "c4b6d8fa-2a5c-4d94-bf6b-8e0a2c4d6f04";
export const STEP_RESUMING = "c5c7e9ab-3b6d-4ea5-8a7c-9f1b3d5e7a05";
export const STEP_DONE = "c6d8faac-4c7e-4fb6-9b8d-0a2c4e6f8b06";

// What the plan file holds; the mark's path and time come from the demo.
export type DemoStepMark = Pick<ExportStepByStep, "step"> & { plan: ExportStepByStep["plan"] };

const file = (n: number, path: string, over: Partial<ExportStepFile> = {}): ExportStepFile => ({
  n, path, component: path.split("/")[0] ?? null, test: false, kind: "new", line: "", state: "upcoming", feedbacks: 0, edited: false, added: false, ...over,
});

// The return label's plan, as the mockup draws it: the test first, then the API, then the web.
const RETURN_LABEL = [
  file(1, "api/test/returns/returnLabels.routes.test.ts", { test: true, line: "Les cas de l’étiquette : commande livrée, non livrée refusée, une deuxième demande rend la même étiquette." }),
  file(2, "api/drizzle/0007_return_labels.sql", { line: "La table des étiquettes, liée à la commande." }),
  file(3, "api/src/returns/returnLabel.model.ts", { line: "Le modèle et son schéma de validation." }),
  file(4, "api/src/returns/createReturnLabel.command.ts", { line: "Crée l’étiquette d’une commande livrée, ou rend celle qui existe." }),
  file(5, "api/src/orders/orders.service.ts", { kind: "changed", line: "Ajoute « peut être retournée » au statut d’une commande." }),
  file(6, "api/src/returns/returns.routes.ts", { line: "POST /orders/:id/return-label, qui renvoie le PDF." }),
  file(7, "web/src/features/orders/PrintReturnLabelButton.tsx", { line: "Le bouton « Imprimer l’étiquette de retour »." }),
  file(8, "web/src/features/orders/OrderDetail.tsx", { kind: "changed", line: "Place le bouton sous l’adresse de livraison." }),
];
const REUSED = [
  { path: "api/src/shared/pdf/renderPdf.ts", line: "Le rendu PDF." },
  { path: "api/src/orders/order.model.ts", line: "La commande." },
  { path: "web/src/shared/ui/Button.tsx", line: "Le bouton." },
];
// The plan at file `current`, the files before it validated, some with feedbacks or the person's edits.
const at = (current: number, over: Partial<ExportStepFile> = {}): ExportStepFile[] =>
  RETURN_LABEL.map((f) => ({
    ...f,
    state: f.n < current ? "validated" : f.n === current ? "current" : "upcoming",
    feedbacks: f.n === 1 ? 1 : 0,
    edited: f.n === 2,
    ...(f.n === current ? over : {}),
  }));
const plan = (files: ExportStepFile[], current: number | null, rest: Partial<ExportStepByStep["plan"]> = {}): ExportStepByStep["plan"] => ({
  lane: "fastlane", stage: null, files, reused: REUSED, current, version: 1, change: null, ...rest,
});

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
// The version the person read first, then the one the session wrote after their feedback.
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

export interface DemoStepSession {
  id: string;
  worktree?: string;
  phase: "turn-ended" | "working";
  age: number;
  request: string;
  mark: DemoStepMark;
}

export const STEP_SESSIONS: DemoStepSession[] = [
  { id: STEP_PLAN, phase: "turn-ended", age: 150, request: "Étiquette de retour imprimable depuis la commande, pas à pas", mark: { step: "plan", plan: plan(RETURN_LABEL, null) } },
  { id: STEP_NEW_FILE, worktree: "step-return-label", phase: "turn-ended", age: 210, request: "Imprimer l’étiquette de retour, pas à pas", mark: { step: "file", plan: plan(at(4), 4) } },
  {
    id: STEP_CHANGED_FILE, worktree: "step-return-window", phase: "turn-ended", age: 260, request: "Délai de retour de 30 jours sur la commande, pas à pas",
    mark: { step: "file", plan: plan(at(5, { feedbacks: 1 }), 5, { version: 2 }) },
  },
  {
    id: STEP_CHANGE, phase: "turn-ended", age: 330, request: "Bouton d’étiquette de retour sur la commande, pas à pas",
    mark: {
      step: "change",
      plan: plan(at(7), 7, {
        change: {
          before: 7, reason: "Le bouton a besoin du type de réponse côté front : j’ajoute un fichier au plan.", added: ["web/src/features/orders/returnLabel.api.ts"], removed: [], renamed: [],
          files: [...at(7).slice(0, 6), file(7, "web/src/features/orders/returnLabel.api.ts", { line: "L’appel POST et le téléchargement du PDF.", added: true }), ...at(7).slice(6).map((f) => ({ ...f, n: f.n + 1 }))],
        },
      }),
    },
  },
  { id: STEP_RESUMING, phase: "working", age: 40, request: "Route de l’étiquette de retour, pas à pas", mark: { step: "file", plan: plan(at(6, { feedbacks: 1 }), 6, { version: 2 }) } },
  {
    id: STEP_DONE, phase: "working", age: 70, request: "Étiquette de retour, tous les fichiers validés",
    mark: { step: "done", plan: plan(RETURN_LABEL.map((f) => ({ ...f, state: "validated", feedbacks: f.n === 1 || f.n === 6 ? 1 : 0, edited: f.n === 2 || f.n === 5 || f.n === 8 })), null) },
  },
];

// FR-226: the version of the changed file the person read before their feedback, as the API records it when shown.
export const STEP_SEEN = { sessionId: STEP_CHANGED_FILE, path: "api/src/orders/orders.service.ts", content: SERVICE_V1 };

// Two real worktrees of atelier-web, so that the file waited on reads from disk, the changed one with its committed version
// at `HEAD`. Without git, plain folders: the new file still reads, the changed one has no committed version.
export function writeStepWorktrees(repository: string, worktreeRootOf: (name: string) => string) {
  const write = (root: string, files: Record<string, string>) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  };
  const worktree = (name: string, committed: Record<string, string>, current: Record<string, string>) => {
    const root = worktreeRootOf(name);
    try {
      const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      git(repository, "worktree", "add", "-q", "-b", `claude/${name}`, root);
      writeFileSync(join(repository, ".git", "worktrees", name, "gitdir"), `${root}/.git\n`);
      if (Object.keys(committed).length > 0) {
        write(root, committed);
        git(root, "add", "--", ...Object.keys(committed));
        git(root, "commit", "-q", "-m", "feat(orders): order view");
      }
    } catch {
      mkdirSync(root, { recursive: true });
    }
    write(root, current);
  };
  worktree("step-return-label", {}, { "api/src/returns/createReturnLabel.command.ts": COMMAND });
  worktree("step-return-window", { "api/src/orders/orders.service.ts": SERVICE_BEFORE }, { "api/src/orders/orders.service.ts": SERVICE_V2 });
}
