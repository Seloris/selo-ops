import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import styles from "./TrustNotice.module.css";
import type { RefusedFolder } from "./trustStep.ts";

// app FR-48: one amber line per folder a launch was refused in, with « Voir » and « Masquer ».
export function TrustNotice({ folders, onSee, onHide }: { folders: RefusedFolder[]; onSee(folder: RefusedFolder): void; onHide(folder: RefusedFolder): void }) {
  return (
    <div role="status">
      {folders.map((folder) => (
        <div key={folder.id} className={styles.row}>
          <p className={styles.text}>{t("trust.notice.text", { folder: folder.root })}</p>
          <Button size="sm" onClick={() => onSee(folder)}>
            {t("trust.notice.see")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onHide(folder)}>
            {t("trust.notice.hide")}
          </Button>
        </div>
      ))}
    </div>
  );
}
