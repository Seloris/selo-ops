import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { LaunchModel } from "../../settings/ui/launchModels.ts";

// `workbench` FR-53, `dev-agent` BR-12: a dev launch button's menu, its choices for one launch only. Pure: no React.

export type DevLaunch = components["schemas"]["DevLaunch"];
type SeloSettings = components["schemas"]["SeloSettings"];
export type DevLane = "agent" | "fastlane" | "blueprint";
// sessions-live FR-149: where an « Action suivante » launches (FR-66).
export type DevPlace = "here" | "new";

// What the menu presets from: « Modèle des sessions » (`settings` BR-11), SELO_SINGLE_COMMIT and « Forcer pilot en
// fastlane » (`settings` BR-15); undefined while the settings are unread.
export interface DevLaunchDefaults {
  model: LaunchModel;
  claudeCodeModel: string | null;
  isSingleCommit: boolean;
  isFastlaneForced: boolean;
}
export const devLaunchDefaultsOf = (settings: SeloSettings | undefined): DevLaunchDefaults | undefined =>
  settings && {
    model: settings.seloOps.sessionModel,
    claudeCodeModel: settings.claudeCodeModel,
    isSingleCommit: settings.values.SELO_SINGLE_COMMIT === "on",
    isFastlaneForced: settings.seloOps.forceFastlane,
  };

// `model` undefined while untouched.
export interface DevLaunchForm {
  lane: DevLane;
  mockup: boolean;
  model: LaunchModel | undefined;
  singleCommit: boolean;
  noBrowser: boolean;
  // `dev-agent` BR-12: « Sur le checkout », a ticket's launch only, never remembered.
  checkout: boolean;
  // « Me griller avant »: the business questions asked before any code.
  grill: boolean;
}
export const EMPTY_DEV_LAUNCH: DevLaunchForm = { lane: "agent", mockup: false, model: undefined, singleCommit: false, noBrowser: false, checkout: false, grill: false };

// sessions-live FR-149: a session resumed keeps its model: « Modèle » held, said why.
export const heldModelReason = (place: DevPlace | undefined): string | null => (place === "here" ? t("workbench.devLaunch.modelHeld") : null);

// What the launch sends: only what the person changed from the defaults, undefined when nothing; a single commit the
// setting already asks, a blueprint the forced fastlane forbids, a model equal to the default, a model in a resumed
// session (`place` "here"): none sent.
export function devLaunchOf(form: DevLaunchForm, defaults: DevLaunchDefaults, place?: DevPlace): DevLaunch | undefined {
  const launch: DevLaunch = {
    ...(form.lane === "fastlane" || (form.lane === "blueprint" && !defaults.isFastlaneForced) ? { lane: form.lane } : {}),
    ...(form.mockup ? { mockup: true as const } : {}),
    ...(form.model !== undefined && form.model !== defaults.model && place !== "here" ? { model: form.model } : {}),
    ...(form.singleCommit && !defaults.isSingleCommit ? { singleCommit: true as const } : {}),
    ...(form.noBrowser ? { noBrowser: true as const } : {}),
    ...(form.checkout ? { checkout: true as const } : {}),
    ...(form.grill ? { grill: true as const } : {}),
  };
  return Object.keys(launch).length === 0 ? undefined : launch;
}

// In place of the command's own `--questions`, last in it.
export const GRILL_FLAG = "--questions business";

// The pilot options a launch adds, in pilot's order, as the menu's summary shows them.
export const devLaunchFlags = (launch: DevLaunch | undefined): string[] =>
  launch === undefined
    ? []
    : [launch.mockup && "--mockup", launch.lane && `--${launch.lane}`, launch.singleCommit && "--single-commit", launch.noBrowser && "--no-browser", launch.grill && GRILL_FLAG].filter((f) => typeof f === "string");
