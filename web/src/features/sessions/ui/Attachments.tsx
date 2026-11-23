import { useRef, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { CloseIcon, FileIcon, PaperclipIcon } from "../../../shared/ui/icons.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { ATTACH_ACCEPT, attachmentUrl } from "./attachments.ts";
import type { Attachments } from "./useAttachments.ts";
import styles from "./Attachments.module.css";

// sessions-live FR-69, FR-133: a stored file, a thumbnail for an image or a chip with its name for a PDF, opening it
// whole in a new tab.
export function AttachmentPreview({ id, name, isImage }: { id: string; name: string; isImage: boolean }) {
  return (
    <a className={isImage ? styles.thumb : styles.chip} href={attachmentUrl(id)} target="_blank" rel="noopener noreferrer" title={t("sessions.attach.open", { name })}>
      {isImage ? (
        <img src={attachmentUrl(id)} alt={name} />
      ) : (
        <>
          <FileIcon />
          <span className={styles.name}>{name}</span>
        </>
      )}
    </a>
  );
}

// sessions-live FR-133: « Joindre », the paperclip opening the file picker; a ticket's (`ticket` BR-14) takes any type,
// `accept` undefined, under its own label.
export function AttachButton({ attachments, disabled = false, label = t("sessions.attach.button"), accept = ATTACH_ACCEPT }: { attachments: Attachments; disabled?: boolean; label?: string; accept?: string | undefined }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton label={label} disabled={disabled} onClick={() => input.current?.click()}>
        <PaperclipIcon />
      </IconButton>
      <input
        ref={input}
        className={styles.picker}
        type="file"
        multiple
        accept={accept}
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          if (event.target.files) attachments.add(event.target.files);
          // The same file can be picked again after « Retirer ».
          event.target.value = "";
        }}
      />
    </>
  );
}

// sessions-live FR-133: the field as a drop target, outlined while a file is dragged over it, a paste of files added;
// the files in a row under it, each with « Retirer », then the last refusal.
export function AttachmentDrop({ attachments, children }: { attachments: Attachments; children: ReactNode }) {
  const { files, refusal, isDragging, dropTarget, remove } = attachments;
  return (
    <div className={styles.drop} data-dragging={isDragging || undefined} {...dropTarget}>
      {children}
      {files.length > 0 && (
        <ul className={styles.row} aria-label={t("sessions.attach.files")}>
          {files.map((f) => (
            <li key={f.key} className={styles.item}>
              {f.attachment === null ? (
                <span className={styles.chip} aria-busy>
                  <span className={styles.name}>{f.name}</span>
                  <span className={styles.storing}>{t("sessions.attach.storing")}</span>
                </span>
              ) : (
                <AttachmentPreview {...f.attachment} />
              )}
              <IconButton label={t("sessions.attach.removeName", { name: f.name })} tooltip={t("sessions.attach.remove")} onClick={() => remove(f.key)}>
                <CloseIcon />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {refusal !== null && (
        <p className={styles.refusal} role="alert">
          {refusal}
        </p>
      )}
    </div>
  );
}
