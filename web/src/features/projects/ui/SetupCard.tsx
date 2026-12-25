import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { folderNameOf } from "./addProject.ts";
import { currentStepOf, isCardStopped, isResumeShown, stepNameOf, type ProjectSetup } from "./projectSetup.ts";
import styles from "./SetupCard.module.css";
import { SetupStateTag } from "./SetupGuide.tsx";

// projects FR-47: « Setup en cours », the card of an add whose project is not listed yet, before the projects' cards.
export function SetupCard({
  setup,
  off,
  isResuming,
  onOpen,
  onResume,
  onRemove,
}: {
  setup: ProjectSetup;
  // sessions-live FR-60's reason, null while the CLI mode is on.
  off: string | null;
  isResuming: boolean;
  onOpen(): void;
  onResume(): void;
  onRemove(): void;
}) {
  const folder = folderNameOf(setup.folder);
  const current = currentStepOf(setup);
  return (
    <li className={styles.card}>
      <span className={styles.kind}>{t(isCardStopped(setup) ? "projects.setup.card.stopped" : "projects.setup.card.running")}</span>
      <span className={styles.name}>{folder}</span>
      <span className={styles.path}>{setup.folder}</span>
      {current !== null && (
        <span className={styles.step}>
          {stepNameOf(current.step)}
          <SetupStateTag state={current.state} />
        </span>
      )}
      <div className={styles.actions}>
        <Button size="sm" aria-label={t("projects.setup.card.openOf", { folder })} onClick={onOpen}>
          {t("projects.setup.card.open")}
        </Button>
        {isResumeShown(setup, isResuming) && (
          <Button size="sm" aria-label={t("projects.setup.card.resumeOf", { folder })} title={off ?? undefined} disabled={off !== null} aria-disabled={isResuming} onClick={() => !isResuming && onResume()}>
            {t(isResuming ? "projects.setup.pending.resume" : "projects.setup.action.resume")}
          </Button>
        )}
        <Button size="sm" variant="ghost" aria-label={t("projects.setup.card.removeOf", { folder })} onClick={onRemove}>
          {t("projects.setup.card.remove")}
        </Button>
      </div>
    </li>
  );
}
