import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { hiddenCountOf, type PushPreview } from "./push.ts";
import styles from "./PushDialog.module.css";

// A refusal already worded, and the last lines the remote, the hook or git said.
export interface PushFailure {
  text: string;
  output: string[];
}

// `workbench` FR-87, FR-88: « Pousser {branche} », what a push would send and its one confirmation.
export function PushDialog({
  branch,
  preview,
  failure,
  isPushing,
  onPush,
  onCancel,
}: {
  branch: string;
  // undefined while the remote is asked, or when it refused.
  preview: PushPreview | undefined;
  failure: PushFailure | null;
  isPushing: boolean;
  onPush: (shown: PushPreview) => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      isOpen
      size="lg"
      title={t("workbench.push.title", { branch: preview?.branch ?? branch })}
      message={t("workbench.push.intro")}
      confirmVariant="primary"
      cancelLabel={t("workbench.push.cancel")}
      isPending={isPushing}
      error={null}
      onCancel={onCancel}
      {...(preview === undefined ? {} : { confirmLabel: t(isPushing ? "workbench.push.running" : "workbench.push.confirm"), onConfirm: () => onPush(preview) })}
    >
      {preview === undefined && failure === null && <LoadingState>{t("workbench.push.loading")}</LoadingState>}
      {preview !== undefined && (
        <>
          <dl className={styles.target}>
            <dt>{t("workbench.push.branch")}</dt>
            <dd>{preview.branch}</dd>
            <dt>{t("workbench.push.remote")}</dt>
            <dd>
              {preview.remote} <span className={styles.address}>{preview.address}</span>
            </dd>
          </dl>
          {preview.remoteCommit === null && <p>{t("workbench.push.created")}</p>}
          <h3 className={styles.heading}>{tn("workbench.push.commits", preview.count)}</h3>
          <ul className={styles.commits}>
            {preview.commits.map((c) => (
              <li key={c.shortSha}>
                <span className={styles.sha}>{c.shortSha}</span>
                <span className={styles.subject}>{c.subject}</span>
              </li>
            ))}
            {hiddenCountOf(preview) > 0 && <li className={styles.more}>{tn("workbench.push.more", hiddenCountOf(preview))}</li>}
          </ul>
        </>
      )}
      {failure !== null && (
        <>
          <ErrorMessage>{failure.text}</ErrorMessage>
          {failure.output.length > 0 && <pre className={styles.output}>{failure.output.join("\n")}</pre>}
        </>
      )}
    </ConfirmDialog>
  );
}
