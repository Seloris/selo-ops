import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { MODELS, type AgentModel, type LaunchModel } from "./settings.models.js";
import { appSettings } from "./settings.table.js";

const CLI_LAUNCH = "cliLaunch";
const BUG_MONITOR = "bugMonitor";
const SESSION_MODEL = "sessionModel";
const ORCHESTRATOR_MODEL = "orchestratorModel";
// A row's value is never JSON null: « Selon Claude Code » is stored under its own name.
const CLAUDE_CODE = "claude-code";
const toStored = (model: AgentModel) => model ?? CLAUDE_CODE;
const fromStored = <T extends string>(known: readonly T[], value: unknown): T | null | undefined =>
  value === CLAUDE_CODE ? null : (known.find((k) => k === value) ?? undefined);

// Each shortcut's row is named after its setting.
export type ShortcutKey = "switchShortcut" | "dashboardShortcut";

// The program and the model of « Dictée » (`settings` BR-07): each row named after its setting.
export interface WhisperPaths {
  whisperProgram: string | null;
  whisperModel: string | null;
}

// `settings` BR-05: Selo Ops' own settings, in its database.
export interface AppSettingsRepository {
  // Off while never set.
  isCliLaunch(): Promise<boolean>;
  setCliLaunch(isOn: boolean): Promise<void>;
  // « Moniteur de bugs » (`bug-monitor` BR-02): off while never set.
  isBugMonitor(): Promise<boolean>;
  setBugMonitor(isOn: boolean): Promise<void>;
  // Null while not saved; null removes it.
  whisperPaths(): Promise<WhisperPaths>;
  setWhisperPath(which: keyof WhisperPaths, path: string | null): Promise<void>;
  // « Modèle des sessions » (`settings` BR-11): « opus » while never set, null for « Selon Claude Code ».
  sessionModel(): Promise<LaunchModel>;
  setSessionModel(model: LaunchModel): Promise<void>;
  // « Modèle des orchestrateurs » (`settings` BR-12): « default » while never set.
  orchestratorModel(): Promise<AgentModel>;
  setOrchestratorModel(model: AgentModel): Promise<void>;
  // A shortcut's combination, the swap's (`settings` BR-13) or the Dashboard Projet's (BR-16): null while never set; null removes it.
  shortcut(which: ShortcutKey): Promise<string | null>;
  setShortcut(which: ShortcutKey, combo: string | null): Promise<void>;
  // Another value of Selo Ops' own (web push's keys and notify choice), undefined while never set.
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  // Written only while never set: two first uses at once keep the same value.
  writeOnce(key: string, value: unknown): Promise<void>;
}

export function createAppSettingsRepository(db: Database): AppSettingsRepository {
  const read = async (key: string) => {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key));
    return row?.value;
  };
  const write = async (key: string, value: unknown) => {
    await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
  };
  return {
    isCliLaunch: async () => (await read(CLI_LAUNCH)) === true,
    setCliLaunch: (isOn) => write(CLI_LAUNCH, isOn),
    isBugMonitor: async () => (await read(BUG_MONITOR)) === true,
    setBugMonitor: (isOn) => write(BUG_MONITOR, isOn),
    whisperPaths: async () => {
      const pathOf = (value: unknown) => (typeof value === "string" ? value : null);
      return { whisperProgram: pathOf(await read("whisperProgram")), whisperModel: pathOf(await read("whisperModel")) };
    },
    setWhisperPath: async (which, path) => {
      if (path !== null) await write(which, path);
      else await db.delete(appSettings).where(eq(appSettings.key, which));
    },
    sessionModel: async () => {
      const model = fromStored(MODELS, await read(SESSION_MODEL));
      return model === undefined ? "opus" : model;
    },
    setSessionModel: (model) => write(SESSION_MODEL, toStored(model)),
    orchestratorModel: async () => {
      const model = fromStored([...MODELS, "default"] as const, await read(ORCHESTRATOR_MODEL));
      return model === undefined ? "default" : model;
    },
    setOrchestratorModel: (model) => write(ORCHESTRATOR_MODEL, toStored(model)),
    shortcut: async (which) => {
      const combo = await read(which);
      return typeof combo === "string" ? combo : null;
    },
    setShortcut: async (which, combo) => {
      if (combo !== null) await write(which, combo);
      else await db.delete(appSettings).where(eq(appSettings.key, which));
    },
    read,
    write,
    remove: async (key) => {
      await db.delete(appSettings).where(eq(appSettings.key, key));
    },
    writeOnce: async (key, value) => {
      await db.insert(appSettings).values({ key, value }).onConflictDoNothing({ target: appSettings.key });
    },
  };
}
