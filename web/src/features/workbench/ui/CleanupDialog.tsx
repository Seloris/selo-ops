import type { components } from "../../../api/schema.d.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { reasonText, sizeText } from "./cleanup.ts";
import styles from "./CleanupDialog.module.css";

type CleanupWorktree = components["schemas"]["CleanupWorktree"];

// `workbench` FR-59: « Nettoyer les worktrees », the worktrees it removes then those it skips with their reason, and the
// one confirmation; the errors already worded by the page (FR-10).
export function CleanupDialog({
  worktrees,
  isTestQueueOn,
  readError,
  isRemoving,
  removeError,
  onRemove,
  onClose,
}: {
  // undefined while read.
  worktrees: CleanupWorktree[] | undefined;
  isTestQueueOn: boolean;
  readError: string | null;
  isRemoving: boolean;
  removeError: string | null;
  onRemove: (names: string[]) => void;
  onClose: () => void;
}) {
  const removable = worktrees?.filter((w) => w.skip === null) ?? [];
  const skipped = worktrees?.filter((w) => w.skip !== null) ?? [];
  const row = (w: CleanupWorktree) => (
    <li key={w.path} className={styles.row} title={w.path}>
      <span className={styles.name}>
        {w.worktree} <span className={styles.branch}>{w.branch}</span>
      </span>
      <span className={styles.size}>{w.skip === null ? sizeText(w.sizeBytes) : `${reasonText(w.skip, isTestQueueOn)} · ${sizeText(w.sizeBytes)}`}</span>
    </li>
  );
  return (
    <Modal
      title={t("workbench.cleanup.title")}
      closeLabel={t("workbench.cleanup.close")}
      onClose={() => !isRemoving && onClose()}
      footer={
        removable.length > 0 && (
          <Button variant="danger" disabled={isRemoving} onClick={() => onRemove(removable.map((w) => w.worktree))}>
            {tn("workbench.cleanup.remove", removable.length)}
          </Button>
        )
      }
    >
      {readError !== null ? (
        <ErrorMessage>{t("workbench.cleanup.readFailed", { message: readError })}</ErrorMessage>
      ) : worktrees === undefined ? (
        <LoadingState>{t("workbench.cleanup.loading")}</LoadingState>
      ) : (
        <>
          <p>{t("workbench.cleanup.intro")}</p>
          {removable.length === 0 ? <EmptyState>{t("workbench.cleanup.none")}</EmptyState> : <ul className={styles.list}>{removable.map(row)}</ul>}
          {skipped.length > 0 && (
            <>
              <h3 className={styles.heading}>{t("workbench.cleanup.skipped")}</h3>
              <ul className={styles.list}>{skipped.map(row)}</ul>
            </>
          )}
          {removeError !== null && <ErrorMessage>{t("workbench.cleanup.removeFailed", { message: removeError })}</ErrorMessage>}
        </>
      )}
    </Modal>
  );
}
