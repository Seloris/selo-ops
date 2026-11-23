import { useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { PopOutIcon } from "../../../shared/ui/icons.tsx";
import { useArtifactEmbedQuery } from "../data/useArtifactEmbedQuery.ts";
import styles from "./ArtifactLink.module.css";

// sessions-live FR-146: an artifact claude.ai lets show in a frame asks first, then shows in a large window of the page;
// any other click keeps the link's own new tab. The check is read as the link renders, so the click decides at once:
// a tab opened after an await would be blocked as a pop-up. A click before the answer, or a failed check, opens the tab.
export function ArtifactLink({ href, children }: { href: string; children: ReactNode }) {
  const [step, setStep] = useState<"closed" | "confirm" | "open">("closed");
  const embed = useArtifactEmbedQuery(href);
  const onClick = (event: MouseEvent) => {
    if (embed.data !== true || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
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
      <iframe className={styles.frame} src={url} title={t("sessions.artifact.title")} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" />
    </Modal>
  );
}
