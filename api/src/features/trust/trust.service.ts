import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { ConflictError, NotFoundError, type ProblemDetails } from "../../shared/errors.js";
import { declaredBy } from "./trust.declared.js";
import type { TrustFile } from "./trust.file.js";
import { diskPathOf, trustRootOf, type TrustRoot } from "./trust.root.js";
import type { RefusedFolders, TrustStep } from "./trust.schema.js";
import type { ClaudeTerminal } from "./trust.terminal.js";

// `project` BR-65: an agent reads the detail, so it says who can act.
export class FolderNotTrustedError extends ConflictError {
  constructor(
    readonly untrusted: { id: string; root: string },
    readonly ask: string,
    // Whether this refusal raised the notice of `app` FR-48.
    readonly isRaised: boolean,
  ) {
    super("folder_not_trusted", `Claude Code does not trust ${untrusted.root}: only the person can trust it, in Selo Ops`);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), untrusted: this.untrusted };
  }
}

interface Refusal extends TrustRoot {
  id: string;
  isWaiting: boolean;
  // The launches refused there, and those whose notice the person hid: Selo Ops' own retries never show it again.
  asks: Set<string>;
  hiddenAsks: Set<string>;
}

const REFUSALS_MAX = 50;

const homeOfMachine = () => {
  try {
    return diskPathOf(homedir());
  } catch {
    return homedir();
  }
};

export function createTrustService({ file, terminal, home = homeOfMachine() }: { file: TrustFile; terminal: ClaudeTerminal; home?: string }) {
  // The last ones, in memory: only a folder a launch was refused in can be trusted or opened, never a path a caller names.
  const refusals = new Map<string, Refusal>();

  const refusalOf = ({ root, covering }: TrustRoot, ask: string): FolderNotTrustedError => {
    const known = [...refusals.values()].find((r) => r.root === root);
    const refusal: Refusal = known ?? { id: randomUUID(), root, covering, isWaiting: false, asks: new Set(), hiddenAsks: new Set() };
    refusal.covering = covering;
    if (known === undefined) {
      refusals.set(refusal.id, refusal);
      const [oldest] = refusals.keys();
      if (refusals.size > REFUSALS_MAX && oldest !== undefined) refusals.delete(oldest);
    }
    const isRaised = !refusal.isWaiting && !refusal.hiddenAsks.has(ask);
    refusal.asks.add(ask);
    if (isRaised) refusal.isWaiting = true;
    return new FolderNotTrustedError({ id: refusal.id, root }, ask, isRaised);
  };

  const isThere = (root: string) => {
    try {
      return diskPathOf(root) === root;
    } catch {
      return false;
    }
  };
  const find = (id: string): Refusal => {
    const refusal = refusals.get(id);
    if (refusal === undefined || !isThere(refusal.root)) throw new NotFoundError("Refused folder", id);
    return refusal;
  };
  // A trust taken back later says so again, whatever was hidden before.
  const settle = (refusal: Refusal) => {
    refusal.isWaiting = false;
    refusal.asks.clear();
    refusal.hiddenAsks.clear();
  };

  return {
    // `project` BR-65: before anything is started or archived; a configuration that cannot say lets the launch go, Claude
    // Code itself then refusing it (`refusedByClaude`). `ask` names the launch, the same when it is tried again.
    assertTrusted(folder: string, ask: string): void {
      const place = trustRootOf(folder);
      if (place !== null && file.isTrusted(place.covering) === false) throw refusalOf(place, ask);
    },

    // Claude Code's own « Workspace not trusted », said the same way; null when the folder's root cannot be told.
    refusedByClaude(folder: string, ask: string): FolderNotTrustedError | null {
      const place = trustRootOf(folder);
      return place === null ? null : refusalOf(place, ask);
    },

    // `app` FR-47, FR-48: the page that asked shows the step itself: the notice this refusal raised goes, an earlier one stays.
    stepOpened({ untrusted, ask, isRaised }: FolderNotTrustedError): void {
      const refusal = refusals.get(untrusted.id);
      if (refusal === undefined || !isRaised) return;
      refusal.isWaiting = false;
      refusal.asks.delete(ask);
    },

    waiting(): RefusedFolders {
      const waiting = [...refusals.values()].filter((r) => r.isWaiting);
      for (const refusal of waiting) if (!isThere(refusal.root) || file.isTrusted(refusal.covering) === true) settle(refusal);
      return { folders: waiting.filter((r) => r.isWaiting).map(({ id, root }) => ({ id, root })) };
    },

    step(id: string): TrustStep {
      const { root } = find(id);
      return { id, root, declared: declaredBy(root), command: terminal.commandOf(root) };
    },

    // `project` BR-66: reached by the page's click alone (`requireOrigin`), never by a launch nor a tool.
    async trust(id: string): Promise<void> {
      const refusal = find(id);
      const [root, own] = process.platform === "win32" ? [refusal.root.toLowerCase(), home.toLowerCase()] : [refusal.root, home];
      if (`${own}/`.startsWith(root.endsWith("/") ? root : `${root}/`)) throw new ConflictError("trust_home_folder", `${refusal.root} is the home folder, or holds it`);
      await file.trust(refusal.root);
      settle(refusal);
    },

    async openTerminal(id: string): Promise<{ isOpened: boolean }> {
      const { root } = find(id);
      try {
        await terminal.open(root);
        return { isOpened: true };
      } catch (error) {
        console.warn("no terminal window opened:", error instanceof Error ? error.message : error);
        return { isOpened: false };
      }
    },

    hide(id: string): void {
      const refusal = refusals.get(id);
      if (refusal === undefined) throw new NotFoundError("Refused folder", id);
      refusal.isWaiting = false;
      refusal.hiddenAsks = new Set(refusal.asks);
    },
  };
}

export type TrustService = ReturnType<typeof createTrustService>;
