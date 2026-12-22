import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { MigrationNotice } from "./TestQueue.tsx";
import styles from "./TestQueue.module.css";

// `workbench` FR-80, FR-82, FR-83: what the page asks before it acts; `names`: several for « Tout merger ».
export type TestAsk = { kind: "test" | "merge" | "abandon"; names: string[]; baseBranch: string; migrations: string[]; onConfirm(): void };
// FR-80: an action refused for the checkout's changes not committed, run again by « Réessayer ».
export type TestRefusal = { action: "test" | "validate" | "abandon"; name: string; files: { file: string; change: "modified" | "new" | "deleted" }[]; onRetry(): void };

export function TestDialogs({ ask, refusal, onClose }: { ask: TestAsk | null; refusal: TestRefusal | null; onClose(): void }) {
  const kind = ask === null ? null : ask.kind === "merge" && ask.names.length > 1 ? "train" : ask.kind;
  const vars = { branch: ask?.names[0] ?? "", count: ask?.names.length ?? 0, base: ask?.baseBranch ?? "" };
  const count = ask?.migrations.length ?? 0;
  const noticeTitle = kind === "abandon" ? tn("workbench.testQueue.ask.abandon.migration", count) : kind === "train" ? tn("workbench.testQueue.ask.train.migration", count) : tn("workbench.testQueue.ask.migration", count);
  return (
    <>
      <ConfirmDialog
        isOpen={ask !== null}
        title={kind === null ? "" : t(`workbench.testQueue.ask.${kind}.title`, vars)}
        message={kind === null ? "" : t(`workbench.testQueue.ask.${kind}.text`, vars)}
        confirmLabel={t(kind === "test" ? "workbench.testQueue.ask.test.confirm" : kind === "abandon" ? "workbench.testQueue.action.abandon" : "workbench.testQueue.mergeUntested")}
        confirmVariant={kind === "abandon" ? "danger" : "primary"}
        cancelLabel={t("workbench.testQueue.ask.cancel")}
        isPending={false}
        error={null}
        onConfirm={() => {
          onClose();
          ask?.onConfirm();
        }}
        onCancel={onClose}
      >
        {ask !== null && kind !== null && count > 0 && <MigrationNotice title={noticeTitle} migrations={ask.migrations} after={t(`workbench.testQueue.ask.${kind}.warn`, vars)} />}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={refusal !== null}
        title={t("workbench.testQueue.dirty.title")}
        message={refusal === null ? "" : `${t(`workbench.testQueue.dirty.${refusal.action}`, { branch: refusal.name })} ${tn("workbench.testQueue.dirty.files", refusal.files.length)}`}
        confirmLabel={t("workbench.testQueue.dirty.retry")}
        confirmVariant="primary"
        cancelLabel={t("workbench.testQueue.dirty.close")}
        isPending={false}
        error={null}
        onConfirm={() => {
          onClose();
          refusal?.onRetry();
        }}
        onCancel={onClose}
      >
        {refusal !== null && (
          <ul className={styles.files}>
            {refusal.files.map((f) => (
              <li key={f.file}>
                <span className={styles.change}>{t(`workbench.testQueue.dirty.${f.change}`)}</span>
                {f.file}
              </li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </>
  );
}
