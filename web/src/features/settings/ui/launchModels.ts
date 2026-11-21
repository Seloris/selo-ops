import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// `settings` BR-11: a launch's model, null for « Selon Claude Code »; BR-12: an agent's, « default » following the first.
export type LaunchModel = components["schemas"]["LaunchModel"];
export type AgentModel = components["schemas"]["AgentModel"];
type Alias = NonNullable<LaunchModel>;
type SeloSettings = components["schemas"]["SeloSettings"];

// What a launch needs to preset and name its model; undefined while the settings are not read.
export interface LaunchModels {
  sessionModel: LaunchModel;
  orchestratorModel: AgentModel;
  claudeCodeModel: string | null;
}
export const launchModelsOf = (settings: SeloSettings | undefined): LaunchModels | undefined =>
  settings && { sessionModel: settings.seloOps.sessionModel, orchestratorModel: settings.seloOps.orchestratorModel, claudeCodeModel: settings.claudeCodeModel };

export const MODEL_ALIASES: Alias[] = ["opus", "sonnet", "haiku", "fable"];
// A <select>'s value for null, which has none of its own.
const CLAUDE_CODE = "claude-code";

export const optionOf = (model: AgentModel): string => model ?? CLAUDE_CODE;
export const launchModelOf = (value: string): LaunchModel => MODEL_ALIASES.find((a) => a === value) ?? null;
export const agentModelOf = (value: string): AgentModel => (value === "default" ? "default" : launchModelOf(value));
export const effectiveModel = (model: AgentModel, general: LaunchModel): LaunchModel => (model === "default" ? general : model);

// « Opus »…, « Selon Claude Code », with Claude Code's own `model` when its user file holds one.
export function modelLabel(model: LaunchModel, claudeCodeModel: string | null): string {
  if (model !== null) return t(`settings.model.${model}` as MessageKey);
  return claudeCodeModel === null ? t("settings.model.claudeCode") : t("settings.model.claudeCodeOf", { model: claudeCodeModel });
}

// The choices of a model menu, in their order; `general` adds « Par défaut ({modèle}) » first, for an agent (BR-12).
export function modelOptions(claudeCodeModel: string | null, general?: LaunchModel): { value: string; label: string }[] {
  const models: LaunchModel[] = [...MODEL_ALIASES, null];
  const own = models.map((m) => ({ value: optionOf(m), label: modelLabel(m, claudeCodeModel) }));
  return general === undefined ? own : [{ value: "default", label: t("settings.model.default", { model: modelLabel(general, claudeCodeModel) }) }, ...own];
}

// sessions-live FR-61: the recap's preset, « Modèle des orchestrateurs » for an orchestrator; undefined while unread.
export const recapPreset = (models: LaunchModels | undefined, isOrchestrator: boolean): LaunchModel | undefined =>
  models && (isOrchestrator ? effectiveModel(models.orchestratorModel, models.sessionModel) : models.sessionModel);
// sessions-live FR-61, FR-99: the model a launch sends, the one picked (null « Selon Claude Code » too) else the preset.
export const pickedOrPreset = (picked: LaunchModel | undefined, preset: LaunchModel | undefined): LaunchModel | undefined =>
  preset === undefined ? undefined : picked !== undefined ? picked : preset;

// sessions-live FR-61, FR-99: a launch's choices, the preset one marked « par défaut », or « modèle de l'agent » for an
// agent's own (`workbench` FR-41).
export const presetModelOptions = (claudeCodeModel: string | null, preset: LaunchModel, mark: MessageKey = "settings.model.preset") =>
  modelOptions(claudeCodeModel).map((o) => (o.value === optionOf(preset) ? { ...o, label: t(mark, { model: o.label }) } : o));

// sessions-live FR-11: a session's model by its family, from a full id (`claude-opus-4-1-20250805`) or an alias; null
// for none or another family.
export function modelFamilyOf(model: string | null): string | null {
  if (model === null) return null;
  const words = model.toLowerCase().split(/[^a-z0-9]+/);
  const alias = MODEL_ALIASES.find((a) => words.includes(a));
  return alias === undefined ? null : t(`settings.model.${alias}` as MessageKey);
}
