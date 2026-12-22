import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Toast } from "../../../shared/ui/Toast.tsx";
import styles from "./ProjectToast.module.css";

export interface ToastState {
  id: number;
  title: string;
  hint?: string;
  tone?: "done" | "warn";
  // projects FR-29, FR-41: « Voir la session » of a setup or an update launched.
  sessionId?: string;
}

// A toast about a project, kept longer when it warns or offers its session.
export function ProjectToast({ toast, onOpenSession, onClose }: { toast: ToastState; onOpenSession: (sessionId: string) => void; onClose: () => void }) {
  const { title, hint, tone, sessionId } = toast;
  return (
    <Toast title={title} tone={tone} duration={tone === "warn" || sessionId !== undefined ? 14_000 : 3_500} closeLabel={t("projects.toast.close")} onClose={onClose}>
      {hint && <span className={styles.hint}>{hint}</span>}
      {sessionId !== undefined && (
        <Button size="sm" variant="ghost" onClick={() => onOpenSession(sessionId)}>
          {t("projects.add.viewSession")}
        </Button>
      )}
    </Toast>
  );
}
