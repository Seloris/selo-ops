import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { DevLaunch } from "./devLaunch.ts";

// `workbench` FR-84, sessions-live FR-248, FR-249, `ticket` BR-31: « Passer par la file de test », its choice and what the
// switch says of it. Pure: no React.

export type TestChoice = components["schemas"]["TestChoice"];
type EntryTest = Pick<NonNullable<components["schemas"]["LandingTest"]>, "isTested" | "isAwaiting" | "rank">;

// What a ticket's launch sends: the choice once changed from the one it had (`preset`, undefined without a queue); none
// « Sur le checkout », which has no branch to test.
export const testSentOf = (picked: boolean | undefined, preset: boolean | undefined, launch: DevLaunch | undefined): boolean | undefined =>
  preset === undefined || launch?.checkout === true || picked === preset ? undefined : picked;

export const launchTestHint = (isTested: boolean): string => `${t("workbench.testChoice.setting")} ${t(isTested ? "workbench.testChoice.launchOn" : "workbench.testChoice.launchOff")}`;

// Why the choice is fixed, null while it is not.
const lockHint = ({ lock }: TestChoice, base: string | undefined): string | null =>
  lock === null ? null : lock === "under_test" ? t("workbench.testChoice.underTest") : t("workbench.testChoice.merging", { base: base ?? t("workbench.testChoice.aBase") });

// Under the switch of a ticket's detail: `entry`, its finished branch's place, null before; its choice wins over that
// place, which is read again a few seconds after a change.
export function ticketTestHint(choice: TestChoice, { entry, isOrchestrated, base }: { entry: EntryTest | null; isOrchestrated: boolean; base: string | undefined }): string {
  const locked = lockHint(choice, base);
  if (locked !== null) return locked;
  if (entry !== null && !isOrchestrated) {
    if (!choice.isTested) return t("workbench.testChoice.waitsForMerge");
    if (entry.rank !== null) return `${entry.rank === 1 ? t("workbench.testChoice.first") : t("workbench.testChoice.nth", { n: entry.rank })} ${t("workbench.testChoice.untick")}`;
    if (entry.isAwaiting || !entry.isTested) return `${t("workbench.testChoice.waitsForTest")} ${t("workbench.testChoice.untick")}`;
  }
  const goes = isOrchestrated ? (choice.isTested ? "childrenOn" : "childrenOff") : choice.isTested ? "ticketOn" : "ticketOff";
  return `${t("workbench.testChoice.setting")} ${t(`workbench.testChoice.${goes}`)}`;
}

// On hover of the session head's switch.
export const sessionTestHint = (choice: TestChoice, base: string | undefined): string =>
  lockHint(choice, base) ?? t(choice.isTested ? "workbench.testChoice.sessionOn" : "workbench.testChoice.sessionOff");
