import { t } from "../../../shared/lib/i18n/index.ts";
import { ButtonLink } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { hostOf } from "../../servers/ui/servers.ts";
import { useAppFrameQuery, type AppTarget } from "../data/useApps.ts";
import { frameSrcOf } from "./apps.ts";
import styles from "./AppView.module.css";

// `apps` FR-07: a running app inside Selo Ops, over the whole screen; « Fermer » comes back to « Apps », « Ouvrir dans le
// navigateur » stays at hand. An app whose headers refuse another page is shown through its proxy when it has one;
// else it says so instead of a dead frame: the browser hides a refused frame's reason from the page, so the API reads it.
export function AppView({ target, name, url, onClose }: { target: AppTarget; name: string; url: string; onClose(): void }) {
  const frame = useAppFrameQuery(target);
  const src = frameSrcOf(url, frame.data, window.location);
  const link = { href: url, target: "_blank", rel: "noopener", children: t("apps.card.openBrowser") };
  return (
    <Modal title={name} subtitle={hostOf(url)} size="full" closeLabel={t("apps.embed.close")} aside={<ButtonLink size="sm" {...link} />} onClose={onClose}>
      {frame.isPending ? (
        <LoadingState>{t("apps.embed.checking")}</LoadingState>
      ) : src === null ? (
        <div className={styles.refused}>
          <EmptyState>{t("apps.embed.refused")}</EmptyState>
          <ButtonLink variant="primary" {...link} />
        </div>
      ) : (
        // Not sandboxed: the person's own app, as in a tab; its clipboard writes allowed, as a tab allows them.
        <iframe className={styles.frame} src={src} title={name} allow="clipboard-read; clipboard-write" />
      )}
    </Modal>
  );
}
