import { t } from "../../../shared/lib/i18n/index.ts";
import { ButtonLink } from "../../../shared/ui/Button.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { hostOf } from "../../servers/ui/servers.ts";
import styles from "./AppView.module.css";

// `apps` FR-07: a running app inside Selo Ops, over the whole screen; « Fermer » comes back to « Apps », « Ouvrir dans le
// navigateur » stays at hand for an app that refuses to be embedded.
export function AppView({ name, url, onClose }: { name: string; url: string; onClose(): void }) {
  return (
    <Modal
      title={name}
      subtitle={hostOf(url)}
      size="full"
      closeLabel={t("apps.embed.close")}
      aside={
        <ButtonLink size="sm" href={url} target="_blank" rel="noopener">
          {t("apps.card.openBrowser")}
        </ButtonLink>
      }
      onClose={onClose}
    >
      {/* Not sandboxed: the person's own app, as in a tab; its clipboard writes allowed, as a tab allows them. */}
      <iframe className={styles.frame} src={url} title={name} allow="clipboard-read; clipboard-write" />
    </Modal>
  );
}
