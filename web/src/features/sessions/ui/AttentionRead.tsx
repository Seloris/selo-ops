import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import styles from "./AttentionRead.module.css";

// sessions-live FR-153, `session` BR-61: « J'ai lu » on whatever the session asks of the person (a question, a permission,
// a commit or proposals to validate); nothing is sent, so that it can still be answered.
export function AttentionRead({ isPending, onRead }: { isPending: boolean; onRead: () => void }) {
  return (
    <div className={styles.read}>
      <Button size="sm" variant="quiet" title={t("sessions.attention.readHint")} disabled={isPending} onClick={onRead}>
        {t("sessions.attention.read")}
      </Button>
    </div>
  );
}
