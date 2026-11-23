import { useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { PopOutIcon } from "../../../shared/ui/icons.tsx";
import { useArtifactEmbedQuery } from "../data/useArtifactEmbedQuery.ts";
import styles from "./ArtifactLink.module.css";

// sessions-live FR-146: a claude.ai artifact's link asks first, then shows the artifact in a large window of the page.
// A click with a modifier key, the middle button or the context menu keeps the link's own new tab.
export function ArtifactLink({ href, children }: { href: string; children: ReactNode }) {
  const [step, setStep] = useState<"closed" | "confirm" | "open">("closed");
  const onClick = (event: MouseEvent) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setStep("confirm");
  };
  return (
    <>
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
        {children}
      </a>
      {/* Portalled: a dialog may not sit inside the message's paragraph. */}
      {step !== "closed" &&
        createPortal(
          step === "confirm" ? (
            <ConfirmDialog
              isOpen
              title={t("sessions.artifact.confirmTitle")}
              message={t("sessions.artifact.confirmMessage", { url: href })}
              confirmLabel={t("sessions.artifact.open")}
              confirmVariant="primary"
              cancelLabel={t("sessions.artifact.cancel")}
              isPending={false}
              error={null}
              onConfirm={() => setStep("open")}
              onCancel={() => setStep("closed")}
            />
          ) : (
            <ArtifactWindow url={href} onClose={() => setStep("closed")} />
          ),
          document.body,
        )}
    </>
  );
}

function ArtifactWindow({ url, onClose }: { url: string; onClose(): void }) {
  const embed = useArtifactEmbedQuery(url);
  const openTab = () => window.open(url, "_blank", "noopener,noreferrer");
  return (
    <Modal
      title={t("sessions.artifact.title")}
      subtitle={<span className={styles.url}>{url}</span>}
      size="wide"
      closeLabel={t("sessions.artifact.close")}
      aside={
        <Button size="sm" onClick={openTab}>
          <PopOutIcon />
          {t("sessions.artifact.newTab")}
        </Button>
      }
      onClose={onClose}
    >
      {embed.isPending ? (
        <div className={styles.notice}>
          <LoadingState>{t("sessions.artifact.checking")}</LoadingState>
        </div>
      ) : embed.data === true ? (
        <iframe className={styles.frame} src={url} title={t("sessions.artifact.title")} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" />
      ) : (
        <div className={styles.notice}>
          <p>{t(embed.isError ? "sessions.artifact.unchecked" : "sessions.artifact.refused")}</p>
          <Button variant="primary" onClick={openTab}>
            <PopOutIcon />
            {t("sessions.artifact.newTab")}
          </Button>
        </div>
      )}
    </Modal>
  );
}
