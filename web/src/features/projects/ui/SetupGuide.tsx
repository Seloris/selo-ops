import type { ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { List } from "../../../shared/ui/List.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { folderNameOf } from "./addProject.ts";
import { actionOf, currentStepOf, isListed, STEP_LOOK, stepNameOf, stepStateText, stepText, type ProjectSetup, type SetupAction, type SetupState } from "./projectSetup.ts";
import styles from "./SetupGuide.module.css";

export function SetupStateTag({ state }: { state: SetupState }) {
  const { tone, color } = STEP_LOOK[state];
  return (
    <Tag icon={<StatusDot tone={tone} />} color={color}>
      {stepStateText(state)}
    </Tag>
  );
}

// The actions that start something: a click under way, and its refusal under the step.
export type SetupStart = Extract<SetupAction, "resume" | "rescan" | "devAgent">;
const isStart = (action: SetupAction): action is SetupStart => action === "resume" || action === "rescan" || action === "devAgent";

// projects FR-45, FR-46, FR-48: « Ajout de {dossier} », the steps of an add, the first one not done standing out with what
// it does and its action. `children`: the project's apps, once it is listed.
export function SetupGuide({
  setup,
  off,
  pending,
  errors,
  isRemoving,
  removeError,
  onOpenSession,
  onStart,
  onFinish,
  onClose,
  children,
}: {
  setup: ProjectSetup;
  // sessions-live FR-60's reason, null while the CLI mode is on.
  off: string | null;
  pending: Record<SetupStart, boolean>;
  // In the page's words.
  errors: Record<SetupStart, string | null>;
  isRemoving: boolean;
  removeError: string | null;
  onOpenSession(id: string): void;
  onStart(action: SetupStart): void;
  onFinish(): void;
  onClose(): void;
  children?: ReactNode;
}) {
  const current = currentStepOf(setup)?.step ?? null;

  const buttonOf = (action: SetupAction, isCurrent: boolean) => {
    if (!isStart(action)) {
      const sessionId = action === "viewAgent" ? setup.devAgentId : setup.session?.id;
      return (
        <Button size="sm" variant={action === "answer" ? "primary" : "quiet"} onClick={() => sessionId && onOpenSession(sessionId)}>
          {t(`projects.setup.action.${action}`)}
        </Button>
      );
    }
    // A rescan starts no session. Under way, the button keeps the focus, which the trust step (app FR-47) gives back to it.
    const reason = action === "rescan" ? null : off;
    return (
      <Button size="sm" variant={isCurrent ? "primary" : "quiet"} title={reason ?? undefined} disabled={reason !== null} aria-disabled={pending[action]} onClick={() => !pending[action] && onStart(action)}>
        {t(pending[action] ? `projects.setup.pending.${action}` : `projects.setup.action.${action}`)}
      </Button>
    );
  };

  return (
    <Modal
      title={t("projects.setup.title", { folder: folderNameOf(setup.folder) })}
      subtitle={<span className={styles.path}>{setup.folder}</span>}
      closeLabel={t("projects.setup.close")}
      width={620}
      footer={
        isListed(setup) && (
          <div className={styles.foot}>
            {removeError !== null && <ErrorMessage>{removeError}</ErrorMessage>}
            <Button disabled={isRemoving} onClick={onFinish}>
              {t("projects.setup.finish")}
            </Button>
          </div>
        )
      }
      onClose={onClose}
    >
      <section aria-label={t("projects.setup.steps")}>
        <List>
          {setup.steps.map(({ step, state }) => {
            const isCurrent = step === current;
            const action = actionOf(setup, step, pending.resume);
            const error = action !== null && isStart(action) ? errors[action] : null;
            return (
              <li key={step} className={isCurrent ? `${styles.step} ${styles.current}` : styles.step} aria-current={isCurrent ? "step" : undefined}>
                <div className={styles.line}>
                  <span className={styles.name}>{stepNameOf(step)}</span>
                  <SetupStateTag state={state} />
                </div>
                {isCurrent && <p className={styles.text}>{stepText(setup)}</p>}
                {action !== null && <div>{buttonOf(action, isCurrent)}</div>}
                {error !== null && <ErrorMessage>{error}</ErrorMessage>}
              </li>
            );
          })}
        </List>
      </section>
      {children}
    </Modal>
  );
}
