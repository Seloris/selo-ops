import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { LaunchModel } from "../../settings/ui/launchModels.ts";
import { effortLabel, type Catalog } from "../../settings/ui/settingsForm.ts";

// `workbench` FR-53, `dev-agent` BR-12: a dev launch button's menu, its choices for one launch only. Pure: no React.

export type DevLaunch = components["schemas"]["DevLaunch"];
type LaunchEffort = components["schemas"]["LaunchEffort"];
type SeloSettings = components["schemas"]["SeloSettings"];
export type DevLane = "agent" | "fastlane" | "blueprint";
// sessions-live FR-149: where an « Action suivante » launches (FR-66, FR-183).
export type DevPlace = "here" | "new" | "devAgent" | "orchestrator";

// What the menu presets from: « Modèle des sessions » (`settings` BR-11), the efforts
// offered (`settings` BR-02) and SELO_SINGLE_COMMIT; undefined while the
// settings are unread.
export interface DevLaunchDefaults {
  model: LaunchModel;
  claudeCodeModel: string | null;
  efforts: Catalog["efforts"];
  isSingleCommit: boolean;
}
export const devLaunchDefaultsOf = (settings: SeloSettings | undefined): DevLaunchDefaults | undefined =>
  settings && {
    model: settings.seloOps.sessionModel,
    claudeCodeModel: settings.claudeCodeModel,
    efforts: settings.catalog.efforts,
    isSingleCommit: settings.values.SELO_SINGLE_COMMIT === "on",
  };

// `model` undefined while untouched, `effort` for « Selon Claude Code », its default.
export interface DevLaunchForm {
  lane: DevLane;
  mockup: boolean;
  model: LaunchModel | undefined;
  effort: LaunchEffort | undefined;
  singleCommit: boolean;
  noBrowser: boolean;
  // `dev-agent` BR-12: « Sur le checkout », a ticket's launch only, never remembered.
  checkout: boolean;
  // « Me griller avant »: the business questions asked before any code.
  grill: boolean;
}
export const EMPTY_DEV_LAUNCH: DevLaunchForm = { lane: "agent", mockup: false, model: undefined, effort: undefined, singleCommit: false, noBrowser: false, checkout: false, grill: false };

// sessions-live FR-149: a session resumed keeps its model and its effort: « Modèle » and « Effort » held, said why.
export const heldModelReason = (place: DevPlace | undefined): string | null => (place === "here" ? t("workbench.devLaunch.modelHeld") : null);
export const heldEffortReason = (place: DevPlace | undefined): string | null => (place === "here" ? t("workbench.devLaunch.effortHeld") : null);

// The effort chosen, as the menu's grey line names it; null when none is.
export const effortSummaryOf = (launch: DevLaunch | undefined, defaults: DevLaunchDefaults): string | null =>
  launch?.effort === undefined ? null : t("workbench.devLaunch.effortSummary", { effort: effortLabel(launch.effort, defaults).toLowerCase() });

// What the launch sends: only what the person changed from the defaults, undefined when nothing; a single commit the
// setting already asks, a model equal to the default, a model or an effort in a resumed session (`place` "here"): none sent.
export function devLaunchOf(form: DevLaunchForm, defaults: DevLaunchDefaults, place?: DevPlace): DevLaunch | undefined {
  const launch: DevLaunch = {
    ...(form.lane === "agent" ? {} : { lane: form.lane }),
    ...(form.mockup ? { mockup: true as const } : {}),
    ...(form.model !== undefined && form.model !== defaults.model && place !== "here" ? { model: form.model } : {}),
    ...(form.effort !== undefined && place !== "here" ? { effort: form.effort } : {}),
    ...(form.singleCommit && !defaults.isSingleCommit ? { singleCommit: true as const } : {}),
    ...(form.noBrowser ? { noBrowser: true as const } : {}),
    ...(form.checkout ? { checkout: true as const } : {}),
    ...(form.grill ? { grill: true as const } : {}),
  };
  return Object.keys(launch).length === 0 ? undefined : launch;
}

// `workbench` FR-67: a ticket's launch, by its dev agent or by an orchestrator.
export type LaunchMode = "dev" | "orchestrator";

// FR-67: « Agent dev » at each opening, « Orchestrateur » while the project has no dev agent and it can start.
export const initialModeOf = (devBlock: string | null, orchestratorBlock: string | null): LaunchMode => (devBlock !== null && orchestratorBlock === null ? "orchestrator" : "dev");

// FR-53, FR-67: the chevron shut when neither the dev agent nor an orchestrator can take the ticket.
export const isModeShut = (devBlock: string | null, orchestratorBlock: string | null): boolean => devBlock !== null && orchestratorBlock !== null;

// `ticket` BR-24: an orchestrator takes the model and the effort alone, each sent only when changed from the default.
export function orchestratorLaunchOf(form: DevLaunchForm, defaults: DevLaunchDefaults): DevLaunch | undefined {
  return devLaunchOf({ ...EMPTY_DEV_LAUNCH, model: form.model, effort: form.effort }, defaults);
}

// In place of the command's own `--questions`, last in it.
export const GRILL_FLAG = "--questions business";

// The pilot options a launch adds, in pilot's order, as the menu's summary shows them.
export const devLaunchFlags = (launch: DevLaunch | undefined): string[] =>
  launch === undefined
    ? []
    : [launch.mockup && "--mockup", launch.lane && `--${launch.lane}`, launch.singleCommit && "--single-commit", launch.noBrowser && "--no-browser", launch.grill && GRILL_FLAG].filter((f) => typeof f === "string");
