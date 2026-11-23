import { useReducer, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { ActionFailure } from "../data/actionFailure.ts";
import { NO_ATTACHMENTS, attachmentsReducer, isStoring, pickFiles, readyIds, readyPaths, uploadRefusal, type Attachment } from "./attachments.ts";

// Stores one file in Selo Ops; the page passes the sessions' `uploadAttachment`.
export type UploadAttachment = (file: File) => Promise<Attachment>;

// sessions-live FR-133, `session` BR-55: the files of one message, each stored as soon as it is added (by the picker,
// a drop or a paste), with the drop target's handlers and whether a file is dragged over it. `held`: the files already
// saved elsewhere, counted in the limit, and `tooMany` its refusal (a ticket's, `ticket` BR-14).
export function useAttachments(upload: UploadAttachment, { held = 0, tooMany }: { held?: number; tooMany?: string } = {}) {
  const [state, dispatch] = useReducer(attachmentsReducer, NO_ATTACHMENTS);
  const [isDragging, setDragging] = useState(false);
  const nextKey = useRef(0);
  const add = (list: FileList | readonly File[]) => {
    const { accepted, refusal } = pickFiles(held + state.files.length, [...list], tooMany);
    const keyed = accepted.map((file) => ({ key: String(nextKey.current++), file }));
    dispatch({ type: "add", files: keyed.map(({ key, file }) => ({ key, name: file.name })), refusal });
    for (const { key, file } of keyed)
      upload(file).then(
        (attachment) => dispatch({ type: "stored", key, attachment }),
        (error: unknown) => dispatch({ type: "failed", key, refusal: uploadRefusal(error instanceof ActionFailure ? error.code : null) }),
      );
  };
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  const dropTarget = {
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      setDragging(false);
      if (event.dataTransfer.files.length === 0) return;
      event.preventDefault();
      add(event.dataTransfer.files);
    },
    // A paste of text stays the field's.
    onPaste: (event: ClipboardEvent) => {
      if (event.clipboardData.files.length === 0) return;
      event.preventDefault();
      add(event.clipboardData.files);
    },
  };
  return {
    files: state.files,
    refusal: state.refusal,
    isStoring: isStoring(state.files),
    ids: readyIds(state.files),
    paths: readyPaths(state.files),
    isDragging,
    dropTarget,
    add,
    remove: (key: string) => dispatch({ type: "remove", key }),
    clear: () => dispatch({ type: "clear" }),
  };
}

export type Attachments = ReturnType<typeof useAttachments>;
