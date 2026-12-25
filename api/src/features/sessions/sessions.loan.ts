import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { ConflictError, type ProblemDetails } from "../../shared/errors.js";
import { gitDirOf, type InstanceLoan, type InstanceReader, type InstanceTool } from "../projects/projects.instance.js";
import { mainRootOf } from "../projects/projects.service.js";
import type { SlotReader } from "../projects/projects.slots.js";
import type { PlacedProgram, ServerService } from "../servers/servers.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { messageOf, storeOf } from "./sessions.orchestrators.js";
import type { InstanceHandOver, InstanceHandedOver } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `server` BR-14: « Tu peux prendre la main »: the instance lent to a waiting session on the person's click, then the servers
// stopped for it started again. Its turn's message goes with the turns' tick (`sessions.instance.ts`).

// sessions-live FR-257: refused until the person confirmed each program, with its pid.
class ConfirmProgramsError extends ConflictError {
  constructor(readonly programs: PlacedProgram[]) {
    super("instance_confirmation", "Programs started outside selo are stopped: confirm them");
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), programs: this.programs.map(({ name, port, pid, program, root }) => ({ name, port, pid, program, folder: root })) };
  }
}

// The plugin restarts itself what a session lent; past this, its restart never came (its RESTART_MS).
const PLUGIN_RESTART_MS = 2 * 60_000;
// Per repository, the servers that did not start again and the branch they ran (`workbench` FR-85).
const failuresSchema = z.record(z.string(), z.object({ branch: z.string().nullable(), reason: z.string(), at: z.string() }));

export function createInstanceLoans({
  reader,
  tool,
  slots,
  sessions,
  servers,
  appSettings,
  assertSendable,
  isGiver,
  clock,
}: {
  reader: InstanceReader;
  tool: InstanceTool;
  slots: Pick<SlotReader, "runs">;
  sessions: Pick<SessionService, "one">;
  servers: Pick<ServerService, "programsOn" | "startLent">;
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  // `session` BR-68, `settings` BR-05: refused with its reason while no session can be resumed.
  assertSendable: () => Promise<void>;
  // The API of Selo Ops' base checkout alone.
  isGiver: () => boolean;
  clock: Clock;
}) {
  const failures = storeOf(appSettings, "instanceRestartFailures", failuresSchema, {});
  const returning = new Set<string>();

  const startAgain = async (gitDir: string, loan: InstanceLoan) => {
    const { branch = null, root } = loan.from;
    let reason: string | null = null;
    try {
      await servers.startLent(gitDir, root ?? mainRootOf(gitDir), loan.servers ?? []);
    } catch (error) {
      reason = messageOf(error);
    }
    const now = reader.read(gitDir)?.loan;
    // Lent again meanwhile, which stopped the start: that loan gives them back.
    if (now != null && now.returningSince !== loan.returningSince) return;
    if (reason !== null) console.warn(`the servers lent by ${branch ?? gitDir} did not start again:`, reason);
    await failures((all) => {
      const rest = Object.fromEntries(Object.entries(all).filter(([dir]) => dir !== gitDir));
      return reason === null ? rest : { ...rest, [gitDir]: { branch, reason, at: clock.now().toISOString() } };
    });
    // Their run ended the loan, unless it never got there.
    await tool.run(gitDir, "returned");
  };

  return {
    async handOver(id: string, confirmed: InstanceHandOver["programs"]): Promise<InstanceHandedOver> {
      if (!isGiver()) throw new ConflictError("instance_not_given_here", "Only the Selo Ops of its base checkout gives the instance");
      const s = await sessions.one(id);
      const gitDir = s.projectId;
      const rec = reader.read(gitDir);
      // A second click.
      if (rec?.turn?.sessionId === id) return { action: "given" };
      if (s.instanceWait === null) throw new ConflictError("not_waiting", "The session does not wait for the instance");
      // Behind a browser test it only goes first: nothing is stopped, no message goes now.
      if (rec?.turn == null) {
        await assertSendable();
        if (s.replyBlock !== null) throw new ConflictError("session_not_resumable", s.replyBlock);
      }
      let answer = await tool.run(gitDir, "lend", id);
      if (answer.action === "foreign") {
        const { from } = rec?.loan ?? { from: rec?.holder };
        const programs = await servers.programsOn(gitDir, answer.ports ?? [], from?.kind === "foreign" ? null : (from?.root ?? null));
        if (confirmed === undefined) throw new ConfirmProgramsError(programs);
        if (!programs.every((p) => confirmed.some((c) => c.port === p.port && c.pid === p.pid))) throw new ConflictError("pid_changed", "The programs are no longer those confirmed");
        answer = await tool.run(gitDir, "lend", id, "--foreign", JSON.stringify(programs.map(({ name, root, port, pid }) => ({ name, root, port, pid }))));
      }
      if (answer.action === "given" || answer.action === "next") return { action: answer.action };
      if (answer.action === "missing") throw new ConflictError("not_waiting", "The session does not wait for the instance");
      throw new ConflictError("instance_not_lent", answer.reason ?? answer.action);
    },

    // The loan of a turn that ended, its servers started again before any other place; not awaited, a start taking up to a minute.
    async giveBack(gitDir: string, loan: InstanceLoan): Promise<void> {
      if (loan.returningSince == null || returning.has(gitDir)) return;
      if (loan.by === "session") {
        if (clock.now().getTime() - Date.parse(loan.returningSince) >= PLUGIN_RESTART_MS) await tool.run(gitDir, "returned");
        return;
      }
      returning.add(gitDir);
      void startAgain(gitDir, loan)
        .catch((error: unknown) => console.error(`the instance of ${gitDir} not given back:`, messageOf(error)))
        .finally(() => returning.delete(gitDir));
    },

    // `workbench` FR-85: why the app of the branch under test did not start again, since its last step and until it runs.
    async restartFailure(root: string, branch: string, since: Date): Promise<string | null> {
      const gitDir = gitDirOf(root);
      const found = Object.entries(await failures((all) => all)).find(([dir]) => dir.toLowerCase() === gitDir.toLowerCase())?.[1];
      if (found === undefined || found.branch !== branch || Date.parse(found.at) < since.getTime()) return null;
      return slots.runs(gitDir).some((r) => r.isLive && r.slot === 0) ? null : found.reason;
    },
  };
}
export type InstanceLoans = ReturnType<typeof createInstanceLoans>;
