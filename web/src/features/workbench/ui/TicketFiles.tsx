import { useEffect, useEffectEvent, useRef } from "react";
import type { components } from "../../../api/schema.d.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { AttachButton, AttachmentDrop } from "../../sessions/ui/Attachments.tsx";
import { useAttachments, type UploadAttachment } from "../../sessions/ui/useAttachments.ts";
import styles from "./Tickets.module.css";

type AttachedFile = components["schemas"]["AttachedFile"];

// `workbench` FR-55, `ticket` BR-14: a ticket's files in its detail. A file pasted (Ctrl+V anywhere in the detail, or
// with nothing focused), dropped or picked is stored, then joins the ticket with the others stored meanwhile; « Retirer »
// takes one off the ticket at once.
export function TicketFiles({ files, onUpload, onSet }: { files: readonly AttachedFile[]; onUpload: UploadAttachment; onSet(ids: string[]): Promise<boolean> }) {
  const pending = useAttachments(onUpload, { held: files.length, tooMany: t("workbench.ticket.filesTooMany") });
  const section = useRef<HTMLElement>(null);
  const isSaving = useRef(false);

  // A stored file leaves the row once the ticket read again holds it, so that it never blinks out nor is saved without
  // another one still on its way; a failed save drops the stored files, its toast saying so.
  const held = files.map((f) => f.id);
  const save = useEffectEvent(() => {
    if (isSaving.current) return;
    for (const f of pending.files) if (f.attachment !== null && held.includes(f.attachment.id)) pending.remove(f.key);
    const ids = pending.ids.filter((id) => !held.includes(id));
    if (pending.isStoring || ids.length === 0) return;
    isSaving.current = true;
    void onSet([...held, ...ids]).then((isSaved) => {
      isSaving.current = false;
      if (!isSaved) for (const f of pending.files) if (f.attachment !== null && ids.includes(f.attachment.id)) pending.remove(f.key);
    });
  });
  useEffect(() => save(), [pending.isStoring, pending.ids.length, held.join()]);

  // A paste of files in the detail, or anywhere outside a text field while it is open; one a field's own drop target
  // took is not this ticket's.
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const isHere = target === null || section.current?.closest("article")?.contains(target) === true || target.closest("input, textarea, select, [contenteditable]") === null;
    if (event.defaultPrevented || !isHere || !event.clipboardData || event.clipboardData.files.length === 0) return;
    event.preventDefault();
    pending.add(event.clipboardData.files);
  });
  useEffect(() => {
    const listener = (event: ClipboardEvent) => onPaste(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, []);

  const shown = {
    ...pending,
    files: [...files.map((f) => ({ key: f.id, name: f.name, attachment: { ...f, path: "" } })), ...pending.files],
    // Not while a save runs: both would write the list read before it.
    remove: (key: string) => {
      if (!held.includes(key)) pending.remove(key);
      else if (!isSaving.current) void onSet(held.filter((id) => id !== key));
    },
  };
  return (
    <section ref={section} className={styles.section}>
      <h3 className={styles.sectionHead}>
        {t("workbench.ticket.files")}
        <AttachButton attachments={pending} label={t("workbench.ticket.attach")} accept={undefined} />
      </h3>
      <AttachmentDrop attachments={shown}>
        <p className={styles.muted}>{t("workbench.ticket.filesHint")}</p>
      </AttachmentDrop>
    </section>
  );
}
